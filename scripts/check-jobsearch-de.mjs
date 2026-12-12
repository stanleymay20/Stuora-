// Manual, aggregate-only source qualification. Never part of the application.
import { pathToFileURL } from 'node:url';
export function measure(data, now = Date.now()) {
  if (!Array.isArray(data?.hits)) throw Error('Unexpected search response');
  const ids = new Set();
  let active = 0, recent = 0, unknownDeadline = 0;
  for (const ad of data.hits) {
    if (!ad?.id || ad.removed !== false || ad.removed_date ||
        !['Tyskland','Germany','Deutschland'].includes(ad.workplace_address?.country)) continue;
    if (ids.has(ad.id)) continue;
    ids.add(ad.id);
    // Skip ambiguous near-deadline or timezone-free records until confirmed.
    const epoch = v => typeof v === 'string' && /(?:Z|[+-]\d\d:?\d\d)$/.test(v) ? Date.parse(v) : NaN;
    const end = epoch(ad.application_deadline);
    if (!Number.isFinite(end)) { unknownDeadline++; continue; }
    if (end <= now) continue;
    const published = epoch(ad.publication_date);
    if (!Number.isFinite(published) || published > now) continue;
    active++;
    if (now - published <= 7*86400000) recent++;
  }
  return { checkedUTC:new Date(now).toISOString(), sampled:data.hits.length, germanNonRemoved:ids.size,
    unknownDeadline, activeDated:active, publishedWithinWeek:recent };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const hits = [];
    let total;
    do {
      const response = await fetch('https://jobsearch.api.jobtechdev.se/search?abroad=true&limit=100&offset='+hits.length,
        { headers:{Accept:'application/json'}, redirect:'error', signal:AbortSignal.timeout(25000) });
      if (!response.ok) throw Error();
      const page = await response.json();
      total ??= page.total.value;
      if (!Number.isSafeInteger(total) || total < 0 || total > 1000 ||
          total !== page.total.value || !Array.isArray(page.hits) ||
          (!page.hits.length && total > 0)) throw Error();
      hits.push(...page.hits);
    } while (hits.length < total);
    if (hits.length !== total || hits.some(a => !a.id) || new Set(hits.map(a => a.id)).size !== total) throw Error();
    console.log(JSON.stringify({query:'abroad=true',total,
      missingCountry:hits.filter(a => !a.workplace_address?.country).length,
      countries:[...new Set(hits.map(a=>a.workplace_address?.country).filter(Boolean))].sort(),
      ...measure({hits})},null,2));
  } catch {
    console.error('JobSearch unavailable or unexpected response. Coverage unknown.');
    process.exitCode = 1;
  }
}
