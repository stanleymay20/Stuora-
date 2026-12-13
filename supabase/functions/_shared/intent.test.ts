// The Edge copy of the deterministic parser must stay identical to the app's.
import { strict as assert } from "node:assert";

Deno.test("_shared/intent.ts is an exact copy of src/ai/botCore.ts", async () => {
  const app = await Deno.readTextFile(new URL("../../../src/ai/botCore.ts", import.meta.url));
  const edge = await Deno.readTextFile(new URL("./intent.ts", import.meta.url));
  const body = edge.split("\n").slice(2).join("\n");
  assert.equal(body, app, "Run: { echo header; cat src/ai/botCore.ts; } > supabase/functions/_shared/intent.ts");
});

import { parseBotIntent } from "./intent.ts";

Deno.test("German and English searches preserve category, city and price limits", () => {
  const cases = [
    ["Zimmer in Berlin bis 600 €", "housing", "Berlin", 60000],
    ["Wohnung in München bis zu 1.200,50 €", "housing", "München", 120050],
    ["WG-Zimmer in Potsdam unter 500 Euro", "housing", "Potsdam", 50000],
    ["Fahrrad in Köln maximal 99,50 €", "marketplace", "Köln", 9950],
    ["Praktikum in Brandenburg an der Havel", "jobs", "Brandenburg an der Havel", null],
    ["Werkstudentenjobs in der Nähe von Dresden", "jobs", "Dresden", null],
    ["Lerngruppen in meiner Stadt", "groups", null, null],
    ["Veranstaltungen in Düsseldorf heute", "events", "Düsseldorf", null],
    ["Ausflüge in Leipzig am Wochenende", "trips", "Leipzig", null],
    ["Room in Berlin under 600 euros", "housing", "Berlin", 60000],
    ["jobs in tech in Munich", "jobs", "Munich", null],
  ] as const;
  for (const [query, domain, city, maxPriceCents] of cases) {
    assert.deepEqual(parseBotIntent(query), { domain, city, destination: null, maxPriceCents, search: null }, query);
  }
  assert.equal(parseBotIntent("Lerngruppe „Mathe“ in Bonn").search, "Mathe");
  // Dates are never price limits; "ab" and "until" end a city name.
  for (const [query, city, maxPriceCents] of [
    ["Zimmer in Berlin bis 31.03.", "Berlin", null],
    ["Zimmer in Berlin bis 1.4.2027", "Berlin", null],
    ["Zimmer in Berlin ab 1.4. bis 600 €", "Berlin", 60000],
    ["Wohnung in Hamburg bis 600.", "Hamburg", 60000],
    ["Wohnung in Köln bis 1.200.", "Köln", 120000],
    ["Room in Berlin until June under 600", "Berlin", 60000],
  ] as const) {
    const r = parseBotIntent(query);
    assert.deepEqual([r.city, r.maxPriceCents], [city, maxPriceCents], query);
  }
});

Deno.test("trips: 'nach' / 'to' is the destination, 'von' / 'ab' / 'from' the departure", () => {
  const cases = [
    ["Reise nach Prag", null, "Prag"],
    ["Reise von Berlin", "Berlin", null],
    ["Reise von Berlin nach Prag", "Berlin", "Prag"],
    ["Ausflug ab Potsdam nach Dresden am Wochenende", "Potsdam", "Dresden"],
    ["Ausflug in Potsdam nach Dresden", "Potsdam", "Dresden"],
    ["Ausflüge nach Hamburg in den Ferien", null, "Hamburg"],
    ["trips from Berlin to Prague", "Berlin", "Prague"],
    ["weekend trip to Brandenburg an der Havel", null, "Brandenburg an der Havel"],
    ["Ausflüge in Leipzig am Wochenende", "Leipzig", null],
    ["trips I can go to with friends", null, null],      // lowercase: not a place
    ["trips from June", null, null],                      // a month is not a place
    ["Ausflüge ab Montag nach Prag", null, "Prag"],       // a weekday is not a departure
  ] as const;
  for (const [query, city, destination] of cases) {
    const r = parseBotIntent(query);
    assert.equal(r.domain, "trips", query);
    assert.deepEqual([r.city, r.destination], [city, destination], query);
  }
  // Only trips have destinations: other categories ignore "nach" / "to".
  assert.deepEqual([parseBotIntent("Wohnung nach Absprache in Berlin").city, parseBotIntent("Wohnung nach Absprache in Berlin").destination], ["Berlin", null]);
  assert.equal(parseBotIntent("Jobs in Berlin close to Potsdam").destination, null);
  // German article phrases are never places; Den Haag still is.
  assert.equal(parseBotIntent("Zimmer in den Semesterferien in Köln").city, "Köln");
  assert.equal(parseBotIntent("Zimmer in der Uni").city, null);
  assert.equal(parseBotIntent("Zimmer in Den Haag").city, "Den Haag");
});
