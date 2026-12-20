import { strict as assert } from "node:assert";
import { HttpError } from "../_shared/http.ts";
import {
  berlinIso, type JourneyDeps, isStation, parsePlace, parseTrips, pointShapes, stationsOnly, planJourney, VBB_PRODUCTION_BASE, VBB_TEST_BASE, vbbCacheSecret, vbbProvider,
} from "./transit.ts";

const KEY = "test-access-id-0000";
const yes = async () => true;
const LOC_ALEX = { stopLocationOrCoordLocation: [{ StopLocation: { id: "A=1@O=S+U Alexanderplatz (Berlin)@L=900100003@", extId: "900100003", name: "S+U Alexanderplatz (Berlin)" } }] };
const LOC_CAMPUS = { stopLocationOrCoordLocation: [{ CoordLocation: { id: "A=2@O=12043 Berlin-Neukölln, Donaustraße 42@", name: "12043 Berlin-Neukölln, Donaustraße 42", type: "ADR" } }] };
const TRIP = {
  Trip: [{
    duration: "PT31M",
    LegList: { Leg: [
      { type: "JNY", name: "U8", direction: "S+U Hermannstr.", Product: [{ name: "U8", catOut: "U" }],
        Origin: { name: "S+U Alexanderplatz (Berlin)", date: "2026-12-11", time: "22:05:00", rtDate: "2026-12-11", rtTime: "22:07:00", rtTrack: "2" },
        Destination: { name: "U Rathaus Neukölln (Berlin)", date: "2026-12-11", time: "22:24:00" } },
      { type: "WALK", name: "Walk",
        Origin: { name: "U Rathaus Neukölln (Berlin)", date: "2026-12-11", time: "22:24:00" },
        Destination: { name: "12043 Berlin-Neukölln, Donaustraße 42", date: "2026-12-11", time: "22:36:00" } },
    ] },
  }],
};

/** The same journey between stations only, marked the way HAFAS marks them. */
const TRIP_STATIONS = { Trip: [{ duration: "PT19M", LegList: { Leg: [{ ...TRIP.Trip[0].LegList.Leg[0],
  Origin: { ...TRIP.Trip[0].LegList.Leg[0].Origin, type: "ST", extId: "900100003" }, Destination: { ...TRIP.Trip[0].LegList.Leg[0].Destination, type: "ST", extId: "900078102" } }] } }] };

type Call = string;
function fetcher(routes: Record<string, { status?: number; body: unknown } | "throw">, calls: Call[]): typeof fetch {
  return (async (url: string) => {
    calls.push(url);
    const service = new URL(url).pathname.split("/").at(-1)!;
    const r = routes[service];
    if (!r) return new Response("{}", { status: 500 });
    if (r === "throw") throw new TypeError("network down");
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
}
function deps(over: Partial<JourneyDeps> = {}) {
  const cache = new Map<string, unknown>();
  let quota = 0;
  const d: JourneyDeps = {
    transit: vbbProvider({ VBB_ACCESS_ID: KEY }, yes),
    consumeQuota: async () => { quota++; return true; },
    cacheGet: async (p, k) => cache.get(`${p}|${k}`) ?? null,
    cachePut: async (p, k, v) => { cache.set(`${p}|${k}`, v); },
    cacheSecret: "test-secret", fetcher: fetch, now: () => new Date("2026-12-11T21:00:00Z"), ...over,
  };
  return { d, cache, quota: () => quota };
}

Deno.test("off without a key; only the two documented VBB systems are accepted", () => {
  assert.equal(vbbProvider({}, yes), null);
  assert.equal(vbbProvider({ VBB_ACCESS_ID: "bad key" }, yes), null);
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY, VBB_API_BASE: "https://evil.example/api" }, yes), null);
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY }, yes)!.environment, "test");
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY, VBB_API_BASE: VBB_TEST_BASE + "/" }, yes)!.environment, "test");
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY, VBB_API_BASE: VBB_PRODUCTION_BASE }, yes)!.environment, "production");
});

