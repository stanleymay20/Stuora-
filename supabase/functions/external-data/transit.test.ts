import { strict as assert } from "node:assert";
import { HttpError } from "../_shared/http.ts";
import {
  berlinIso, type JourneyDeps, parsePlace, parseTrips, planJourney, VBB_PRODUCTION_BASE, VBB_TEST_BASE, vbbProvider,
} from "./transit.ts";

const KEY = "test-access-id-0000";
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
    transit: vbbProvider({ VBB_ACCESS_ID: KEY }),
    consumeQuota: async () => { quota++; return true; },
    cacheGet: async (p, k) => cache.get(`${p}|${k}`) ?? null,
    cachePut: async (p, k, v) => { cache.set(`${p}|${k}`, v); },
    fetcher: fetch, now: () => new Date("2026-12-11T21:00:00Z"), ...over,
  };
  return { d, cache, quota: () => quota };
}

Deno.test("off without a key; only the two documented VBB systems are accepted", () => {
  assert.equal(vbbProvider({}), null);
  assert.equal(vbbProvider({ VBB_ACCESS_ID: "bad key" }), null);
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY, VBB_API_BASE: "https://evil.example/api" }), null);
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY })!.environment, "test");
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY, VBB_API_BASE: VBB_TEST_BASE + "/" })!.environment, "test");
  assert.equal(vbbProvider({ VBB_ACCESS_ID: KEY, VBB_API_BASE: VBB_PRODUCTION_BASE })!.environment, "production");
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
  assert.deepEqual(parsePlace(LOC_ALEX), { id: LOC_ALEX.stopLocationOrCoordLocation[0].StopLocation.id, name: "S+U Alexanderplatz (Berlin)", kind: "stop" });
  assert.equal(parsePlace(LOC_CAMPUS)!.kind, "address");
  assert.equal(parsePlace({ stopLocationOrCoordLocation: [] }), null);
});

Deno.test("a journey is planned server-side with the key, in English, and cached for a minute", async () => {
  const calls: string[] = [];
  const { d, quota } = deps({ fetcher: fetcher({ "location.name": { body: LOC_ALEX }, trip: { body: TRIP } }, calls) });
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

Deno.test("a refused key or a struggling VBB is left alone; an unreadable answer is not a reason to pause", async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    for (const [route, seconds] of [
      [{ status: 403, body: {} }, 3600], [{ status: 429, body: {} }, 600], [{ status: 503, body: {} }, 60], ["throw", 60], [{ status: 200, body: { errorCode: "SVC_PARAM" } }, 0],
    ] as const) {
      const calls: string[] = [], ttl: Record<string, number> = {}; const cache = new Map<string, unknown>(); let quota = 0;
      const { d } = deps({
        fetcher: fetcher({ "location.name": route as never }, calls), consumeQuota: async () => { quota++; return true; },
        cacheGet: async (p, k) => cache.get(`${p}|${k}`) ?? null, cachePut: async (p, k, v, s) => { cache.set(`${p}|${k}`, v); ttl[p] = s; },
      });
      const unavailable = (e: unknown) => (e as HttpError).code === "TRANSIT_UNAVAILABLE";
      await assert.rejects(planJourney(d, "Alexanderplatz", "Potsdam Hbf"), unavailable);
      const before = calls.length;
      await assert.rejects(planJourney(d, "Zoologischer Garten", "Potsdam Hbf"), unavailable);
      assert.equal(ttl["vbb-pause"] ?? 0, seconds);
      assert.equal(calls.length > before, seconds === 0, "a paused VBB is not called for another student");
      assert.equal(quota, seconds ? 1 : 2, "a paused search costs the student nothing");
    }
  } finally { console.warn = warn; }
});

Deno.test("matched stops are cached; an address a student typed is not", async () => {
  const { d, cache } = deps({ fetcher: (async (url: string) => {
    const u = new URL(url);
    const body = u.pathname.endsWith("/trip") ? TRIP : u.searchParams.get("input")!.startsWith("Alex") ? LOC_ALEX : LOC_CAMPUS;
    return new Response(JSON.stringify(body));
  }) as typeof fetch });
  await planJourney(d, "Alexanderplatz", "Donaustraße 42, 12043 Berlin");
  assert.deepEqual([...cache.keys()].filter(k => k.startsWith("vbb-place")), ["vbb-place|test|alexanderplatz"]);
});

Deno.test("input is validated and the feature is off without a key", async () => {
  await assert.rejects(planJourney(deps({ transit: null }).d, "A", "B"), (e: unknown) => (e as HttpError).code === "FEATURE_DISABLED");
  for (const bad of ["", "x", "a".repeat(121), "Alex<script>", 42]) {
    await assert.rejects(planJourney(deps().d, bad, "Potsdam Hbf"), (e: unknown) => (e as HttpError).code === "PLACE");
  }
  const { d } = deps({ consumeQuota: async () => false });
  await assert.rejects(planJourney(d, "Alexanderplatz", "Potsdam Hbf"), (e: unknown) => (e as HttpError).code === "RATE_LIMIT");
});
