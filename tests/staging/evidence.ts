// Evidence rules for the staging acceptance runner, kept separate so they are unit-tested.
// A request that failed (non-2xx, network error, or no session) yields null, never "0 rows":
// an empty result is isolation evidence only when the request succeeded.
export type ApiResult = { status: number; data: unknown };
export const ok2xx = (status: number) => status >= 200 && status < 300;
export const countIfOk = (r: ApiResult): number | null => (ok2xx(r.status) && Array.isArray(r.data) ? r.data.length : null);
export const resultIds = (r: ApiResult): string[] | null => {
  if (!ok2xx(r.status)) return null;
  const results = (r.data as { results?: unknown } | null)?.results;
  return Array.isArray(results) ? results.map(x => String((x as { id?: unknown }).id)) : null;
};