Deno.test("Berlin wall-clock times carry the right offset in winter and summer", () => {
  assert.equal(berlinIso("2026-12-11", "22:05:00"), "2026-12-11T22:05:00+01:00");
  assert.equal(berlinIso("2026-07-01", "08:30"), "2026-07-01T08:30:00+02:00");
  assert.equal(berlinIso("2026-03-29", "03:30:00"), "2026-03-29T03:30:00+02:00");
  assert.equal(berlinIso("bad", "22:05"), null);
});

Deno.test("a VBB journey is parsed into rides and walks with realtime and platform", () => {
  const [trip] = parseTrips(TRIP);
  assert.equal(trip.departure, "2026-12-11T22:07:00+01:00", "realtime departure wins");
  assert.equal(trip.arrival, "2026-12-11T22:36:00+01:00");
  assert.equal(trip.durationMinutes, 31);
  assert.equal(trip.changes, 0);
  assert.deepEqual(trip.legs.map(l => [l.mode, l.line, l.category]), [["ride", "U8", "U"], ["walk", null, null]]);
  assert.equal(trip.legs[0].from.platform, "2");
  assert.equal(trip.legs[0].from.planned, "2026-12-11T22:05:00+01:00");
  assert.equal(trip.legs[0].direction, "S+U Hermannstr.");
  assert.deepEqual(parseTrips({}), []);
  assert.deepEqual(parsePlace(LOC_ALEX), { id: "900100003", name: "S+U Alexanderplatz (Berlin)", kind: "stop" });
  assert.equal(parsePlace(LOC_CAMPUS)!.kind, "address");
  assert.equal(parsePlace({ stopLocationOrCoordLocation: [] }), null);
});

Deno.test("a journey is planned server-side with the key, in English, and cached for a minute", async () => {
  const calls: string[] = [];
  const { d, quota } = deps({ fetcher: fetcher({ "location.name": { body: LOC_ALEX }, trip: { body: TRIP_STATIONS } }, calls) });
  const reply = await planJourney(d, "Alexanderplatz", "Donaustraße 42, 12043 Berlin");
  assert.equal(reply.status, "ok");
  assert.equal(reply.environment, "test");
  assert.equal(reply.timeZone, "Europe/Berlin");
  assert.match(reply.attribution.label, /VBB/);
  assert.equal(reply.trips.length, 1);
  assert.ok(calls.every(u => u.startsWith(VBB_TEST_BASE + "/")), "only the VBB test system is called");
  const trip = new URL(calls.find(u => u.includes("/trip?"))!);
  assert.equal(trip.searchParams.get("accessId"), KEY);
  assert.equal(trip.searchParams.get("format"), "json");
  assert.equal(trip.searchParams.get("lang"), "en");
  assert.equal(trip.searchParams.get("date"), "2026-12-11");
  assert.equal(trip.searchParams.get("time"), "22:00", "the request time is Berlin time");
  assert.ok(!JSON.stringify(reply).includes(KEY), "the key never reaches the reply");
  await planJourney(d, "Alexanderplatz", "Donaustraße 42, 12043 Berlin");
  assert.equal(quota(), 1, "a repeat within the minute is served from cache, without quota");
  assert.equal(calls.length, 3);
});

Deno.test("no connection and unknown places are answers, not errors", async () => {
  const empty = deps({ fetcher: fetcher({ "location.name": { body: LOC_ALEX }, trip: { body: { errorCode: "SVC_NO_RESULT", errorText: "No trips" } } }, []) });
  const none = await planJourney(empty.d, "Alexanderplatz", "Potsdam Hbf");
  assert.equal(none.status, "no_connection"); assert.deepEqual(none.trips, []);
  const unknown = deps({ fetcher: fetcher({ "location.name": { status: 400, body: { errorCode: "SVC_LOC" } } }, []) });
  const u = await planJourney(unknown.d, "Qqqqqq", "Potsdam Hbf");
  assert.equal(u.status, "unknown_place");
});

