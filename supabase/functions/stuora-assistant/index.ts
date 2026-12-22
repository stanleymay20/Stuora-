// POST /functions/v1/stuora-assistant  { "query": "...", "selectedCity": "Köln" }
// Off unless STUORA_AI_ASSISTANT=enabled AND at least one provider key is set.
// Operators: enable Zero Data Retention in the Groq console before enabling.
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { appOrigins, bearer, corsHeaders, HttpError, json, preflight, readJson } from "../_shared/http.ts";
import { safeLike } from "../_shared/intent.ts";
import { type AssistantResult, FRAGMENT_ROWS, rankByTerms, type ResolvedIntent, runAssistant } from "./core.ts";
import { cloudflareProvider, groqProvider, type LlmProvider } from "./providers.ts";

const env = Deno.env.toObject();
const url = env.SUPABASE_URL, anonKey = env.SUPABASE_ANON_KEY, serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error("stuora-assistant is missing Supabase configuration");
const origins = appOrigins(env.STUORA_ALLOWED_WEB_ORIGINS, url);
// Verified staging preview of the student UX release (PR 53).
if (url === "https://uptjcspizukpjcoayhtn.supabase.co") {
  origins.add("https://stuora-preview-hndf9n8v9-stanleymay20s-projects.vercel.app");
  origins.add("https://stuora-preview-qe1sr0zhf-stanleymay20s-projects.vercel.app");
}
const providers = [groqProvider(env), cloudflareProvider(env)].filter((p): p is LlmProvider => p !== null);
const enabled = env.STUORA_AI_ASSISTANT === "enabled" && providers.length > 0;
// Boot diagnostic: which switches are present (booleans/counts only, never values).
console.log(JSON.stringify({ event: "assistant_config", flag: env.STUORA_AI_ASSISTANT === "enabled", providers: providers.map(p => p.id), origins: origins.size }));
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const KIND: Record<string, string> = { housing: "housing", marketplace: "marketplace", jobs: "job", events: "event", trips: "trip" };

function searchAs(token: string) {
  // Runs with the STUDENT's JWT, so RLS decides exactly what they may see.
  const db = createClient(url!, anonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  return async (intent: ResolvedIntent): Promise<AssistantResult[]> => {
    if (intent.domain === "groups") {
      let q = db.from("student_groups").select("id,name,city,topic,description")
        .order("created_at", { ascending: false }).order("id").limit(6);
      if (intent.city) q = q.ilike("city", `%${safeLike(intent.city)}%`);
      if (intent.search) q = q.ilike("name", `%${safeLike(intent.search)}%`);
      const { data, error } = await q;
      if (error) throw new HttpError(503, "SEARCH", "Search is temporarily unavailable");
      return (data ?? []).map(g => ({ id: g.id, title: g.name, domain: "groups",
        description: `${g.topic} · ${g.city}${g.description ? " · " + String(g.description).slice(0, 100) : ""}` }));
    }
    // A trip destination filters on trip_details.destination (inner join: trips without details never match).
    const columns: string = intent.destination ? "id,title,city,price_cents,currency,trip_details!inner(destination)" : "id,title,city,price_cents,currency";
    const terms = intent.terms ?? [];
    // Fragment search reads up to FRAGMENT_ROWS newest matches so the best can be ranked first (still RLS-scoped).
    // Known limit: with more newer rows matching only a weaker fragment, an older better match can be missed.
    let q = db.from("listings").select(columns)
      .eq("kind", KIND[intent.domain]).eq("status", "active")
      .order("created_at", { ascending: false }).order("id").limit(terms.length ? FRAGMENT_ROWS : 6);
    if (intent.city) q = q.ilike("city", `%${safeLike(intent.city)}%`);
    if (intent.destination) q = q.ilike("trip_details.destination", `%${safeLike(intent.destination)}%`);
    if (intent.maxPriceCents !== null) q = q.lte("price_cents", intent.maxPriceCents);
    // Terms are letters and digits only (searchTerms), so they cannot break the or() syntax.
    if (terms.length) q = q.or(terms.map(t => `title.ilike.*${t}*`).join(","));
    else if (intent.search) q = q.ilike("title", `%${safeLike(intent.search)}%`);
    const { data, error } = await q;
    if (error) throw new HttpError(503, "SEARCH", "Search is temporarily unavailable");
    type Row = { id: string; title: string; city: string; price_cents: number | null; currency: string | null };
    const rows = (data ?? []) as unknown as Row[];
    return (terms.length ? rankByTerms(rows, terms).slice(0, 6) : rows).map(l => ({ id: l.id, title: l.title, domain: intent.domain,
      description: l.city + (intent.domain === "housing" || intent.domain === "marketplace"
        ? ` · ${new Intl.NumberFormat("en-GB", { style: "currency", currency: l.currency || "EUR" }).format((l.price_cents ?? 0) / 100)}` : "") }));
  };
}

Deno.serve(async req => {
  const early = preflight(req, origins);
  if (early) return early;
  const cors = corsHeaders(req.headers.get("Origin"), origins);
  try {
    if (!enabled) throw new HttpError(503, "FEATURE_DISABLED", "The AI assistant is not enabled");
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
    const body = await readJson(req, 2048);
    const reply = await runAssistant({
      async consumeQuota() {
        const { data, error: quotaError } = await admin.rpc("consume_ai_request", { p_student: user.id });
        if (quotaError || typeof data !== "boolean") throw new HttpError(503, "QUOTA", "Assistant temporarily unavailable");
        return data;
      },
      providers,
      fetcher: fetch,
      // Shared provider budget (migration 20261213190000). Fails closed: if the budget
      // cannot be read, no provider is called and keyword search answers instead.
      meter: {
        async reserve(provider, tokens) {
          const { data, error: budgetError } = await admin.rpc("reserve_ai_provider_call", { p_provider: provider, p_tokens: tokens });
          return !budgetError && typeof data === "string" ? data : null;
        },
        async settle(reservationId, usedTokens) {
          await admin.rpc("settle_ai_provider_call", { p_reservation: reservationId, p_used: usedTokens });
        },
      },
      search: searchAs(token),
    }, body.query, body.selectedCity);
    // Counts only: never the query, the user or the results.
    console.log(JSON.stringify({ event: "assistant_reply", source: reply.source, results: reply.results.length }));
    return json(200, reply, cors);
  } catch (err) {
    if (err instanceof HttpError) {
      // Reason codes only (FEATURE_DISABLED, AUTH, RATE_LIMIT…): no user, query or key data.
      console.warn(JSON.stringify({ event: "request_refused", fn: "stuora-assistant", code: err.code, status: err.status }));
      return json(err.status, { code: err.code, error: err.message }, cors);
    }
    console.error("stuora-assistant internal failure", err instanceof Error ? err.name : "unknown");
    return json(503, { code: "UNAVAILABLE", error: "Assistant temporarily unavailable" }, cors);
  }
});
