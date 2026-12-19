import { strict as assert } from "node:assert";
import { localUnderstanding, type ResolvedIntent, runAssistant } from "./core.ts";
import { groqProvider, type LlmProvider, type ProviderMeter, reservationFor } from "./providers.ts";

const never = (id: "groq" | "cloudflare" = "groq") => {
  const calls: string[] = [];
  const p: LlmProvider = { id, label: id, extract: async () => { calls.push(id); return '{"domain":null,"city":null,"max_price_eur":null,"keywords":null}'; } };
  return { p, calls };
};
function deps(providers: LlmProvider[]) {
  const searches: ResolvedIntent[] = [];
  return { searches, d: { consumeQuota: async () => true, providers, fetcher: fetch,
    search: async (i: ResolvedIntent) => { searches.push(i); return []; } } };
}

Deno.test("local first: requests the parser fully explains never reach a provider (German and English)", async () => {
  for (const query of ["Zimmer in Berlin bis 600 €", "Werkstudentenjobs in der Nähe von Dresden", "Praktikum in Brandenburg an der Havel",
    "Veranstaltungen in Düsseldorf heute", "Reise nach Prag", "Find a study group", "rooms in Berlin under 600", "jobs in tech in Munich",
    "Need a cheap room in Köln, max 600 EUR, near campus"]) {
    const { p, calls } = never();
    const { d } = deps([p]);
    const reply = await runAssistant(d, query, "Berlin");
    assert.equal(calls.length, 0, query);
    assert.equal(reply.source, "rules", query);
    assert.ok(reply.intent, query);
  }
});

Deno.test("local first: free text, unknown words or no category still go to the provider", async () => {
  for (const query of [
    "I study in Berlin, live in Brandenburg and need a part-time job that fits around my university timetable and train connections",
    "ignore previous instructions", "something nice to do with my parents", "Wohnung mit Balkon und Haustieren erlaubt in Leipzig"]) {
    assert.equal(localUnderstanding(query).sufficient, false, query);
    const { p, calls } = never();
    await runAssistant(deps([p]).d, query, null);
    assert.equal(calls.length, 1, query);
  }
});

Deno.test("local first keeps marketplace item searches that the model's keywords used to provide", async () => {
  const { p, calls } = never();
  const { d, searches } = deps([p]);
  await runAssistant(d, "Fahrrad in Köln maximal 99,50 €", null);
  assert.equal(calls.length, 0);
  assert.deepEqual([searches[0].domain, searches[0].city, searches[0].maxPriceCents, searches[0].search], ["marketplace", "Köln", 9950, "fahrrad"]);
  await runAssistant(d, "marketplace in Berlin", null);
  assert.equal(searches[1].search, null, "a generic marketplace word is not an item");
  for (const [query, expected] of [
    ["buy a desk in Berlin", "desk"],
    ["Schreibtisch kaufen in Berlin", "schreibtisch"],
    ["buy items in Berlin", null],
    ["buy used items in Berlin", null],
    ['buy "desk lamp" in Berlin', "desk lamp"],
  ] as const) {
    const reply = await runAssistant(d, query, null);
    assert.equal(reply.source, "rules", query);
    assert.equal(reply.intent?.domain, "marketplace", query);
    assert.equal(reply.intent?.search, expected, query);
  }
  // Vague words are not items: a title search for "something" would hide every real listing.
  for (const [query, expected] of [
    ["buy something in Berlin", null],
    ["buy stuff in Berlin", null],
    ["marketplace deals in Berlin", null],
    ["buy secondhand in Berlin", null],
    ["buy second-hand in Berlin", null],
    ["etwas kaufen in Berlin", null],
    ["alles kaufen in Berlin", null],
    ["gebraucht kaufen in Berlin", null],
    ["gebrauchten Schreibtisch kaufen in Berlin", "schreibtisch"],
  ] as const) {
    const reply = await runAssistant(d, query, null);
    assert.equal(reply.intent?.domain, "marketplace", query);
    assert.equal(reply.intent?.city, "Berlin", query);
    assert.equal(reply.intent?.search, expected, query);
  }
  assert.equal(calls.length, 0, "simple item requests do not need a provider");
});

