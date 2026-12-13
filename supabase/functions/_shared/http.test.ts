import { strict as assert } from "node:assert";
import { allowedOrigins, appOrigins, preflight, singleSecretOrigins, STAGING_PAGES_ORIGINS } from "./http.ts";

Deno.test("allowed origins tolerate trailing slash, quotes and case but never paths", () => {
  const host = "https://stuora-preview-git-fix-stuora-gen-ac6adc-stanleymay20s-projects.vercel.app";
  for (const raw of [host, host + "/", `"${host}"`, ` ${host}/ `, host.toUpperCase().replace("HTTPS", "https")]) {
    assert.deepEqual([...allowedOrigins(raw)], [host], raw);
  }
  assert.equal(allowedOrigins(host + "/app").size, 0);
  assert.equal(allowedOrigins("http://evil.example").size, 0);
  assert.deepEqual([...allowedOrigins(`${host}/, https://b.example`)].sort(), ["https://b.example", host].sort());
});

Deno.test("Pages preflights are scoped to one site and one staging project", () => {
  const site = "https://gismate-staging.pages.dev";
  const configured = "https://example.org";
  const staging = appOrigins(configured, "https://uptjcspizukpjcoayhtn.supabase.co");
  const check = (origin: string, origins: Set<string>) =>
    preflight(new Request("https://example.org", { method: "OPTIONS", headers: { Origin: origin } }), origins);
  assert.equal(check(site, staging)?.status, 204);
  assert.equal(check(site, staging)?.headers.get("Access-Control-Allow-Origin"), site);
  assert.equal(check(configured, staging)?.status, 204);
  assert.equal(check("https://preview.gismate-staging.pages.dev", staging)?.status, 403);
  // Employer QA preview: its stable branch alias only, never per-deployment hashes or look-alikes.
  const qa = "https://qa-employer-e04.gismate-staging.pages.dev";
  assert.equal(check(qa, staging)?.status, 204);
  assert.equal(check(qa, staging)?.headers.get("Access-Control-Allow-Origin"), qa);
  for (const bad of ["https://0983d80c.gismate-staging.pages.dev", "https://qa-employer-e05.gismate-staging.pages.dev",
    "http://qa-employer-e04.gismate-staging.pages.dev", "https://qa-employer-e04.gismate-staging.pages.dev.evil.example",
    "https://evil.qa-employer-e04.gismate-staging.pages.dev", "null", "*"]) {
    assert.equal(check(bad, staging)?.status, 403, bad);
    assert.equal(check(bad, staging)?.headers.get("Access-Control-Allow-Origin"), null, bad);
  }
  for (const project of [undefined, "https://other.supabase.co"]) {
    assert.equal(check(site, appOrigins(configured, project))?.status, 403);
    assert.equal(check(qa, appOrigins(configured, project))?.status, 403, "production/other projects never get staging origins");
  }
});

Deno.test("staging Pages origins are exact, frozen and contain no wildcard", () => {
  assert.deepEqual([...STAGING_PAGES_ORIGINS], ["https://gismate-staging.pages.dev", "https://qa-employer-e04.gismate-staging.pages.dev"]);
  assert.ok(Object.isFrozen(STAGING_PAGES_ORIGINS));
  for (const o of STAGING_PAGES_ORIGINS) assert.match(o, /^https:\/\/[a-z0-9.-]+$/);
});

Deno.test("single-secret functions keep their configured origin and gain staging Pages origins on staging only", () => {
  const configured = "https://gismate-staging.pages.dev";
  const staging = singleSecretOrigins(configured, "https://uptjcspizukpjcoayhtn.supabase.co");
  assert.deepEqual([...staging].sort(), [...STAGING_PAGES_ORIGINS].sort());
  const custom = singleSecretOrigins("https://custom.example", "https://uptjcspizukpjcoayhtn.supabase.co");
  assert.ok(custom.has("https://custom.example") && custom.has("https://qa-employer-e04.gismate-staging.pages.dev"));
  const prod = singleSecretOrigins("https://gismate.example", "https://mljmifovcthvtuquvyzf.supabase.co");
  assert.deepEqual([...prod], ["https://gismate.example"]);
  assert.equal(singleSecretOrigins(undefined, undefined).size, 0);
  assert.equal(singleSecretOrigins("*", "https://mljmifovcthvtuquvyzf.supabase.co").size, 0);
});