Deno.test("outages, refused keys and malformed replies become one safe 503 without the key", async () => {
  const warn = console.warn; const logged: string[] = []; console.warn = (m: string) => logged.push(m);
  try {
    for (const route of ["throw", { status: 401, body: { errorCode: "API_AUTH" } }, { status: 500, body: "oops" }, { status: 200, body: { errorCode: "SVC_FAILED_SEARCH" } }] as const) {
      const { d } = deps({ fetcher: fetcher({ "location.name": route as never }, []) });
      await assert.rejects(planJourney(d, "Alexanderplatz", "Potsdam Hbf"), (e: unknown) => {
        assert.ok(e instanceof HttpError); assert.equal(e.status, 503); assert.equal(e.code, "TRANSIT_UNAVAILABLE");
        assert.ok(!e.message.includes(KEY)); return true;
      });
    }
    assert.ok(logged.length >= 4 && logged.every(l => !l.includes(KEY) && !l.includes("vbb.demo")), "logs carry a reason code only");
    assert.ok(logged.some(l => l.includes("vbb auth")));
  } finally { console.warn = warn; }
});

Deno.test("VBB is paused for everyone after a refused key or a rate limit at once, and after three outages in a row", async () => {
  const warn = console.warn; console.warn = () => {};
  const unavailable = (e: unknown) => (e as HttpError).code === "TRANSIT_UNAVAILABLE";
  try {
    for (const [label, answer, needed, seconds] of [
      ["refused key", () => new Response("{}", { status: 403 }), 1, 3600],
      ["refused key in the body", () => new Response('{"errorCode":"API_AUTH"}'), 1, 3600],
      ["rate limit", () => new Response("{}", { status: 429 }), 1, 600],
      ["rate limit with a wait", () => new Response("{}", { status: 429, headers: { "retry-after": "120" } }), 1, 120],
      ["rate limit with an absurd wait", () => new Response("{}", { status: 429, headers: { "retry-after": "999999" } }), 1, 3600],
      ["rate limit as a HAFAS code", () => new Response('{"errorCode":"API_QUOTA"}', { status: 400 }), 1, 600],
      ["server error", () => new Response("{}", { status: 503 }), 3, 60],
      ["no answer", () => { throw new Error("network"); }, 3, 60],
      ["unreadable answer", () => new Response('{"errorCode":"SVC_PARAM"}'), Infinity, 0],
    ] as [string, () => Response, number, number][]) {
      let calls = 0, quota = 0; const ttl: Record<string, number> = {}; const cache = new Map<string, unknown>();
      const { d } = deps({
        fetcher: (async () => { calls++; return answer(); }) as typeof fetch, consumeQuota: async () => { quota++; return true; },
        cacheGet: async (p, k) => cache.get(`${p}|${k}`) ?? null, cachePut: async (p, k, v, s) => { cache.set(`${p}|${k}`, v); ttl[p] = s; },
      });
      for (let n = 1; n <= 4; n++) {
        const before = calls;
        await assert.rejects(planJourney(d, `Student ${n}`, "Potsdam Hbf"), unavailable);
        await new Promise(r => setTimeout(r, 5)); // the second place lookup may still be starting
        assert.equal(calls > before, n <= needed, `${label}: search ${n}`);
      }
      assert.equal(ttl["vbb-pause"] ?? 0, seconds, label);
      assert.equal(quota, Math.min(4, needed), `${label}: a paused search costs the student nothing`);
      assert.deepEqual([...cache.keys()].filter(k => !k.startsWith("vbb-pause")), [], `${label}: failures are not cached`);
    }
  } finally { console.warn = warn; }
});

Deno.test("one slow answer between good ones never pauses VBB, and test and production pause separately", async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const calls: string[] = []; const good = vbb(calls, PLACES); let fail = false;
    const { d, cache } = deps({ fetcher: (async (u: string, i?: RequestInit) => { if (fail) throw new Error("slow"); return good(u, i); }) as typeof fetch });
    for (let n = 0; n < 6; n++) {
      fail = true; await assert.rejects(planJourney(d, `Nowhere ${n}`, "Zoo"));
      fail = false; d.now = () => new Date(Date.UTC(2026, 11, 11, 21, n));
      await planJourney(d, "Alexanderplatz", "Zoo");
    }
    assert.ok(![...cache.keys()].some(k => k.startsWith("vbb-pause")));
    cache.set("vbb-pause|production", { reason: "x" });
    d.now = () => new Date("2026-12-12T09:00:00Z");
    assert.equal((await planJourney(d, "Alexanderplatz", "Zoo")).status, "ok");
  } finally { console.warn = warn; }
});