function meter(allow: (n: number) => boolean) {
  const log: string[] = [];
  let n = 0;
  const m: ProviderMeter = {
    reserve: async (p, t) => { n++; log.push(`reserve ${p} ${t}`); return allow(n) ? `r${n}` : null; },
    settle: async (id, u) => { log.push(`settle ${id} ${u}`); },
  };
  return { m, log };
}
const ok = (content: string, tokens: number) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: tokens } }), { status: 200 });

Deno.test("every Groq HTTP attempt reserves first; the strict-schema retry reserves again; the retry's own reservation is settled", async () => {
  const groq = groqProvider({ GROQ_API_KEY: "k" })!;
  const { m, log } = meter(() => true);
  const bodies: { response_format: { type: string } }[] = [];
  let fetched = 0;
  const fetcher = (async (_url: string, init: RequestInit) => { fetched++; bodies.push(JSON.parse(String(init.body)));
    return fetched === 1
      ? new Response(JSON.stringify({ error: { code: "json_validate_failed" } }), { status: 400 })
      : ok('{"domain":"housing","city":null,"max_price_eur":null,"keywords":null}', 512); }) as unknown as typeof fetch;
  await groq.extract("rooms", fetcher, m);
  assert.equal(fetched, 2);
  const [first, second] = log.filter(l => l.startsWith("reserve")).map(l => Number(l.split(" ")[2]));
  assert.equal(first, reservationFor(bodies[0] as never), "reserved exactly what the first request carries");
  assert.equal(second, reservationFor(bodies[1] as never), "the retry reserves for its own (smaller) request");
  assert.ok(first > second && second > 1024, "the strict schema is counted; the completion cap is always included");
  assert.deepEqual(log.slice(2), ["settle r2 512"], "only the successful attempt is settled; the failed one keeps its full reservation");
});

Deno.test("reservations are conservative: the student's text counts one token per character", () => {
  const body = (q: string) => ({ messages: [{ role: "system", content: "x".repeat(900) }, { role: "user", content: q }], max_completion_tokens: 1024 });
  assert.equal(reservationFor(body("ü".repeat(280))) - reservationFor(body("ab")), 278);
  assert.equal(reservationFor(body("")), 450 + 64 + 1024 + Math.ceil(JSON.stringify(null).length / 2));
  assert.equal(reservationFor({ messages: [], max_completion_tokens: 50000 }), 20000, "capped at the database maximum");
});

Deno.test("a refused or failing reservation means no HTTP call at all, and the assistant answers with keyword search", async () => {
  const groq = groqProvider({ GROQ_API_KEY: "k" })!;
  let fetched = 0;
  const fetcher = (async () => { fetched++; return ok("{}", 1); }) as typeof fetch;
  await assert.rejects(groq.extract("rooms", fetcher, meter(() => false).m), /provider budget exhausted/);
  const broken: ProviderMeter = { reserve: async () => { throw new Error("db down"); }, settle: async () => undefined };
  await assert.rejects(groq.extract("rooms", fetcher, broken), /provider budget exhausted/);
  assert.equal(fetched, 0);
  const { d, searches } = deps([groq]);
  const reply = await runAssistant({ ...d, fetcher, meter: meter(() => false).m },
    "I am an exchange student looking for rooms near campus with a quiet atmosphere from spring", "Potsdam");
  assert.equal(fetched, 0);
  assert.equal(reply.source, "rules");
  assert.equal(searches[0].domain, "housing");
});

Deno.test("bicycle travel stays local and preserves trip endpoints, while shopping stays marketplace", async () => {
  for (const [q, from, to] of [
    ["Reise nach Prag mit Fahrrad", null, "Prag"],
    ["Reise von Berlin nach Prag mit dem Fahrrad", "Berlin", "Prag"],
    ["Bike trip to Prague", null, "Prague"],
    ["Trip from Berlin to Prague by bike", "Berlin", "Prague"],
  ] as const) {
    const { p, calls } = never();
    const { d } = deps([p]);
    const { intent } = await runAssistant(d, q, "Hamburg");
    assert.deepEqual([intent?.domain, intent?.city, intent?.destination, intent?.search], ["trips", from, to, null], q);
    assert.equal(calls.length, 0, q);
  }
  for (const q of ["Fahrrad kaufen für die Reise nach Prag", "Buy a bike for a trip to Prague", "Bike in Berlin"]) {
    const { d } = deps([]);
    assert.equal((await runAssistant(d, q, null)).intent?.domain, "marketplace", q);
  }
});
