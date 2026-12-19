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
  planTrips(from: TransitPlace, to: TransitPlace, fetcher: typeof fetch, when?: Date): Promise<TransitTrip[]>;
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
      return (body as Raw).__empty ? [] : parseTrips(body);
    },
  };
}

export interface JourneyDeps {
  transit: TransitProvider | null;
  consumeQuota(): Promise<boolean>;
  cacheGet(provider: string, key: string): Promise<unknown | null>;
  cachePut(provider: string, key: string, payload: unknown, ttlSeconds: number): Promise<void>;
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
 * Cache keys are derived from what a student typed, which can be a home address. They are
 * hashed so that the cache table never holds the typed text. (A hash of a short text can be
 * guessed by someone who already has the table; it only keeps addresses out of plain view.)
 */
async function cacheKey(environment: string, ...parts: string[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.map(p => p.toLowerCase()).join("\n")));
  return `${environment}|${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("")}`;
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
  const tripKey = await cacheKey(t.environment, fromText, toText, String(minute));
  const cached = await deps.cacheGet("vbb-trip", tripKey);
  if (cached && typeof cached === "object") return cached as JourneyReply;
  if (await deps.cacheGet("vbb-pause", t.environment)) throw unavailable();
  if (!(await deps.consumeQuota())) throw new HttpError(429, "RATE_LIMIT", "Too many lookups. Try again later.");
  const running = inFlight.get(tripKey);
  if (running) return await running;
  const search = askVbb(deps, t, base, fromText, toText, tripKey, now);
  inFlight.set(tripKey, search);
  try { return await search; } finally { inFlight.delete(tripKey); }
}

async function askVbb(deps: JourneyDeps, t: NonNullable<JourneyDeps["transit"]>, base: Pick<JourneyReply, "environment" | "timeZone" | "attribution">,
  fromText: string, toText: string, tripKey: string, now: Date): Promise<JourneyReply> {
  try {
    const place = async (text: string) => {
      const key = await cacheKey(t.environment, text);
      const hit = await deps.cacheGet("vbb-place", key);
      if (hit && typeof hit === "object") return hit as TransitPlace;
      const found = await t.findPlace(text, deps.fetcher);
      if (found?.kind === "stop") await deps.cachePut("vbb-place", key, found, 7 * 86400);
      return found;
    };
    const [from, to] = await Promise.all([place(fromText), place(toText)]);
    if (!from || !to) return { ...base, status: "unknown_place", from, to, trips: [] };
    const trips = await t.planTrips(from, to, deps.fetcher, now);
    transientFailures.delete(t);
    const reply: JourneyReply = { ...base, status: trips.length ? "ok" : "no_connection", from, to, trips };
    // An answer that names an address is never stored: expired rows are only removed by later writes.
    if (from.kind === "stop" && to.kind === "stop") await deps.cachePut("vbb-trip", tripKey, reply, 60);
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