/** Answers like VBB, waiting a little so that parallel searches overlap. */
function vbb(calls: string[], places: Record<string, unknown>): typeof fetch {
  return (async (url: string) => {
    const u = new URL(url); calls.push(u.pathname);
    await new Promise(r => setTimeout(r, 5));
    const input = (u.searchParams.get("input") ?? "").replace(/\?$/, "");
    return new Response(JSON.stringify(u.pathname.endsWith("/trip") ? (u.search.includes("Donau") ? TRIP : TRIP_STATIONS) : places[input]));
  }) as typeof fetch;
}
const PLACES = { "Alexanderplatz": LOC_ALEX, "Zoo": LOC_ALEX, "Donaustraße 42, 12043 Berlin": LOC_CAMPUS };

Deno.test("nothing a student typed is stored, and an answer naming an address is not stored at all", async () => {
  const calls: string[] = []; const { d, cache } = deps({ fetcher: vbb(calls, PLACES) });
  await planJourney(d, "Alexanderplatz", "Donaustraße 42, 12043 Berlin");
  assert.equal(cache.size, 1, "only the matched stop");
  assert.match([...cache.keys()][0], /^vbb-place\|test\|[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify([...cache]), /Donau|12043/i);
  await planJourney(d, "Alexanderplatz", "Zoo");
  assert.deepEqual([...cache.keys()].map(k => k.split("|")[0]).sort(), ["vbb-place", "vbb-place", "vbb-trip"], "stop to stop is stored");
  assert.ok([...cache.keys()].every(k => /\|[0-9a-f]{64}$/.test(k)));
});

Deno.test("twenty students asking the same thing at once cost VBB one search; a repeat costs none; the next minute asks again", async () => {
  const calls: string[] = []; let now = new Date("2026-12-11T21:00:00Z");
  const { d, quota } = deps({ fetcher: vbb(calls, PLACES), now: () => now });
  const replies = await Promise.all(Array.from({ length: 20 }, () => planJourney(d, "Alexanderplatz", "Zoo")));
  assert.equal(calls.length, 3, "two places and one connection search");
  assert.ok(replies.every(r => r.status === "ok" && r.trips.length > 0));
  assert.equal(quota(), 20, "each student still uses their own quota");
  await planJourney(d, "alexanderplatz", "ZOO");
  assert.equal(calls.length, 3, "served from the cache");
  now = new Date("2026-12-11T21:01:00Z");
  await planJourney(d, "Alexanderplatz", "Zoo");
  assert.equal(calls.length, 4, "departures are refreshed, stops are not looked up again");
});

Deno.test("when a shared search fails, everyone gets the same safe error and the next search is not stuck", async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    let broken = true; const calls: string[] = []; const good = vbb(calls, PLACES);
    const { d, cache } = deps({ fetcher: (async (u: string, i?: RequestInit) => { if (broken) { calls.push("x"); await new Promise(r => setTimeout(r, 5)); return new Response("{}", { status: 503 }); } return good(u, i); }) as typeof fetch });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => planJourney(d, "Alexanderplatz", "Zoo")));
    assert.ok(results.every(r => r.status === "rejected" && (r.reason as HttpError).code === "TRANSIT_UNAVAILABLE"));
    assert.ok(calls.length <= 2, `VBB was asked ${calls.length} times`);
    cache.clear(); broken = false;
    assert.equal((await planJourney(d, "Alexanderplatz", "Zoo")).status, "ok");
  } finally { console.warn = warn; }
});

