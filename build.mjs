// Builds the static GISMATE pre-launch site into dist/.
//   node build.mjs            -> public build: refuses to run unless operator.json holds the operator's
//                                real imprint details and confirmed: true (no placeholders, nothing invented)
//   node build.mjs --preview  -> preview build for review on *.pages.dev: noindex, visible preview banner,
//                                imprint fields shown as "to be completed"; never attach it to gismate.de
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { content } from './src/content.mjs';

const preview = process.argv.includes('--preview');
const SITE = 'https://gismate.de';
const UPDATED = { en: '22 December 2026', de: '22. Dezember 2026' };
const PLACEHOLDER = /\[\[|TODO|TBD|placeholder|example\./i;

const raw = existsSync('operator.json') ? JSON.parse(readFileSync('operator.json', 'utf8')) : {};
const need = ['name', 'address', 'email', 'privacyEmail', 'responsible', 'supervisoryAuthority'];
const missing = need.filter(k => { const v = raw[k]; const s = Array.isArray(v) ? v.join(' ') : v; return !s || PLACEHOLDER.test(s); });
if (!preview && (missing.length || raw.confirmed !== true)) {
  console.error(`Public build refused: operator.json must hold the operator's real details (${missing.join(', ') || 'none missing'}) and "confirmed": true.`);
  process.exit(1);
}
const todo = (label) => `[[${label} — to be completed by the operator]]`;
const op = {
  name: raw.name && !missing.includes('name') ? raw.name : todo('Operator name'),
  address: Array.isArray(raw.address) && !missing.includes('address') ? raw.address : [todo('Postal address')],
  email: raw.email && !missing.includes('email') ? raw.email : 'hello@gismate.de',
  privacyEmail: raw.privacyEmail && !missing.includes('privacyEmail') ? raw.privacyEmail : 'privacy@gismate.de',
  responsible: raw.responsible && !missing.includes('responsible') ? raw.responsible : todo('Person responsible, with address'),
  supervisoryAuthority: raw.supervisoryAuthority && !missing.includes('supervisoryAuthority') ? raw.supervisoryAuthority : todo('Supervisory authority'),
};

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mark = readFileSync('assets/gismate-mark.svg', 'utf8').replace(/<\?xml[^>]*>/, '').replace('<svg ', '<svg class="mark" ');
const altPath = { '/': '/de/', '/de/': '/', '/imprint/': '/de/impressum/', '/de/impressum/': '/imprint/', '/privacy/': '/de/datenschutz/', '/de/datenschutz/': '/privacy/' };

function page(t, path, title, body, { noindex = false } = {}) {
  const alt = altPath[path];
  const robots = preview || noindex ? '<meta name="robots" content="noindex, nofollow">' : '';
  const banner = preview ? `<div class="preview" role="note">${t.lang === 'de' ? 'Vorschau – nicht öffentlich. Impressumsangaben fehlen noch.' : 'Preview — not public. Imprint details still missing.'}</div>` : '';
  return `<!DOCTYPE html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(t.description)}">
${robots}
<link rel="canonical" href="${SITE}${path}">
${alt ? `<link rel="alternate" hreflang="${t.lang}" href="${SITE}${path}">
<link rel="alternate" hreflang="${t.other}" href="${SITE}${alt}">
<link rel="alternate" hreflang="x-default" href="${SITE}/">` : ''}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(t.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}${path}">
<meta name="theme-color" content="#17152F">
<link rel="icon" type="image/svg+xml" href="/assets/gismate-mark.svg">
<link rel="icon" type="image/png" href="/assets/favicon.png">
<link rel="stylesheet" href="/assets/site.css">
</head>
<body>
<a class="skip" href="#main">${t.skip}</a>
${banner}
<header class="top">
  <a class="brand" href="${t.home}" aria-label="GISMATE — ${t.lang === 'de' ? 'Startseite' : 'start page'}">${mark}<span>GISMATE</span></a>
  ${alt ? `<a class="lang" href="${alt}" hreflang="${t.other}" lang="${t.other}">${t.otherLabel}</a>` : ''}
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <nav aria-label="${t.lang === 'de' ? 'Rechtliches' : 'Legal'}">
    <a href="mailto:${op.email}">${t.footerContact}</a>
    <a href="${t.imprint}">${t.footerImprint}</a>
    <a href="${t.privacy}">${t.footerPrivacy}</a>
  </nav>
  <p>© 2026 GISMATE</p>
</footer>
</body>
</html>
`;
}

function home(t) {
  const cards = (items) => items.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n');
  return page(t, t.home, t.title, `
<section class="hero">
  <p class="status"><span class="dot" aria-hidden="true"></span>${esc(t.status)}</p>
  <h1>${esc(t.heroTitle)}</h1>
  <p class="lead">${esc(t.heroText)}</p>
  <a class="cta" href="mailto:${op.email}">${esc(t.contact)}<span class="addr">${esc(op.email)}</span></a>
</section>
<section class="band" aria-labelledby="f">
  <h2 id="f">${esc(t.featuresTitle)}</h2>
  <ul class="grid">${cards(t.features)}</ul>
</section>
<section class="band alt" aria-labelledby="t">
  <h2 id="t">${esc(t.trustTitle)}</h2>
  <ul class="grid four">${cards(t.trust)}</ul>
</section>
<section class="band beta" aria-labelledby="b">
  <h2 id="b">${esc(t.betaTitle)}</h2>
  <p>${esc(t.betaText)}</p>
  <a class="cta" href="mailto:${op.email}">${esc(t.contact)}<span class="addr">${esc(op.email)}</span></a>
</section>`);
}

function imprint(t) {
  return page(t, t.imprint, `${t.imprintTitle} — GISMATE`, `
<article class="legal">
  <h1>${esc(t.imprintTitle)}</h1>
  <p class="muted">${esc(t.imprintLead)}</p>
  <h2>${esc(t.operatorLabel)}</h2>
  <p>${esc(op.name)}<br>${op.address.map(esc).join('<br>')}</p>
  <h2>${esc(t.contactLabel)}</h2>
  <p>${esc(t.emailLabel)}: <a href="mailto:${op.email}">${esc(op.email)}</a></p>
  <h2>${esc(t.responsibleLabel)}</h2>
  <p>${esc(op.responsible)}</p>
  <h2>${esc(t.disputeTitle)}</h2>
  <p>${esc(t.disputeText)}</p>
  <p class="muted">${esc(t.updated)}: ${UPDATED[t.lang]}</p>
</article>`);
}

function privacy(t) {
  const sections = t.privacySections(op).map(([h, p]) => `<h2>${esc(h)}</h2>\n<p>${esc(p)}</p>`).join('\n');
  return page(t, t.privacy, `${t.privacyTitle} — GISMATE`, `
<article class="legal">
  <h1>${esc(t.privacyTitle)}</h1>
  <p class="muted">${esc(t.privacyLead)}</p>
  ${sections}
  <p class="muted">${esc(t.updated)}: ${UPDATED[t.lang]}</p>
</article>`);
}

rmSync('dist', { recursive: true, force: true });
const write = (p, s) => { mkdirSync(`dist${p}`, { recursive: true }); writeFileSync(`dist${p}index.html`, s); };
for (const t of Object.values(content)) { write(t.home, home(t)); write(t.imprint, imprint(t)); write(t.privacy, privacy(t)); }
const en = content.en;
writeFileSync('dist/404.html', page(en, '/404', `${en.notFoundTitle} — GISMATE`, `<article class="legal"><h1>${en.notFoundTitle}</h1><p>${en.notFoundText} <a href="/">${en.backHome}</a> · <a href="/de/" lang="de">Zur Startseite</a></p></article>`, { noindex: true }));
mkdirSync('dist/assets', { recursive: true });
for (const f of ['gismate-mark.svg', 'favicon.png', 'site.css']) copyFileSync(`assets/${f}`, `dist/assets/${f}`);
writeFileSync('dist/robots.txt', preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(altPath).map(p => `  <url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
mkdirSync('dist/.well-known', { recursive: true });
writeFileSync('dist/.well-known/security.txt', `Contact: mailto:support@gismate.de\nExpires: 2027-12-31T23:00:00.000Z\nPreferred-Languages: en, de\nCanonical: ${SITE}/.well-known/security.txt\n`);
writeFileSync('dist/_headers', `/*
  Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin
${preview ? '  X-Robots-Tag: noindex, nofollow\n' : ''}/assets/*
  Cache-Control: public, max-age=86400
`);
console.log(`${preview ? 'Preview' : 'Public'} build written to dist/ (${missing.length ? 'missing: ' + missing.join(', ') : 'operator complete'})`);
