// VBB (Verkehrsverbund Berlin-Brandenburg) journey planning through the HAFAS
// ReST API. Server-side only: the Access-ID is read from VBB_ACCESS_ID and is
// never logged, cached, returned or placed in an error message.
//
// Off unless VBB_ACCESS_ID is set. VBB_API_BASE selects the system; the default
// is VBB's test system, and every reply says which system answered.
import { cleanText, fetchWithTimeout, HttpError } from "../_shared/http.ts";

type Env = Record<string, string | undefined>;
export const VBB_TEST_BASE = "https://vbb.demo.hafas.cloud/api/fahrinfo/latest";
export const VBB_PRODUCTION_BASE = "https://vbb.hafas.cloud/api/fahrinfo/latest";
export const VBB_ATTRIBUTION = {
  id: "vbb" as const,
  label: "Timetable data: VBB Verkehrsverbund Berlin-Brandenburg GmbH",
  url: "https://www.vbb.de",
};
export const TIME_ZONE = "Europe/Berlin";

export type TransitPlace = { id: string; name: string; kind: "stop" | "address" | "poi" };
export type TransitStop = { name: string; planned: string; realtime: string | null; platform: string | null };
export type TransitLeg = {
  mode: "ride" | "walk" | "transfer";
  line: string | null; category: string | null; direction: string | null;
  from: TransitStop; to: TransitStop;
};
export type TransitTrip = { departure: string; arrival: string; durationMinutes: number | null; changes: number; legs: TransitLeg[] };
export type JourneyReply = {
  status: "ok" | "no_connection" | "unknown_place";
  environment: "test" | "production";
  timeZone: typeof TIME_ZONE;
  from: TransitPlace | null; to: TransitPlace | null;
  trips: TransitTrip[];
  attribution: typeof VBB_ATTRIBUTION;
};

export interface TransitProvider {
  readonly environment: "test" | "production";
  findPlace(query: string, fetcher: typeof fetch): Promise<TransitPlace | null>;
  planTrips(from: TransitPlace, to: TransitPlace, fetcher: typeof fetch, when?: Date): Promise<{ trips: TransitTrip[]; stationsOnly: boolean }>;
}

/** Our own failure strings only ("vbb 401", "vbb auth", "vbb format"): never a URL or provider text. */
export class TransitFailure extends Error {
  /** retryAfter: seconds VBB asked us to wait, when it said so. */
  constructor(reason: string, readonly retryAfter?: number) { super(`vbb ${reason}`); this.name = "TransitFailure"; }
}

const asArray = <T>(v: T | T[] | undefined | null): T[] => v == null ? [] : Array.isArray(v) ? v : [v];
type Raw = Record<string, unknown>;
const str = (v: unknown, max = 160) => cleanText(v, max);

