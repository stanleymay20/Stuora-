// Stuora assistant core: an LLM may only PARSE the student's request. Every
// field it returns must be grounded in the student's own words, or it is
// discarded. The database search runs afterwards under the student's own JWT
// (RLS), and the answer text is generated deterministically from real rows,
// so the model can never invent a listing, price, partner or opportunity.
import { HttpError } from "../_shared/http.ts";
import {
  type BotDomain, botGuidance, euroFromCents, isPlausibleCity, parseBotIntent, parseEuroAmount, tripPlaces,
} from "../_shared/intent.ts";
import { INTENT_DOMAINS, type LlmProvider, type ProviderMeter } from "./providers.ts";

// search: the text shown back and, when quoted by the student, matched as one exact phrase.
// terms: for unquoted item words, title fragments of which ANY may match (ranked by how many do).
export type ResolvedIntent = { domain: BotDomain; city: string | null; destination: string | null; maxPriceCents: number | null; search: string | null; terms?: string[] | null };
export type AssistantResult = { id: string; title: string; description: string; domain: BotDomain };
export type AssistantReply = {
  source: "groq" | "cloudflare" | "rules";
  sourceLabel: string;
  intent: ResolvedIntent | null;
  results: AssistantResult[];
  answer: string;
};
export interface AssistantDeps {
  consumeQuota(): Promise<boolean>;
  providers: LlmProvider[];
  fetcher: typeof fetch;
  search(intent: ResolvedIntent): Promise<AssistantResult[]>;
  /** Shared provider budget; without one, providers are called unmetered (tests only). */
  meter?: ProviderMeter;
}

