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

Deno.test("place words end at 'by'; cycling tours are trips; real names and bike shopping are kept", () => {
  // "by" ends a city ("by the river", "by night", "by the station").
  for (const [query, domain, city] of [
    ["Events in Berlin by the river", "events", "Berlin"],
    ["Events in Hamburg by night", "events", "Hamburg"],
    ["Room in Berlin by the station", "housing", "Berlin"],
  ] as const) {
    const r = parseBotIntent(query);
    assert.deepEqual([r.domain, r.city], [domain, city], query);
  }
  // Cycling tours are trips, with departure and destination kept.
  for (const [query, city, destination] of [
    ["Radtour nach Potsdam", null, "Potsdam"],
    ["Fahrradtour nach Potsdam", null, "Potsdam"],
    ["Radtouren ab Berlin", "Berlin", null],
    ["Fahrradtour von Berlin nach Potsdam am Wochenende", "Berlin", "Potsdam"],
    ["Bike tour to Potsdam", null, "Potsdam"],
    ["Cycling tour from Leipzig to Dresden", "Leipzig", "Dresden"],
  ] as const) {
    const r = parseBotIntent(query);
    assert.deepEqual([r.domain, r.city, r.destination], ["trips", city, destination], query);
  }
  // "am" ends a place (time of day, next day, weekday, weekend, date) except in names built
  // from a river, lake or region. Codex regression cases (Round 2): am Abend / Morgen /
  // nächsten Tag, for destinations and departures alike.
  for (const [query, city, destination] of [
    ["Reise nach Prag am Abend", null, "Prag"],
    ["Reise nach Berlin am Morgen", null, "Berlin"],
    ["Reise nach Berlin am nächsten Tag", null, "Berlin"],
    ["Reise nach Prag am Wochenende", null, "Prag"],
    ["Ausflug nach Prag am 13.", null, "Prag"],
    ["Ausflug nach Prag am Samstag", null, "Prag"],
    ["Reise von Prag am Abend nach Wien", "Prag", "Wien"],
    ["Ausflüge ab Berlin am Morgen", "Berlin", null],
    ["Reise von Berlin am nächsten Tag nach Hamburg", "Berlin", "Hamburg"],
    ["Reise nach Frankfurt am Main", null, "Frankfurt am Main"],
    ["Reise nach Frankfurt am Main am Wochenende", null, "Frankfurt am Main"],
    ["Reise nach Frankfurt am Main am Abend", null, "Frankfurt am Main"],
    ["Ausflug ab Frankfurt am Main", "Frankfurt am Main", null],
    ["Ausflug nach Halle am See", null, "Halle am See"],
    ["Reise nach Weil am Rhein", null, "Weil am Rhein"],
  ] as const) {
    const r = parseBotIntent(query);
    assert.deepEqual([r.domain, r.city, r.destination], ["trips", city, destination], query);
  }
  assert.equal(parseBotIntent("Events in Berlin am Abend").city, "Berlin");
  assert.equal(parseBotIntent("Zimmer in Köln am Wochenende").city, "Köln");
  // Plurals are events too.
  for (const [query, city] of [["Concerts in Köln", "Köln"], ["Workshops in Berlin", "Berlin"], ["Meetups in Hamburg", "Hamburg"]] as const) {
    const r = parseBotIntent(query);
    assert.deepEqual([r.domain, r.city], ["events", city], query);
  }
  assert.equal(parseBotIntent("Wohnung in Frankfurt am Main").city, "Frankfurt am Main");
  assert.equal(parseBotIntent("Jobs in Halle (Saale)").city, "Halle (Saale)");
  assert.equal(parseBotIntent("Events in Freiburg im Breisgau").city, "Freiburg im Breisgau");
  // Bike shopping stays marketplace, even next to a trip.
  for (const query of ["Fahrrad kaufen", "Fahrrad in Berlin", "Rennrad verkaufen in Potsdam", "Bike in Berlin",
    "Buy a bike for a trip to Prague", "Fahrrad kaufen für die Reise nach Prag", "Sell my bike tour bag"]) {
    assert.equal(parseBotIntent(query).domain, "marketplace", query);
  }
});
