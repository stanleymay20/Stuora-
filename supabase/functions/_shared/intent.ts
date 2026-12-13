// GENERATED COPY of src/ai/botCore.ts for Edge Functions (Deno cannot import
// app sources at deploy time). Keep identical; _shared/intent.test.ts enforces it.
// Deterministic, privacy-preserving intent routing for GISMATE Bot.
// This parser is not a generative language model. It never invents results.
// A byte-identical copy lives in supabase/functions/_shared/intent.ts for the
// server-side AI gateway; a Deno parity test keeps the two in sync.
export type BotDomain = 'housing' | 'marketplace' | 'jobs' | 'events' | 'trips' | 'groups';
export type BotIntent = {
  domain: BotDomain | null;
  /** Departure or location (trips: where it starts). */
  city: string | null;
  /** Trips only: where it goes ("Reise nach Prag", "trip to Prague"). */
  destination: string | null;
  maxPriceCents: number | null;
  search: string | null;
};

// Extract city candidates from student-supplied words; never use a fixed city
// whitelist. Gen-3 audit D-16: the capture stops at the next "in/near/around"
// so "jobs in tech in Munich" yields "tech" and "Munich", and the LAST
// plausible candidate wins; phrases like "near campus" or "in my city" are
// rejected so the student's selected city is used instead.
const cityPattern = /\b(?:in der Nähe von|in|near|around)\s+([\p{L}\p{M}][\p{L}\p{M} .'’()-]{1,77}?)(?=\s+(?:in|near|around|under|below|less than|up to|max(?:imum)?|budget|with|by|for|from|this|next|today|tomorrow|until|unter|bis|ab|nach|von|maximal|heute|morgen|für|mit|am(?!\s+(?:Main|Neckar|Rhein|Inn|Lech|Ammer|See|Ammersee|Bodensee|Chiemsee|Starnberger See|Harz|Taunus|Kaiserstuhl)\b))\b|[!?.,;]|$)/giu;
const NOT_A_CITY = new Set([
  'campus', 'the campus', 'uni', 'university', 'the university', 'college', 'school', 'hochschule', 'the city',
  'city', 'my city', 'my area', 'my town', 'town', 'the area', 'area', 'here', 'me', 'my uni', 'my university',
  'centre', 'center', 'the centre', 'the center', 'city centre', 'city center', 'downtown', 'the library',
  'library', 'student housing', 'a flat', 'a room', 'the station', 'station', 'it', 'tech', 'it jobs', 'marketing',
  'finance', 'sales', 'design', 'engineering', 'retail', 'hospitality', 'germany', 'europe', 'deutschland', 'europa', 'meiner stadt', 'meiner nähe', 'der nähe', 'der uni',
  // Dates are not places ("trips from June", "Ausflüge ab Montag").
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'januar', 'februar', 'märz', 'mai', 'juni', 'juli', 'oktober', 'dezember',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'weekend', 'the weekend',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag', 'wochenende', 'dem wochenende',
  'hause', 'home',
]);
export function isPlausibleCity(candidate: string | null | undefined): candidate is string {
  if (!candidate) return false;
  const value = candidate.trim().replace(/\s+/g, ' ');
  if (value.length < 2 || value.length > 80) return false;
  const lower = value.toLowerCase();
  if (NOT_A_CITY.has(lower)) return false;
  if (/^(my|the|a|an|our|your|this|that|near|in|around|at)\s/i.test(value) && !/^the hague$/i.test(value)) return false;
  // German articles and possessives ("in den Ferien", "in der Uni", "in meiner Stadt").
  if (/^(den|der|die|das|dem|des|ein|eine|einem|einer|mein|meine|meinem|meiner|unser|unsere|unserer|dieser|diesem)\s/i.test(value) && !/^den haag$/i.test(value)) return false;
  return /^[\p{L}\p{M}][\p{L}\p{M} .,'’()-]*$/u.test(value);
}
export function extractCity(text: string): string | null {
  const candidates = [...text.matchAll(cityPattern)].map(m => m[1].trim());
  for (let i = candidates.length - 1; i >= 0; i--) if (isPlausibleCity(candidates[i])) return candidates[i];
  return null;
}

// Trips only. "nach X" / "to X" names the destination; "von X" / "ab X" / "from X"
// the departure. Only capitalised place names count, so "trips I can go to with
// friends" or "Wohnung nach Absprache" never yield a place.
// "am" ends a place ("nach Prag am Abend", "am nächsten Tag", "am Wochenende") except in
// place names built from a river, lake or region ("Frankfurt am Main", "Halle am See").
const AM_STOP = 'am(?!\\s+(?:Main|Neckar|Rhein|Inn|Lech|Ammer|See|Ammersee|Bodensee|Chiemsee|Starnberger See|Harz|Taunus|Kaiserstuhl)\\b)';
const placeStop = '(?=\\s+(?:nach|to|by|von|ab|from|in|near|around|under|unter|bis|for|für|with|mit|' + AM_STOP + '|this|next|on|at|today|tomorrow|heute|morgen)\\b|[!?.,;]|$)';
const destinationPattern = new RegExp('\\b(?:nach|to)\\s+(\\p{Lu}[\\p{L}\\p{M} .\'’()-]{1,77}?)' + placeStop, 'gu');
const departurePattern = new RegExp('\\b(?:von|ab|from)\\s+(\\p{Lu}[\\p{L}\\p{M} .\'’()-]{1,77}?)' + placeStop, 'gu');
function lastPlace(text: string, pattern: RegExp): string | null {
  const candidates = [...text.matchAll(pattern)].map(m => m[1].trim());
  for (let i = candidates.length - 1; i >= 0; i--) if (isPlausibleCity(candidates[i])) return candidates[i];
  return null;
}

/** Trip reading of a request: departure ("von/ab/from X") and destination ("nach/to X").
 *  Exported so a caller whose final category is trips (e.g. chosen by a model) uses the
 *  same reading even when the keyword parser picked another category. */
export function tripPlaces(text: string): { city: string | null; destination: string | null } {
  const value = text.trim().slice(0, 280);
  const destination = lastPlace(value, destinationPattern);
  const departure = lastPlace(value, departurePattern);
  const located = extractCity(value);
  return { city: departure ?? (located && located !== destination ? located : null), destination };
}

const domains: [BotDomain, RegExp][] = [
  ['housing', /\b(zimmer|wg-zimmer|wohnung(?:en)?|wohnheim|miete|housing|rent(?:al)?|flats?|apartments?|rooms?|dorms?|wg|accommodation|landlords?)\b/i],
  ['jobs', /\b(praktikum|praktika|nebenjobs?|minijobs?|studentenjobs?|werkstudentenjobs?|werkstudentin|teilzeit|job|jobs|career|internship|employer|werkstudent|working.student|part.time work|vacancy)\b/i],
  ['marketplace', /\b(marktplatz|kaufen|verkaufen|fahrrad|fahrräder|möbel|marketplace|buy|sell|second.hand|furniture|bicycle|bike|used item|laptop)\b/i],
  ['groups', /\b((?:lern|studien)?gruppen?|group|groups|club|study circle|student communit|meet students|interest group)\b/i],
  ['events', /\b(veranstaltungen|veranstaltung|konzerte?|events?|concerts?|workshops?|meetups?|happenings?)\b/i],
  // Cycling tours are trips; "Fahrrad" alone stays marketplace (whole word only).
  ['trips', /\b(ausflug|ausflüge|reisen?|(?:fahr)?radtour(?:en)?|(?:fahr)?radreisen?|trip|trips|travel|excursion|outing|weekend away|(?:bike|bicycle|cycling) tours?)\b/i],
];

/** Normalise "€1.200,50", "1,200", "650" to euros; null when ambiguous. */
export function parseEuroAmount(amount: string): number | null {
  const compact = amount.replace(/ /g, '');
  const grouped = /^\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?$/.test(compact);
  const decimalPart = grouped ? compact.match(/[.,]\d{1,2}$/) : null;
  const normalized = grouped
    ? compact.slice(0, decimalPart ? -decimalPart[0].length : undefined).replace(/[.,]/g, '') +
      (decimalPart ? '.' + decimalPart[0].slice(1) : '')
    : compact.replace(',', '.');
  const euros = compact ? Number(normalized) : NaN;
  return Number.isFinite(euros) && euros >= 0 && euros <= 1000000 ? euros : null;
}

export function parseBotIntent(text: string): BotIntent {
  const value = text.trim().slice(0, 280);
  // A bike can describe transport. Remove only those phrases when an explicit
  // trip is present. Shopping verbs and other category cues still take precedence.
  // A "bike/bicycle/cycling tour" counts as a trip for the category only; the places are
  // still read from the original words.
  const route = value
    .replace(/\b(?:bike|bicycle|cycling) tours?\b/gi, ' trip ')
    .replace(
      /\b(?:mit (?:dem |meinem )?fahrrad|(?:by|with) (?:a |my )?(?:bike|bicycle)|(?:bike|bicycle) (?=trips?\b))\b/gi,
      ' ',
    );
  const travel = route !== value && domains.some(([name, pattern]) => name === 'trips' && pattern.test(route));
  const domain = domains.find(([, expression]) => expression.test(travel ? route : value))?.[0] ?? null;
  const trip = domain === 'trips' ? tripPlaces(value) : null;
  const city = trip ? trip.city : extractCity(value);
  const destination = trip ? trip.destination : null;
  // Apply price only to listings where price has a well-defined meaning.
  // Interpret €1,200 / €1.200 as twelve hundred, and €1.200,50 as 1200.50.
  // Do not silently turn a thousands separator into a decimal rent ceiling.
  const budget = value.match(/(?:(?:\bunter|\bbis(?: zu)?|\bmaximal)|under|below|less than|up to|max(?:imum)?|budget(?: of)?)[\s:€]*(\d{1,3}(?:[., ]\d{3})+(?:[.,]\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/i);
  // A German date after "bis" ("bis 31.03." or "bis 1.4.2027") is a move-in or end
  // date, not a price: never turn it into a rent ceiling.
  const isDate = !!budget && /^\d{1,2}\.\d{1,2}$/.test(budget[1])
    && value.slice((budget.index ?? 0) + budget[0].length).startsWith('.');
  const euros = budget?.[1] && !isDate ? parseEuroAmount(budget[1]) : null;
  const maxPriceCents = domain && ['housing', 'marketplace'].includes(domain) && euros !== null
    ? Math.round(euros * 100) : null;
  const quoted = value.match(/["“„]([^"”“]{2,60})["”“]/);
  const search = quoted ? quoted[1].trim() : null;
  return { domain, city, destination, maxPriceCents, search };
}

export function botWelcome(): string {
  return "I search genuine GISMATE listings and student groups. Ask about housing, student jobs or study groups in your selected city. I will not invent offers, send messages or apply on your behalf.";
}

export function botGuidance(): string {
  return "I can help you find housing, student jobs, marketplace items, events, trips and groups already posted on GISMATE. Tell me a category and optionally a city or maximum price.";
}

export function safeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function euroFromCents(cents: number | null, currency: string | null): string {
  if (cents === null || !Number.isFinite(cents)) return 'Price not provided';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'EUR' }).format(cents / 100); }
  catch { return 'Price unavailable'; }
}
