# gismate.de pre-launch site

Static, bilingual (EN/DE) pre-launch page for gismate.de. Separate from the GISMATE application
(repository `Stuora-`, its staging and production projects): no app code, no backend, no JavaScript,
no cookies, no analytics, no external fonts or requests.

- `node build.mjs --preview` builds a review version (noindex, preview banner, imprint fields marked
  "to be completed"). Never attach a preview build to gismate.de.
- `node build.mjs` builds the public version. It **refuses** unless `operator.json` holds the operator's
  real imprint details and `"confirmed": true` (see `operator.example.json`). Nothing is invented.

Hosting: Cloudflare Pages project `gismate-site` (Free plan), build command `node build.mjs`
(or `--preview`), output directory `dist`. Security headers in `dist/_headers`; www → apex redirect
is a Cloudflare Redirect Rule on the zone.
