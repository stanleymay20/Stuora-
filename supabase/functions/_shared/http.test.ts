import { strict as assert } from "node:assert";
import { allowedOrigins, appOrigins, preflight } from "./http.ts";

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
  for (const project of [undefined, "https://other.supabase.co"]) {
    assert.equal(check(site, appOrigins(configured, project))?.status, 403);
  }
});
