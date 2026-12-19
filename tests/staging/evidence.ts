// Evidence rules for the staging acceptance runner, kept separate so they are unit-tested.
// A request that failed (non-2xx, network error, or no session) yields null, never "0 rows":
// an empty result is isolation evidence only when the request succeeded.
export type ApiResult = { status: number; data: unknown };
export const ok2xx = (status: number) => status >= 200 && status < 300;
export const countIfOk = (r: ApiResult): number | null => (ok2xx(r.status) && Array.isArray(r.data) ? r.data.length : null);
export const resultIds = (r: ApiResult): string[] | null => {
  if (!ok2xx(r.status)) return null;
  const results = (r.data as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return null;
  const ids: string[] = [];
  for (const row of results) {
    const id = row?.id;
    if (typeof id !== 'string' || !id.trim()) return null;
    ids.push(id);
  }
  return ids;
};

// Supabase can return a code or a message. Never treat a generic 400, an
// expired token or a rate limit as proof that a deleted account cannot sign in.
export function loginRefused(status: number, body: unknown, hasSession: boolean): boolean {
  if (status !== 400 || hasSession || !body || typeof body !== 'object') return false;
  const r = body as Record<string, unknown>;
  if (r.access_token || r.refresh_token || r.session) return false;
  if (r.error_code !== undefined) return r.error_code === 'invalid_credentials';
  return r.code === 'invalid_credentials' || r.message === 'Invalid login credentials';
}
