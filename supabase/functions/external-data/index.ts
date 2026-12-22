// POST /functions/v1/external-data
//   { "action": "city", "query": "Halle (Saale)" }
//   { "action": "feed", "kind": "jobs" | "events", "city": "Köln", "query": "werkstudent" }
//   { "action": "journey", "from": "Alexanderplatz", "to": "Donaustraße 42, 12043 Berlin" }  (VBB)
// Signed-in students only. Each provider is off until its secrets (and, for
// Adzuna and the Bundesagentur, an explicit licence/terms flag) are set.
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { allowedOrigins, appOrigins, bearer, corsHeaders, HttpError, json, preflight, readJson } from "../_shared/http.ts";
import { type ExternalDeps, loadFeed, lookupCity } from "./core.ts";
import {
  adzunaProvider, bundesagenturProvider, cityLookupChain, type FeedProvider, geonamesLookup, placeResolver, ticketmasterProvider,
} from "./providers.ts";
import { planJourney, vbbCacheSecret, vbbProvider } from "./transit.ts";

const env = Deno.env.toObject();
const url = env.SUPABASE_URL, anonKey = env.SUPABASE_ANON_KEY, serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error("external-data is missing Supabase configuration");
const origins = appOrigins(env.STUORA_ALLOWED_WEB_ORIGINS, url);
// Keep existing origins while qualifying a separately configured staging preview.
if (url === "https://uptjcspizukpjcoayhtn.supabase.co") {
  // Reviewed immutable web preview for PR 53, commit 2bb5650.
  origins.add("https://stuora-preview-hndf9n8v9-stanleymay20s-projects.vercel.app");
  origins.add("https://stuora-preview-qe1sr0zhf-stanleymay20s-projects.vercel.app");
  for (const origin of allowedOrigins(env.STUORA_STAGING_WEB_ORIGIN)) origins.add(origin);
}
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const feeds = [ticketmasterProvider(env, 5000, () => rpcBoolean("take_ticketmaster_slot")), adzunaProvider(env), bundesagenturProvider(env)]
  .filter((p): p is FeedProvider => p !== null);
// Stored beside cached cities; city keys always start with a letter, so this cannot collide.
const BREAKER_KEY = "__refused__";
// VBB journey planning: off unless VBB_ACCESS_ID is set; VBB_API_BASE picks test (default) or production.
// Every request to VBB is taken from the shared budget first; without the budget nothing is sent.
const transit = vbbProvider(env, (p_environment, p_service) => rpcBoolean("take_vbb_request", { p_environment, p_service }));
const transitCache = vbbCacheSecret(env);
const cityLookup = cityLookupChain(env, {
  async isOpen() {
    const { data, error } = await admin.rpc("external_cache_get", { p_provider: "nominatim", p_key: BREAKER_KEY });
    return !error && data !== null;
  },
  async trip() {
    await admin.rpc("external_cache_put", { p_provider: "nominatim", p_key: BREAKER_KEY, p_payload: { refused: true }, p_ttl_seconds: 3600 });
  },
});
// Gismate Location Engine: GeoNames rows in this project's database. If the
// dataset is missing the RPC errors and lookups fall back to OpenStreetMap.
const localCityLookup = geonamesLookup(async query => await admin.rpc("geo_city_search", { p_query: query, p_limit: 8 }));
// Feeds: the saved city's best GeoNames match, so providers can search by position.
const placeLookup = geonamesLookup(async query => await admin.rpc("geo_city_search", { p_query: query, p_limit: 1 }));
const resolvePlace = placeResolver(placeLookup);
console.log(JSON.stringify({ event: "external_config", feeds: feeds.map(f => f.id), cityLookup: cityLookup !== null, transit: transit?.environment ?? null, transitCache: transitCache.cache, origins: origins.size }));

async function rpcBoolean(name: string, args: Record<string, unknown> = {}): Promise<boolean> {
  const { data, error } = await admin.rpc(name, args);
  if (error || typeof data !== "boolean") throw new HttpError(503, "QUOTA", "Temporarily unavailable");
  return data;
}

Deno.serve(async req => {
  const early = preflight(req, origins);
  if (early) return early;
  const cors = corsHeaders(req.headers.get("Origin"), origins);
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD", "Unsupported method");
    const token = bearer(req);
    const users = createClient(url, anonKey, {
      global: { headers: { Authorization: req.headers.get("Authorization")! } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await users.auth.getUser(token);
    if (error || !user) throw new HttpError(401, "AUTH", "Invalid user session");
    const { error: accessError } = await users.rpc("require_external_student");
    if (accessError?.code === "42501") throw new HttpError(403, "STUDENT_REQUIRED", "A confirmed GISMATE account is required");
    if (accessError) throw new HttpError(503, "UNAVAILABLE", "Student access could not be checked");
    const body = await readJson(req, 1024);
    const deps: ExternalDeps = {
      async cacheGet(provider, key) {
        const { data, error: e } = await admin.rpc("external_cache_get", { p_provider: provider, p_key: key });
        return e ? null : data;
      },
      async cachePut(provider, key, payload, ttl) {
        const { error: e } = await admin.rpc("external_cache_put", { p_provider: provider, p_key: key, p_payload: payload, p_ttl_seconds: ttl });
        // The answer is still served, but a cache that never works must be visible in the logs.
        if (e) console.warn(JSON.stringify({ event: "cache_write_failed", provider, code: e.code ?? "unknown" }));
      },
      consumeQuota: () => rpcBoolean("consume_external_data_request", { p_student: user.id }),
      acquireNominatimSlot: () => rpcBoolean("acquire_nominatim_slot"),
      feeds, cityLookup, localCityLookup, resolvePlace, fetcher: fetch,
    };
    if (body.action === "city") return json(200, await lookupCity(deps, body.query), cors);
    if (body.action === "feed") return json(200, await loadFeed(deps, body.kind, body.city, body.query), cors);
    if (body.action === "journey") {
      return json(200, await planJourney({
        transit, fetcher: fetch, consumeQuota: deps.consumeQuota, cacheGet: deps.cacheGet, cachePut: deps.cachePut,
        cacheSecret: transitCache.secret,
      }, body.from, body.to), cors);
    }
    if (body.action === "status") {
      return json(200, {
        cityLookup: cityLookup !== null,
        jobs: feeds.filter(f => f.kind === "jobs").map(f => f.attribution),
        events: feeds.filter(f => f.kind === "events").map(f => f.attribution),
        transit: transit ? { environment: transit.environment } : null,
      }, cors);
    }
    throw new HttpError(400, "ACTION", "Unsupported action");
  } catch (err) {
    if (err instanceof HttpError) {
      // Reason codes only (FEATURE_DISABLED, AUTH, RATE_LIMIT…): no user, query or key data.
      console.warn(JSON.stringify({ event: "request_refused", fn: "external-data", code: err.code, status: err.status }));
      return json(err.status, { code: err.code, error: err.message }, cors);
    }
    console.error("external-data internal failure", err instanceof Error ? err.name : "unknown");
    return json(503, { code: "UNAVAILABLE", error: "External data temporarily unavailable" }, cors);
  }
});