Deno.test("input is validated and the feature is off without a key", async () => {
  await assert.rejects(planJourney(deps({ transit: null }).d, "A", "B"), (e: unknown) => (e as HttpError).code === "FEATURE_DISABLED");
  for (const bad of ["", "x", "a".repeat(121), "Alex<script>", 42]) {
    await assert.rejects(planJourney(deps().d, bad, "Potsdam Hbf"), (e: unknown) => (e as HttpError).code === "PLACE");
  }
  const { d } = deps({ consumeQuota: async () => false });
  await assert.rejects(planJourney(d, "Alexanderplatz", "Potsdam Hbf"), (e: unknown) => (e as HttpError).code === "RATE_LIMIT");
});

Deno.test("keys cannot be recomputed without the secret, and without a secret nothing is stored", async () => {
  const hex = async (v: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map(b => b.toString(16).padStart(2, "0")).join("");
  const calls: string[] = []; const a = deps({ fetcher: vbb(calls, PLACES) }), b = deps({ fetcher: vbb(calls, PLACES), cacheSecret: "other" }), c = deps({ fetcher: vbb(calls, PLACES), cacheSecret: undefined });
  for (const x of [a, b, c]) await planJourney(x.d, "Alexanderplatz", "Zoo");
  assert.equal(a.cache.size, 3); assert.equal(c.cache.size, 0);
  assert.equal([...a.cache.keys()].filter(k => b.cache.has(k)).length, 0, "another secret, other keys");
  for (const guess of ["alexanderplatz", "Alexanderplatz", "test|alexanderplatz", '["place","alexanderplatz"]']) { const h = await hex(guess); assert.ok(![...a.cache.keys()].some(k => k.endsWith(h)), guess); }
});

Deno.test("an unexpected field or a hidden address never reaches the cache", async () => {
  const secretText = "Musterstr. 1, 12345 Berlin";
  const stop = { StopLocation: { ...LOC_ALEX.stopLocationOrCoordLocation[0].StopLocation, note: secretText, coordinates: { near: secretText } } };
  const answer = (trip: unknown) => (async (url: string) => new Response(JSON.stringify(new URL(url).pathname.endsWith("/trip") ? trip : { stopLocationOrCoordLocation: [stop] }))) as typeof fetch;
  const leg = TRIP_STATIONS.Trip[0].LegList.Leg[0];
  const withExtras = { Trip: [{ ...TRIP_STATIONS.Trip[0], remark: secretText, LegList: { Leg: [{ ...leg, Notes: { Note: secretText }, Origin: { ...leg.Origin, note: secretText } }] } }] };
  const one = deps({ fetcher: answer(withExtras) });
  await planJourney(one.d, "Alexanderplatz", "Zoo");
  assert.ok([...one.cache.keys()].some(k => k.startsWith("vbb-trip")), "stations only: stored");
  assert.doesNotMatch(JSON.stringify([...one.cache]), /Musterstr/);
  // VBB resolved both ends to stations, but a leg touches an address, or is not marked at all.
  for (const origin of [{ ...leg.Origin, type: "ADR", name: secretText }, { ...leg.Origin, type: "POI" }, { name: secretText, date: "2026-12-11", time: "22:05:00" }]) {
    const x = deps({ fetcher: answer({ Trip: [{ LegList: { Leg: [{ ...leg, Origin: origin }] } }] }) });
    assert.equal((await planJourney(x.d, "Alexanderplatz", "Zoo")).status, "ok", "the student still gets the answer");
    assert.deepEqual([...x.cache.keys()].filter(k => k.startsWith("vbb-trip")), []);
  }
});

Deno.test("different spellings of the same stations share one answer; after a pause ends searches recover", async () => {
  const calls: string[] = []; const { d, cache, quota } = deps({ fetcher: vbb(calls, { ...PLACES, "Alex": LOC_ALEX }) });
  await planJourney(d, "Alexanderplatz", "Zoo"); await planJourney(d, "Alex", "Zoo");
  const trips = () => calls.filter(c => c.endsWith("/trip")).length;
  assert.equal(trips(), 2, "the first use of a new spelling has to ask"); const used = quota();
  await planJourney(d, "ALEX", "zoo"); await planJourney(d, "Alexanderplatz", "Zoo");
  assert.equal(trips(), 2); assert.equal(quota(), used, "answers from the cache cost no quota");
  cache.set("vbb-pause|test", { reason: "x" }); d.now = () => new Date("2026-12-11T21:09:00Z");
  await assert.rejects(planJourney(d, "Alexanderplatz", "Zoo"), e => (e as HttpError).code === "TRANSIT_UNAVAILABLE");
  cache.delete("vbb-pause|test");
  assert.equal((await planJourney(d, "Alexanderplatz", "Zoo")).status, "ok"); assert.equal(trips(), 3);
});

Deno.test("the cache secret is dedicated: missing, short, trivial or reused values switch caching off", async () => {
  const good = "q8Zr2LwX5vTn7KcP0yHd4MbJ9sFg3AeU", service = "service-role-0123456789abcdefghijkl";
  const env = { SUPABASE_SERVICE_ROLE_KEY: service, VBB_ACCESS_ID: KEY };
  assert.deepEqual(vbbCacheSecret({ ...env, VBB_CACHE_HMAC_SECRET: ` ${good}\n` }), { secret: good, cache: "on" });
  for (const value of [undefined, "", "  "]) assert.deepEqual(vbbCacheSecret({ ...env, VBB_CACHE_HMAC_SECRET: value }), { cache: "off" });
  for (const value of [good.slice(0, 31), "a".repeat(40), service, ` ${service} `]) assert.deepEqual(vbbCacheSecret({ ...env, VBB_CACHE_HMAC_SECRET: value }), { cache: "refused" });
  // The function wires exactly this, and never falls back to another credential.
  const index = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert.match(index, /cacheSecret: transitCache\.secret,/); assert.doesNotMatch(index, /cacheSecret: (serviceKey|anonKey)/);
});

Deno.test("rotating the secret: old answers become unreachable, searches go on; without it searches still work", async () => {
  const calls: string[] = []; const { d, cache } = deps({ fetcher: vbb(calls, PLACES), cacheSecret: "first" });
  const asked = () => calls.filter(c => c.endsWith("/trip")).length;
  await planJourney(d, "Alexanderplatz", "Zoo"); await planJourney(d, "Alexanderplatz", "Zoo"); assert.equal(asked(), 1);
  const old = new Set(cache.keys());
  d.cacheSecret = "second"; await planJourney(d, "Alexanderplatz", "Zoo"); assert.equal(asked(), 2);
  assert.equal([...cache.keys()].filter(k => !old.has(k)).length, 3, "new keys only, nothing overwritten");
  d.cacheSecret = undefined; const size = cache.size;
  for (let i = 0; i < 2; i++) assert.equal((await planJourney(d, "Alexanderplatz", "Zoo")).status, "ok");
  assert.equal(asked(), 4); assert.equal(cache.size, size);
});

// Shapes as documented by VBB for version 2.53 (github.com/OpenDataVBB/hafas-api-doku, "trip" and "location.name",
// CC BY 4.0, shortened; the address is invented). Stops on legs have a number but NO type; addresses have neither.
const at = (name: string, extId: string | undefined, time: string, more: Record<string, unknown> = {}) => ({ name, ...(extId ? { extId } : {}), time, ...more });
const DOC_STATIONS = { Trip: [{ idx: 0, duration: "PT16M", Origin: { name: "S+U Alexanderplatz Bhf (Berlin)", type: "ST", extId: "900100003", time: "23:55:00", date: "2026-12-02" },
  LegList: { Leg: [
    { type: "JNY", name: "S7", direction: "S Potsdam Hauptbahnhof", Origin: at("S+U Alexanderplatz Bhf (Berlin)", "300003234", "23:55:00", { track: "3" }), Destination: at("S+U Friedrichstr. Bhf (Berlin)", "300005466", "23:59:00"), Product: [{ name: "S7", catOut: "S" }] },
    { type: "WALK", name: "Fußweg", Origin: at("S+U Friedrichstr. Bhf (Berlin)", "300005466", "23:59:00"), Destination: at("S+U Friedrichstr. Bhf (Berlin)", "300005612", "00:01:00") },
    { type: "JNY", name: "S26", Origin: at("S+U Friedrichstr. Bhf (Berlin)", "300005612", "00:05:00", { rtTime: "00:07:00" }), Destination: at("S+U Brandenburger Tor (Berlin)", "300223072", "00:11:00") },
  ] } }], serverVersion: "2.53.2", dialectVersion: "2.53" };
const DOC_ADDRESS = { Trip: [{ Origin: { name: "Musterstr. 1", type: "ADR", time: "09:57:00", date: "2026-12-02" }, LegList: { Leg: [
  { type: "WALK", name: "Fußweg", Origin: at("Musterstr. 1", undefined, "09:57:00"), Destination: at("S+U Brandenburger Tor (Berlin)", "300223072", "10:01:00") },
  DOC_STATIONS.Trip[0].LegList.Leg[0]] } }] };

Deno.test("VBB's documented shapes: untyped numbered points are stops, untyped unnumbered points may be homes", () => {
  assert.equal(stationsOnly(DOC_STATIONS), true); assert.equal(stationsOnly(DOC_ADDRESS), false);
  const ok: Record<string, unknown>[] = [{ extId: "300223072" }, { extId: "900100003", type: "ST" }, { id: "A=1@O=x@L=900100003@" }, { type: "ST" }];
  const no: (Record<string, unknown> | undefined)[] = [undefined, {}, { name: "Musterstr. 1" }, { type: "ADR", extId: "900100003" }, { type: "POI", extId: "900100003" }, { type: "CRD" }, { extId: "" }, { extId: "12" }, { extId: 900100003 },
    { id: "A=2@O=Musterstr. 1@", extId: "980000001" }, { id: "A=4@O=Museum@", type: "ST" }, { id: "A=16@X=1@" }, { extId: "Musterstr. 1" }];
  for (const p of ok) assert.equal(isStation(p), true, JSON.stringify(p)); for (const p of no) assert.equal(isStation(p), false, JSON.stringify(p));
  // An address at either end of the journey decides, even when every leg looks like a stop.
  for (const end of ["Origin", "Destination"]) assert.equal(stationsOnly({ Trip: [{ ...DOC_STATIONS.Trip[0], [end]: { name: "Musterstr. 1", type: "ADR" } }] }), false, end);
  // A leg without its points, as in VBB's shortened last walk, is not proof of a stop.
  assert.equal(stationsOnly({ Trip: [{ LegList: { Leg: [...DOC_STATIONS.Trip[0].LegList.Leg, { type: "WALK", name: "Fußweg" }] } }] }), false);
  assert.deepEqual(pointShapes(DOC_ADDRESS), { "untyped-date": 1, "untyped+number-date": 3 });
  assert.doesNotMatch(JSON.stringify(pointShapes(DOC_ADDRESS)), /Muster|Berlin/);
});

Deno.test("dates that VBB leaves out continue from the journey's start, across midnight", () => {
  const [trip] = parseTrips(DOC_STATIONS);
  assert.equal(trip.legs.length, 3); assert.equal(trip.departure, "2026-12-02T23:55:00+01:00"); assert.equal(trip.arrival, "2026-12-03T00:11:00+01:00");
  assert.equal(trip.legs[1].to.planned, "2026-12-03T00:01:00+01:00"); assert.equal(trip.legs[2].from.realtime, "2026-12-03T00:07:00+01:00");
  assert.deepEqual(parseTrips({ Trip: [{ LegList: { Leg: [{ type: "JNY", Origin: { time: "09:00" }, Destination: { time: "09:10" } }] } }] }), [], "no date anywhere: no guess");
});

Deno.test("stops are kept by number, not by the versioned id; product lists are not requested; documented location errors mean no result", async () => {
  const zoo = { stopLocationOrCoordLocation: [{ StopLocation: { id: "A=1@O=S+U Zoologischer Garten Bhf (Berlin)@L=900023201@p=1793325983@", extId: "900023201", name: "S+U Zoologischer Garten Bhf (Berlin)", isMainMast: true } }] };
  assert.deepEqual(parsePlace(zoo), { id: "900023201", name: "S+U Zoologischer Garten Bhf (Berlin)", kind: "stop" });
  assert.equal(parsePlace({ stopLocationOrCoordLocation: [{ StopLocation: { extId: "300003234", mainMastExtId: "900100003", name: "Alex" } }] })!.id, "900100003");
  const urls: string[] = [];
  const { d, cache } = deps({ fetcher: (async (u: string) => { urls.push(u); return new Response(JSON.stringify(u.includes("/trip?") ? DOC_STATIONS : zoo)); }) as typeof fetch });
  assert.equal((await planJourney(d, "Zoo", "Zoologischer Garten")).status, "ok");
  assert.ok(urls.some(u => u.includes("withProducts=0")) && urls.some(u => u.includes("originId=900023201&destId=900023201")));
  assert.ok([...cache.keys()].some(k => k.startsWith("vbb-trip")), "a documented stop-to-stop answer is cached");
  for (const code of ["SVC_LOC_DEP", "SVC_LOC_ARR"]) {
    const e = deps({ fetcher: (async (u: string) => u.includes("/trip?") ? new Response(JSON.stringify({ errorCode: code }), { status: 400 }) : new Response(JSON.stringify(zoo))) as typeof fetch });
    assert.equal((await planJourney(e.d, "Zoo", "Alex")).status, "no_connection");
  }
});

Deno.test("every request VBB really receives is taken from the budget first, by system and service; cached answers are free", async () => {
  const taken: string[] = [], calls: string[] = [];
  const f = fetcher({ "location.name": { body: LOC_ALEX }, trip: { body: TRIP_STATIONS } }, calls);
  const { d } = deps({ fetcher: f, transit: vbbProvider({ VBB_ACCESS_ID: KEY }, async (e, s) => { assert.equal(calls.length < 3, true); taken.push(`${e}/${s}`); return true; }) });
  await planJourney(d, "Alexanderplatz", "Alex");
  assert.deepEqual(taken, ["test/location.name", "test/location.name", "test/trip"]);
  assert.equal(calls.length, 3);
  await planJourney(d, "Alexanderplatz", "Alex");
  assert.deepEqual([taken.length, calls.length], [3, 3]);
});

Deno.test("a used-up or unreachable budget sends nothing to VBB and gives the safe answer", async () => {
  for (const take of [async () => false, async () => { throw new HttpError(503, "QUOTA", "x"); }, async () => null as unknown as boolean]) {
    const calls: string[] = [];
    const { d, cache } = deps({ fetcher: fetcher({}, calls), transit: vbbProvider({ VBB_ACCESS_ID: KEY }, take) });
    await assert.rejects(planJourney(d, "Alexanderplatz", "Campus"), (e: HttpError) => e.status === 503 && e.code === "TRANSIT_UNAVAILABLE");
    assert.equal(calls.length, 0);
    assert.equal(cache.has("vbb-pause|test"), false);
  }
});

Deno.test("when only journeys are used up, searches pause for a minute instead of spending stop searches", async () => {
  const calls: string[] = [], pauses: number[] = [];
  const { d, cache } = deps({ fetcher: fetcher({ "location.name": { body: LOC_ALEX } }, calls), transit: vbbProvider({ VBB_ACCESS_ID: KEY }, async (_e, s) => s !== "trip") });
  d.cachePut = async (p, k, v, ttl) => { cache.set(`${p}|${k}`, v); if (p === "vbb-pause") pauses.push(ttl); };
  await assert.rejects(planJourney(d, "Alexanderplatz", "Campus"), (e: HttpError) => e.code === "TRANSIT_UNAVAILABLE");
  assert.deepEqual([calls.length, pauses], [2, [60]]);
  await assert.rejects(planJourney(d, "Hauptbahnhof", "Campus"), (e: HttpError) => e.code === "TRANSIT_UNAVAILABLE");
  assert.equal(calls.length, 2);
});