/** "2026-12-11" + "21:58:00" (Berlin wall-clock time) → ISO 8601 with the correct UTC offset. */
export function berlinIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return null;
  const hms = time.length === 5 ? time + ":00" : time;
  const asUtc = Date.parse(`${date}T${hms}Z`);
  if (!Number.isFinite(asUtc)) return null;
  // Offset of Berlin at that instant (+01:00 in winter, +02:00 in summer).
  const offsetFor = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, timeZoneName: "longOffset" })
      .formatToParts(new Date(ms)).find(p => p.type === "timeZoneName")?.value ?? "GMT+01:00";
    const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(parts);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 60;
  };
  let offset = offsetFor(asUtc - 60 * 60_000);
  offset = offsetFor(asUtc - offset * 60_000);
  const sign = offset < 0 ? "-" : "+", abs = Math.abs(offset);
  return `${date}T${hms}${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

function minutes(iso: unknown): number | null {
  const m = typeof iso === "string" ? /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(iso) : null;
  if (!m || iso === "P" || iso === "PT") return null;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function stop(raw: Raw | undefined): TransitStop | null {
  if (!raw) return null;
  const planned = berlinIso(String(raw.date ?? ""), String(raw.time ?? ""));
  if (!planned) return null;
  const realtime = raw.rtTime ? berlinIso(String(raw.rtDate ?? raw.date ?? ""), String(raw.rtTime)) : null;
  const track = raw.rtTrack ?? raw.track;
  return { name: str(raw.name) || "Unnamed stop", planned, realtime, platform: track ? str(track, 20) : null };
}

export function parseTrips(body: unknown): TransitTrip[] {
  const trips: TransitTrip[] = [];
  for (const t of asArray((body as Raw)?.Trip as Raw[])) {
    const legs: TransitLeg[] = [];
    for (const leg of asArray(((t.LegList as Raw)?.Leg) as Raw[])) {
      const from = stop(leg.Origin as Raw), to = stop(leg.Destination as Raw);
      if (!from || !to) continue;
      const type = String(leg.type ?? "");
      const product = asArray(leg.Product as Raw | Raw[])[0];
      const mode = type === "JNY" ? "ride" : type === "TRSF" ? "transfer" : "walk";
      legs.push({
        mode,
        line: mode === "ride" ? (str(product?.name ?? leg.name, 40) || null) : null,
        category: mode === "ride" ? (str(product?.catOut, 20) || null) : null,
        direction: mode === "ride" && leg.direction ? str(leg.direction, 80) : null,
        from, to,
      });
    }
    if (!legs.length) continue;
    const rides = legs.filter(l => l.mode === "ride").length;
    trips.push({
      departure: legs[0].from.realtime ?? legs[0].from.planned,
      arrival: legs.at(-1)!.to.realtime ?? legs.at(-1)!.to.planned,
      durationMinutes: minutes(t.duration),
      changes: Math.max(0, rides - 1),
      legs,
    });
  }
  return trips;
}

/** True only if VBB marks every point of every leg as a station; anything unmarked counts as a possible address. */
export function stationsOnly(body: unknown): boolean {
  const points = asArray((body as Raw)?.Trip as Raw[]).flatMap(t => asArray((t.LegList as Raw)?.Leg as Raw[])).flatMap(leg => [leg.Origin as Raw, leg.Destination as Raw]);
  return points.every(p => p?.type === "ST" || (p?.type === undefined && typeof p?.extId === "string" && /^\d+$/.test(p.extId)));
}

export function parsePlace(body: unknown): TransitPlace | null {
  const b = body as Raw;
  const entries = asArray((b?.stopLocationOrCoordLocation ?? (b?.LocationList as Raw)?.StopLocation) as Raw[]);
  for (const e of entries) {
    const loc = (e.StopLocation ?? e.CoordLocation ?? e) as Raw;
    const id = typeof loc.id === "string" ? loc.id : null;
    const name = str(loc.name);
    if (!id || id.length > 512 || !name) continue;
    const kind = e.StopLocation || (!e.CoordLocation && loc.extId) ? "stop" : loc.type === "POI" ? "poi" : "address";
    return { id, name, kind };
  }
  return null;
}

/** HAFAS reports problems in the body ({"errorCode": "SVC_NO_RESULT", …}), sometimes with HTTP 200. */
function hafasError(body: unknown): string | null {
  const code = (body as Raw)?.errorCode;
  return typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code) ? code : null;
}

export function vbbProvider(env: Env, timeoutMs = 6000): TransitProvider | null {
  const accessId = env.VBB_ACCESS_ID?.trim();
  if (!accessId || accessId.length > 128 || /[\s&#?]/.test(accessId)) return null;
  const key: string = accessId;
  const base = (env.VBB_API_BASE?.trim() || VBB_TEST_BASE).replace(/\/$/, "");
  // Exactly the two documented systems: a typo cannot send the key elsewhere.
  if (base !== VBB_TEST_BASE && base !== VBB_PRODUCTION_BASE) return null;
  const environment = base === VBB_PRODUCTION_BASE ? "production" : "test";

  async function call(service: string, params: Record<string, string>, fetcher: typeof fetch): Promise<unknown> {
    const query = new URLSearchParams({ ...params, format: "json", accessId: key });
    let res: Response;
    try {
      res = await fetchWithTimeout(fetcher, `${base}/${service}?${query}`, { headers: { Accept: "application/json" } }, timeoutMs);
    } catch { throw new TransitFailure("timeout"); }
    let body: unknown = null;
    try { body = await res.json(); } catch { /* handled below */ }
    const code = hafasError(body);
    if (code === "SVC_NO_RESULT" || code === "SVC_LOC" || code === "SVC_LOC_EQUAL" || code === "H890" || code === "H9220") return { __empty: code };
    // "Too many requests" can arrive as HTTP 429 or as a HAFAS code with another status.
    if (res.status === 429 || code === "API_QUOTA" || code === "API_TOO_MANY_REQUESTS") {
      const wait = Number(res.headers.get("retry-after"));
      throw new TransitFailure("rate limit", Number.isInteger(wait) && wait > 0 ? wait : undefined);
    }
    if (code?.startsWith("API_AUTH") || res.status === 401 || res.status === 403) throw new TransitFailure("auth");
    if (!res.ok || code) throw new TransitFailure(String(res.status === 200 ? "error" : res.status));
    if (body === null) throw new TransitFailure("format");
    return body;
  }

  return {
    environment,
    async findPlace(query, fetcher) {
      const body = await call("location.name", { input: query, type: "ALL", maxNo: "1", lang: "en" }, fetcher);
      return (body as Raw).__empty ? null : parsePlace(body);
    },
    async planTrips(from, to, fetcher, when) {
      const params: Record<string, string> = { originId: from.id, destId: to.id, numF: "3", lang: "en" };
      if (when) {
        const local = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(when);
        const [d, t] = local.split(" ");
        params.date = d; params.time = t;
      }
      const body = await call("trip", params, fetcher);
      return (body as Raw).__empty ? { trips: [], stationsOnly: true } : { trips: parseTrips(body), stationsOnly: stationsOnly(body) };
    },
  };
}

export interface JourneyDeps {
  transit: TransitProvider | null;
  consumeQuota(): Promise<boolean>;
  cacheGet(provider: string, key: string): Promise<unknown | null>;
  cachePut(provider: string, key: string, payload: unknown, ttlSeconds: number): Promise<void>;
  /** Server-only secret for cache keys. Without it nothing a student typed is looked up or stored, hashed or not. */
  cacheSecret?: string;
  fetcher: typeof fetch;
  now?: () => Date;
}

function cleanPlaceText(value: unknown, field: string): string {
  if (typeof value !== "string") throw new HttpError(400, "PLACE", `Enter a ${field}`);
  const v = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (v.length < 2 || v.length > 120 || !/^[\p{L}\p{M}\p{N} .,'’()/&+-]+$/u.test(v))
    throw new HttpError(400, "PLACE", `Enter a ${field} of 2 to 120 letters, numbers and spaces`);
  return v;
}

/**
 * How long to leave VBB alone after a failure, shared by every Edge instance.
 *   refused key   1 hour: asking again cannot help, and VBB may switch off an ID that overloads it
 *   rate limit    what VBB asked for (1 minute to 1 hour), otherwise 10 minutes
 *   timeout, 5xx  1 minute, but only after three in a row: one slow answer must not stop every student
 *   anything else no pause (an unreadable answer concerns one search)
 */
const TRANSIENT_LIMIT = 3;
const transientFailures = new WeakMap<TransitProvider, number>();
export function pauseSeconds(provider: TransitProvider, err: unknown): number {
  if (!(err instanceof TransitFailure)) return 0;
  if (err.message === "vbb auth") return 3600;
  if (err.message === "vbb rate limit") return Math.min(3600, Math.max(60, err.retryAfter ?? 600));
  if (err.message !== "vbb timeout" && !/^vbb 5\d\d$/.test(err.message)) return 0;
  const failures = (transientFailures.get(provider) ?? 0) + 1;
  transientFailures.set(provider, failures % TRANSIENT_LIMIT);
  return failures < TRANSIENT_LIMIT ? 0 : 60;
}
const unavailable = () => new HttpError(503, "TRANSIT_UNAVAILABLE", "VBB journey planning is unavailable right now. Use the VBB planner link instead.");

/**
 * The cache key secret: VBB_CACHE_HMAC_SECRET, used for nothing else. At least 32 characters, and
 * never a credential that already exists, so that neither can leak or be rotated through the other.
 * Missing or refused means no caching: searches still work, they just ask VBB every time.
 */
export function vbbCacheSecret(env: Record<string, string | undefined>): { secret?: string; cache: "on" | "off" | "refused" } {
  const secret = env.VBB_CACHE_HMAC_SECRET?.trim();
  if (!secret) return { cache: "off" };
  const reused = Object.entries(env).some(([name, value]) => name !== "VBB_CACHE_HMAC_SECRET" && value?.trim() === secret);
  return secret.length < 32 || new Set(secret).size < 10 || reused ? { cache: "refused" } : { secret, cache: "on" };
}

/**
 * Cache keys. What a student typed can be a home address, and an ordinary hash of it could be
 * reversed by hashing every address in Berlin. So keys are HMACs under a server-only secret that
 * is not in the database: whoever reads the table can neither read nor test an address.
 * Changing the secret only empties the cache.
 */
async function cacheKey(secret: string, environment: string, purpose: "place" | "trip", ...parts: string[]): Promise<string> {
  const bytes = (v: string) => new TextEncoder().encode(v);
  const key = await crypto.subtle.importKey("raw", bytes(`gismate vbb cache v1\n${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, bytes(JSON.stringify([purpose, ...parts])));
  return `${environment}|${[...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Exactly what may be stored, rebuilt field by field: a field added elsewhere never reaches the cache by itself. */
const storablePlace = (p: TransitPlace): TransitPlace => ({ id: p.id, name: p.name, kind: p.kind });
const storableStop = (s: TransitStop): TransitStop => ({ name: s.name, planned: s.planned, realtime: s.realtime, platform: s.platform });
function storableReply(r: JourneyReply): JourneyReply {
  return {
    environment: r.environment, timeZone: r.timeZone, attribution: VBB_ATTRIBUTION, status: r.status,
    from: r.from && storablePlace(r.from), to: r.to && storablePlace(r.to),
    trips: r.trips.map(t => ({
      departure: t.departure, arrival: t.arrival, durationMinutes: t.durationMinutes, changes: t.changes,
      legs: t.legs.map(l => ({ mode: l.mode, line: l.line, category: l.category, direction: l.direction, from: storableStop(l.from), to: storableStop(l.to) })),
    })),
  };
}

/** Identical searches already on their way to VBB from this instance: later ones wait for the same answer. */
const inFlight = new Map<string, Promise<JourneyReply>>();

/** Plan a journey: matched stops cached for a week (typed addresses are not), trips for one minute. */
export async function planJourney(deps: JourneyDeps, rawFrom: unknown, rawTo: unknown): Promise<JourneyReply> {
  if (!deps.transit) throw new HttpError(503, "FEATURE_DISABLED", "Journey planning is not enabled");
  const fromText = cleanPlaceText(rawFrom, "starting point"), toText = cleanPlaceText(rawTo, "destination");
  const t = deps.transit;
  const base = { environment: t.environment, timeZone: TIME_ZONE, attribution: VBB_ATTRIBUTION } as const;
  const now = deps.now?.() ?? new Date();
  const minute = Math.floor(now.getTime() / 60_000);
  // Known stations first: spellings differ ("Alex", "Alexanderplatz"), the station is the same.
  const secret = deps.cacheSecret;
  const known = async (text: string): Promise<TransitPlace | null> => {
    const hit = secret ? await deps.cacheGet("vbb-place", await cacheKey(secret, t.environment, "place", text.toLowerCase())) : null;
    return hit && typeof hit === "object" ? hit as TransitPlace : null;
  };
  // HAFAS ids carry a name and a timetable version beside the station number (@L=); only the number is the station.
  const station = (p: TransitPlace) => /@L=(\d+)@/.exec(p.id)?.[1] ?? p.id;
  const tripKey = (from: TransitPlace, to: TransitPlace) => cacheKey(secret!, t.environment, "trip", station(from), station(to), String(minute));
  const [knownFrom, knownTo] = await Promise.all([known(fromText), known(toText)]);
  if (secret && knownFrom && knownTo) {
    const cached = await deps.cacheGet("vbb-trip", await tripKey(knownFrom, knownTo));
    if (cached && typeof cached === "object") return cached as JourneyReply;
  }
  if (await deps.cacheGet("vbb-pause", t.environment)) throw unavailable();
  if (!(await deps.consumeQuota())) throw new HttpError(429, "RATE_LIMIT", "Too many lookups. Try again later.");
  // In memory only, and only until the answer arrives.
  const same = JSON.stringify([t.environment, knownFrom ? station(knownFrom) : fromText.toLowerCase(), knownTo ? station(knownTo) : toText.toLowerCase(), minute]);
  const running = inFlight.get(same);
  if (running) return await running;
  const search = askVbb();
  inFlight.set(same, search);
  try { return await search; } finally { inFlight.delete(same); }

  async function askVbb(): Promise<JourneyReply> {
    try {
      const place = async (text: string, hit: TransitPlace | null) => {
        if (hit) return hit;
        const found = await t.findPlace(text, deps.fetcher);
        if (secret && found?.kind === "stop") await deps.cachePut("vbb-place", await cacheKey(secret, t.environment, "place", text.toLowerCase()), storablePlace(found), 7 * 86400);
        return found;
      };
      const [from, to] = await Promise.all([place(fromText, knownFrom), place(toText, knownTo)]);
      if (!from || !to) return { ...base, status: "unknown_place", from, to, trips: [] };
      const { trips, stationsOnly } = await t.planTrips(from, to, deps.fetcher, now);
      transientFailures.delete(t);
      const reply: JourneyReply = { ...base, status: trips.length ? "ok" : "no_connection", from, to, trips };
      // An answer that names an address is never stored: expired rows are only removed by later writes.
      if (secret && stationsOnly && from.kind === "stop" && to.kind === "stop") await deps.cachePut("vbb-trip", await tripKey(from, to), storableReply(reply), 60);
      return reply;
    } catch (err) {
      const reason = err instanceof TransitFailure ? err.message : err instanceof Error ? err.name : "unknown";
      console.warn(JSON.stringify({ event: "provider_failed", provider: "vbb", reason }));
      if (err instanceof HttpError) throw err;
      const pause = pauseSeconds(t, err);
      if (pause) await deps.cachePut("vbb-pause", t.environment, { reason }, pause);
      throw unavailable();
    }
  }
}
