// Typed client for the external-data and stuora-assistant Edge Functions.
// Keys stay server-side; the client only sends the signed-in user's JWT.
import { supabase } from './supabase';
import { decodeExternalFeed, type Attribution, type FeedKind, type FeedReply } from './externalFeedReply';
export type { Attribution, FeedReply, Opportunity } from './externalFeedReply';

export type CityCandidate = {
  name: string; region: string; country: string; countryCode: string;
  // Present when the Gismate Location Engine (GeoNames) answered.
  district?: string; latitude?: number; longitude?: number; population?: number; geonameId?: number;
};
const OSM_CITY_ATTRIBUTION: Attribution = { id: 'nominatim', label: 'City data © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' };
/** The source the server named, if it is one we know how to credit; OpenStreetMap otherwise (older servers). */
export function cityAttribution(value: unknown): Attribution {
  const a = value as Partial<Attribution> | null;
  if (a && a.id === 'geonames' && a.url === 'https://www.geonames.org/' && typeof a.label === 'string' && a.label.length < 80) return a as Attribution;
  return OSM_CITY_ATTRIBUTION;
}

export class ServiceError extends Error {
  /** Extra stable fields a function returned with its error (e.g. delete-account's `deletion`). */
  constructor(readonly code: string, message: string, readonly details: Record<string, unknown> = {}) { super(message); }
}

export async function invokeFunction<T>(fn: string, body: Record<string, unknown>, signal?: AbortSignal, timeout = 14000): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body, signal, timeout });
  if (error) {
    let code = 'UNAVAILABLE', message = 'This service is temporarily unavailable.';
    const details: Record<string, unknown> = {};
    const ctx = (error as { context?: unknown }).context;
    // No HTTP response at all: network failure or the browser blocked it (CORS / origin).
    if (!(ctx instanceof Response)) code = 'NO_RESPONSE';
    if (ctx instanceof Response) {
      try {
        const payload = await ctx.json();
        if (typeof payload?.code === 'string') code = payload.code;
        if (typeof payload?.error === 'string' && payload.error.length < 160) message = payload.error;
        if (payload?.deletion && typeof payload.deletion === 'object') details.deletion = payload.deletion;
        if (typeof payload?.reason === 'string') details.reason = payload.reason;
      } catch { /* keep the generic message */ }
    }
    throw new ServiceError(code, message, details);
  }
  return data as T;
}

export const lookupCity = (query: string) =>
  invokeFunction<{ candidates: CityCandidate[]; attribution: Attribution }>('external-data', { action: 'city', query });
export async function loadExternalFeed(kind: FeedKind, city: string, query: string, signal?: AbortSignal): Promise<FeedReply> {
  const data = await invokeFunction<unknown>('external-data', { action: 'feed', kind, city, query }, signal);
  const feed = decodeExternalFeed(data, kind);
  if (!feed) throw new ServiceError('INVALID_FEED', 'External sources returned an unexpected response. Try again.');
  return feed;
}

// --- VBB journey planning (external-data "journey") ---------------------------
export type TransitStop = { name: string; planned: string; realtime: string | null; platform: string | null };
export type TransitLeg = { mode: 'ride' | 'walk' | 'transfer'; line: string | null; category: string | null; direction: string | null; from: TransitStop; to: TransitStop };
export type TransitTrip = { departure: string; arrival: string; durationMinutes: number | null; changes: number; legs: TransitLeg[] };
export type JourneyReply = {
  status: 'ok' | 'no_connection' | 'unknown_place';
  environment: 'test' | 'production';
  from: { name: string } | null; to: { name: string } | null;
  trips: TransitTrip[];
  attribution: { label: string; url: string };
};
const ISO_BERLIN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
function decodeStop(v: unknown): v is TransitStop {
  const s = v as TransitStop;
  return !!s && text(s.name, 160) && ISO_BERLIN.test(s.planned) && (s.realtime === null || ISO_BERLIN.test(s.realtime))
    && (s.platform === null || text(s.platform, 20));
}
/** Strict shape check: anything unexpected is treated as an unavailable service. */
export function decodeJourney(data: unknown): JourneyReply | null {
  const r = data as JourneyReply;
  if (!r || !['ok', 'no_connection', 'unknown_place'].includes(r.status) || !['test', 'production'].includes(r.environment)) return null;
  if (!Array.isArray(r.trips) || r.trips.length > 6 || !r.attribution || !text(r.attribution.label, 120)
    || r.attribution.url !== 'https://www.vbb.de') return null;
  if ((r.status === 'ok') !== (r.trips.length > 0)) return null;
  if (r.status !== 'unknown_place' && (!r.from || !r.to)) return null;
  for (const place of [r.from, r.to]) {
    if (place !== null && (!place || !text(place.name, 160))) return null;
  }
  for (const t of r.trips) {
    if (!t || !Number.isInteger(t.changes) || t.changes < 0 ||
        (t.durationMinutes !== null && (!Number.isFinite(t.durationMinutes) || t.durationMinutes < 0))) return null;
    if (!ISO_BERLIN.test(t.departure) || !ISO_BERLIN.test(t.arrival) || !Array.isArray(t.legs) || !t.legs.length || t.legs.length > 20) return null;
    for (const l of t.legs) {
      if (!l || !['ride', 'walk', 'transfer'].includes(l.mode) || !decodeStop(l.from) || !decodeStop(l.to)) return null;
      if ((l.line !== null && !text(l.line, 40)) || (l.direction !== null && !text(l.direction, 80))) return null;
    }
  }
  return r;
}
export async function planJourney(from: string, to: string, signal?: AbortSignal): Promise<JourneyReply> {
  const data = await invokeFunction<unknown>('external-data', { action: 'journey', from, to }, signal, 25000); // VBB may take 10 s for the stops and 10 s for the journey
  const reply = decodeJourney(data);
  if (!reply) throw new ServiceError('INVALID_JOURNEY', 'VBB returned an unexpected response. Try again or use the VBB planner.');
  return reply;
}
