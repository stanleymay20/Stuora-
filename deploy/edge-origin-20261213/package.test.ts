// Behaviour of the origin-only package, run against the PACKAGED files (not the repo's
// current functions): deno test --allow-read --allow-run=git deploy/edge-origin-20261213/package.test.ts
import assert from "node:assert/strict";
const assertEquals = (a: unknown, b: unknown, m?: string) => assert.deepEqual(a, b, m);

const here = new URL(".", import.meta.url);
const QA = "https://qa-employer-e04.gismate-staging.pages.dev";
const MAIN = "https://gismate-staging.pages.dev";
const STAGING = "https://uptjcspizukpjcoayhtn.supabase.co";
const PROD = "https://mljmifovcthvtuquvyzf.supabase.co";
const HOSTILE = ["https://0983d80c.gismate-staging.pages.dev", "https://qa-employer-e05.gismate-staging.pages.dev",
  "http://qa-employer-e04.gismate-staging.pages.dev", "https://qa-employer-e04.gismate-staging.pages.dev.evil.example",
  "https://evil.qa-employer-e04.gismate-staging.pages.dev", "null", "*", "https://gismate-staging.pages.dev.evil.example"];

for (const fn of ["external-data", "stuora-assistant", "delete-account", "institution-email"]) {
  Deno.test(`${fn}: packaged http.ts adds only the exact QA origin on staging`, async () => {
    const http = await import(new URL(`patched/${fn}/_shared/http.ts`, here).href);
    const base = await import(new URL(`baseline/${fn}/_shared/http.ts`, here).href);
    const staging: Set<string> = http.appOrigins("https://configured.example", STAGING);
    assertEquals([...staging].sort(), ["https://configured.example", MAIN, QA].sort());
    assertEquals([...base.appOrigins("https://configured.example", STAGING)].sort(), ["https://configured.example", MAIN].sort());
    assertEquals([...http.appOrigins("https://gismate.example", PROD)], ["https://gismate.example"], "production unchanged");
    assertEquals(http.appOrigins(undefined, undefined).size, 0);
    const pre = (origin: string) => http.preflight(new Request("https://x/", { method: "OPTIONS", headers: { Origin: origin } }), staging);
    assertEquals(pre(QA)?.status, 204);
    assertEquals(pre(QA)?.headers.get("Access-Control-Allow-Origin"), QA);
    assertEquals(pre(MAIN)?.status, 204);
    for (const bad of HOSTILE) {
      assertEquals(pre(bad)?.status, 403, bad);
      assertEquals(pre(bad)?.headers.get("Access-Control-Allow-Origin"), null, bad);
    }
  });
}

// The file functions inline their set; evaluate exactly the packaged expression.
const INLINE = [["group-file-download", "index.ts", "allowedOrigin", "STAGING_URL"],
  ["group-file-intake", "group-file-intake/index.ts", "webOrigin", "STAGING_API_URL"],
  ["listing-photo-intake", "listing-photo-intake/index.ts", "allowedOrigin", "STAGING_API_URL"]] as const;
for (const [fn, path, v, constant] of INLINE) {
  Deno.test(`${fn}: inline origin set is the secret plus the exact QA origin on staging only`, async () => {
    const text = await Deno.readTextFile(new URL(`patched/${fn}/${path}`, here));
    const line = text.split("\n").find(l => l.startsWith(`const ${v}s = new Set(`));
    assert(line, "set declaration present");
    const expr = line!.slice(`const ${v}s = `.length).replace(/;$/, "");
    const make = new Function(v, "url", constant, `return ${expr};`) as (a: string, u: string, s: string) => Set<string>;
    assertEquals([...make("https://configured.example", STAGING, STAGING)].sort(), ["https://configured.example", QA].sort());
    assertEquals([...make("", STAGING, STAGING)], [QA]);
    assertEquals([...make("https://gismate.example", PROD, STAGING)], ["https://gismate.example"], "other projects unchanged");
    assertEquals(make("", PROD, STAGING).size, 0);
    for (const bad of HOSTILE) assert(!make("https://configured.example", STAGING, STAGING).has(bad), bad);
    // Gates still use the single secret, never the set.
    assertEquals((text.match(new RegExp(`\\b${v}s\\b`, "g")) ?? []).length, 3, "set used only for CORS and origin rejection");
  });
}