// Local search first (cost and privacy): when GISMATE's own parser explains the whole
// request, no AI provider is called. What counts as explained: category words, the
// place(s), price and date numbers, quoted text and common German/English filler.
// At most one unexplained word may remain; anything longer goes to the provider.
// A single unknown marketplace item is an explicit keyword, not disposable filler.
const FILLER = new Set(`a an the i im i'm me my some any please need want looking look find show search for of to in at on
near around close under below less than up max maximum budget with from this next today tomorrow weekend cheap affordable
student students eur euro euros per month monthly room rooms
item items listing listings offer offers product products thing things
ich mir mich mein meine suche suchen brauche zeig zeige bitte gibt es ein eine einen einem der die das den dem des in im am an
bei nach von ab bis zu unter maximal für mit nähe heute morgen wochenende günstig günstige günstiges billig euro eur pro monat
studierende studenten artikel anzeigen angebote produkte sachen und oder`.split(/\s+/));
const MARKETPLACE_GENERIC = /^(marketplace|marktplatz|buy|sell|kaufen|verkaufen|second|hand|used)$/i;
// Vague marketplace words: they explain the request but never name an item.
const MARKETPLACE_VAGUE = new Set(`something anything everything stuff here deal deals bargain bargains secondhand second-hand help
etwas was irgendwas alles zeug hier schnäppchen gebraucht gebrauchte gebrauchten gebrauchter gebrauchtes hilfe`.split(/\s+/));
export function localUnderstanding(query: string): { sufficient: boolean; itemWords: string[] } {
  const rules = parseBotIntent(query);
  if (!rules.domain) return { sufficient: false, itemWords: [] };
  let rest = query.toLowerCase().replace(/["“„][^"”“]*["”“]/g, " ").replace(/\d[\d.,:]*/g, " ").replace(/[€$]/g, " ");
  for (const place of [rules.city, rules.destination]) if (place) rest = rest.split(place.toLowerCase()).join(" ");
  const words = rest.split(/[^\p{L}'-]+/u).filter(Boolean);
  const itemWords = words.filter(w => rules.domain === "marketplace" && parseBotIntent(w).domain === "marketplace" && !MARKETPLACE_GENERIC.test(w) && !MARKETPLACE_VAGUE.has(w));
  const unexplained = words.filter(w => !FILLER.has(w) && parseBotIntent(w).domain === null
    && !(rules.domain === "marketplace" && (MARKETPLACE_GENERIC.test(w) || MARKETPLACE_VAGUE.has(w))));
  if (rules.domain === "marketplace" && !rules.search && !itemWords.length && unexplained.length === 1) {
    // E.g. "buy a desk in Berlin" / "Schreibtisch kaufen in Berlin". The local
    // shortcut must not turn a specific item request into an unconstrained search.
    if (unexplained[0].length > 60) return { sufficient: false, itemWords: [] };
    itemWords.push(unexplained[0]);
  }
  return { sufficient: unexplained.length <= 1, itemWords: itemWords.slice(0, 2) };
}

const fold = (value: string) => value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Every number the student actually typed, normalised to euros. */
export function numbersInQuery(query: string): number[] {
  const found = query.match(/\d{1,3}(?:[., ]\d{3})+(?:[.,]\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?/g) ?? [];
  return found.map(parseEuroAmount).filter((n): n is number => n !== null);
}

export type GroundedIntent = { domain: BotDomain | null; city: string | null; maxPriceCents: number | null; keywords: string | null };

/** Parse model JSON and keep only values the student's request supports. */
export function groundModelIntent(query: string, raw: string): GroundedIntent {
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object");
  const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  const q = fold(query);
  const domain = typeof parsed.domain === "string" && (INTENT_DOMAINS as readonly string[]).includes(parsed.domain)
    ? parsed.domain as BotDomain : null;
  const cityRaw = typeof parsed.city === "string" ? parsed.city.trim() : "";
  const city = cityRaw && isPlausibleCity(cityRaw) && q.includes(fold(cityRaw)) ? cityRaw : null;
  const price = typeof parsed.max_price_eur === "number" && Number.isFinite(parsed.max_price_eur) ? parsed.max_price_eur : null;
  const priced = price !== null && numbersInQuery(query).some(n => Math.abs(n - price) < 0.005)
    && (domain === "housing" || domain === "marketplace");
  let keywords: string | null = null;
  if (typeof parsed.keywords === "string") {
    const words = parsed.keywords.trim().split(/\s+/).filter(Boolean).slice(0, 5);
    if (words.length && words.every(w => q.includes(fold(w))) && words.join(" ").length <= 60) keywords = words.join(" ");
  }
  return { domain, city, maxPriceCents: priced ? Math.round(price! * 100) : null, keywords };
}

const CATEGORY: Record<BotDomain, string> = {
  housing: "housing", marketplace: "marketplace", jobs: "jobs", events: "events", trips: "trips", groups: "groups",
};

// Words that carry no item meaning in a German or English request ("etwas Helles zum Lesen").
const TERM_FILLER = new Set([...FILLER, ..."etwas zum zur auf aus und oder du einer möchte moechte gern gerne fur fuer something and or want".split(" ")]);

/** Item words become title fragments: lower-case, no filler, a light stem (a prefix, so it only widens matches:
 *  "Lesen" -> "lese" matches "Leselampe"). Letters and digits only, so they are safe inside a filter. */
export function searchTerms(text: string | null): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const raw of text.split(/\s+/)) {
    const w = raw.toLocaleLowerCase("de-DE").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const chars = Array.from(w);
    // Two-character item names (TV, PC) are meaningful; never remove a grounded
    // item constraint just because it is short. Count Unicode code points when stemming.
    if (chars.length < 2 || TERM_FILLER.has(w) || !/^[\p{L}\p{N}]+$/u.test(w)) continue;
    const stem = chars.length >= 6 ? chars.slice(0, -2).join("") : chars.length === 5 ? chars.slice(0, 4).join("") : w;
    if (!out.includes(stem)) out.push(stem);
    if (out.length === MAX_TERMS) break;
  }
  return out;
}

/** The student's own words that could name an item ("Fahrrad" included), in their original case:
 *  no quoted text, number, price sign, generic shop word, filler, or word of the city (matched as
 *  whole words, so "Essensbox in Essen" keeps "Essensbox"). */
export function queryItemWords(query: string, city: string | null): string[] {
  const rest = query.replace(/["“„][^"”“]*["”“]/g, " ").replace(/\d[\d.,:]*/g, " ").replace(/[€$]/g, " ");
  const lower = (w: string) => w.toLocaleLowerCase("de-DE");
  const cityWords = new Set(city ? lower(city).split(/[^\p{L}'-]+/u).filter(Boolean) : []);
  return rest.split(/[^\p{L}'-]+/u).filter(w => {
    const l = lower(w);
    return w && !TERM_FILLER.has(l) && !MARKETPLACE_GENERIC.test(l) && !MARKETPLACE_VAGUE.has(l) && !cityWords.has(l);
  });
}

/** Search fragments read per request: the newest rows matching any fragment, then ranked. */
export const FRAGMENT_ROWS = 40;
export const MAX_TERMS = 6;

/** Deterministic choice of at most MAX_TERMS fragments from the student's own item words:
 *  capitalised words first (German nouns: "Lesen", "Schreibtisch"), then words the model also
 *  picked, then the rest, each group in the order typed. Model words that are not the student's
 *  never get in: the model only changes the order, never the content. */
export function selectTerms(own: string[], keywords: string | null): string[] {
  const picked = new Set(searchTerms(keywords));
  const ranked = own.map((w, i) => ({ w, i, noun: /^\p{Lu}/u.test(w), model: searchTerms(w).some(t => picked.has(t)) }))
    .sort((a, b) => Number(b.noun) - Number(a.noun) || Number(b.model) - Number(a.model) || a.i - b.i);
  const out: string[] = [];
  for (const { w } of ranked) for (const t of searchTerms(w)) if (!out.includes(t) && out.length < MAX_TERMS) out.push(t);
  return out;
}

/** Most matching fragments first; ties keep the database order (newest first). */
export function rankByTerms<T extends { title: string }>(rows: T[], terms: string[]): T[] {
  const score = (title: string) => { const t = title.toLocaleLowerCase("de-DE"); return terms.filter(x => t.includes(x)).length; };
  return rows.map((row, i) => ({ row, i, n: score(row.title) })).filter(r => r.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i).map(r => r.row);
}

export function deterministicAnswer(intent: ResolvedIntent, count: number): string {
  const area = intent.destination
    ? (intent.city ? " from " + intent.city : "") + " to " + intent.destination
    : intent.city ? " in " + intent.city : "";
  const budget = intent.maxPriceCents !== null ? " within " + euroFromCents(intent.maxPriceCents, "EUR") : "";
  const plural = CATEGORY[intent.domain];
  return count
    ? `Here are ${count} real ${plural} results${area}${budget} from Stuora. Open the category for full details. Results can change.`
    : `No matching ${plural} were found${area}${budget}. Try another city or a broader search. I will not invent results.`;
}

export async function runAssistant(deps: AssistantDeps, rawQuery: unknown, rawSelectedCity: unknown): Promise<AssistantReply> {
  if (typeof rawQuery !== "string") throw new HttpError(400, "QUERY", "Ask a question");
  const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 280);
  if (query.length < 2) throw new HttpError(400, "QUERY", "Ask a question");
  const selectedCity = typeof rawSelectedCity === "string" && isPlausibleCity(rawSelectedCity) ? rawSelectedCity.trim() : null;
  if (!(await deps.consumeQuota())) throw new HttpError(429, "RATE_LIMIT", "You have reached the assistant limit. Try again later.");

  const rules = parseBotIntent(query);
  const local = localUnderstanding(query);
  let grounded: GroundedIntent | null = null;
  let source: AssistantReply["source"] = "rules";
  let sourceLabel = "Keyword search";
  for (const provider of local.sufficient ? [] : deps.providers) {
    try {
      grounded = groundModelIntent(query, await provider.extract(query, deps.fetcher, deps.meter));
      source = provider.id; sourceLabel = provider.label;
      break;
    } catch (err) {
      // Provider failure or unusable output: try the next provider, then rules.
      // Log only our own fixed reason strings / error class, never model text or keys.
      const reason = err instanceof Error && /^provider (status \d{3}( [a-z_]{3,40})?|returned no content|budget exhausted)$|^no JSON object$/.test(err.message)
        ? err.message : err instanceof Error ? err.name : "unknown";
      console.warn(JSON.stringify({ event: "provider_failed", provider: provider.id, reason }));
    }
  }
  const domain = grounded?.domain ?? rules.domain;
  if (!domain) return { source, sourceLabel, intent: null, results: [], answer: botGuidance() };
  // Trips: the destination comes only from the deterministic parser ("nach Prag", "to
  // Prague"). The model's city is then not trusted as the departure (it would read
  // "Reise nach Prag" as trips leaving Prague), and the selected city is not imposed.
  // Read the trip places for the FINAL category, even when the model chose trips and the
  // keyword parser did not (e.g. "Reise nach Prag mit Freunden und Fahrrad im Frühling" parses as marketplace).
  const trip = domain === "trips" ? tripPlaces(query) : null;
  const destination = trip?.destination ?? null;
  const intent: ResolvedIntent = {
    domain,
    city: destination ? trip!.city : grounded?.city ?? rules.city ?? selectedCity,
    destination,
    maxPriceCents: grounded?.maxPriceCents ?? rules.maxPriceCents,
    // Quoted text wins; model keywords only narrow marketplace item searches.
    search: rules.search ?? (domain === "marketplace"
      ? grounded?.keywords ?? (local.sufficient && local.itemWords.length ? local.itemWords.join(" ") : null) : null),
  };
  // Quoted text stays an exact phrase. Unquoted marketplace requests match the student's own item
  // words by fragment (R-16, R-16b), with or without a model answer: a missing, failed, partial or
  // invented model answer cannot drop a word the student typed. A request with no item words
  // ("Marktplatz in Berlin") stays a general browse.
  if (!rules.search && domain === "marketplace") {
    const own = queryItemWords(query, intent.city);
    const terms = selectTerms(own, grounded?.keywords ?? null);
    intent.terms = terms.length ? terms : null;
    if (terms.length && !intent.search) intent.search = own.join(" ").slice(0, 60);
  } else if (!rules.search && intent.search) {
    const terms = searchTerms(intent.search);
    intent.terms = terms.length ? terms : null;
  }
  const results = (await deps.search(intent)).slice(0, 6);
  return { source, sourceLabel, intent, results, answer: deterministicAnswer(intent, results.length) };
}
