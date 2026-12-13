#!/usr/bin/env python3
"""Builds the origin-only Edge Function package from the LIVE staging sources.

    python3 deploy/edge-origin-20261213/build.py          # writes baseline/ patched/ MANIFEST.tsv
    python3 deploy/edge-origin-20261213/build.py --check  # rebuilds in memory, fails if files on disk differ

baseline/<fn>/ : byte-exact copies of what is deployed on staging today (git blobs in
                 baseline.tsv). This is also the rollback package.
patched/<fn>/  : baseline plus ONLY the edits below. Each edit must match exactly once.
Nothing else from the repository is used: no newer providers.ts (take_ticketmaster_slot),
no newer institution-email hardening, no newer media limits or release gates.
"""
import hashlib, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
QA = "https://qa-employer-e04.gismate-staging.pages.dev"

HTTP_OLD = '''// Only the GISMATE staging project serves the stable Cloudflare Pages site.
// Keep preview subdomains and unrelated projects outside this exception.
export function appOrigins(raw: string | undefined, projectUrl: string | undefined): Set<string> {
  const origins = allowedOrigins(raw);
  if (projectUrl === "https://uptjcspizukpjcoayhtn.supabase.co") {
    origins.add("https://gismate-staging.pages.dev");
  }
  return origins;
}'''
HTTP_NEW = f'''// Only the GISMATE staging project serves the stable Cloudflare Pages site and the
// stable alias of the employer QA preview (branch qa/employer-e04). Exact origins only:
// preview hash subdomains, other aliases and unrelated projects stay outside.
export function appOrigins(raw: string | undefined, projectUrl: string | undefined): Set<string> {{
  const origins = allowedOrigins(raw);
  if (projectUrl === "https://uptjcspizukpjcoayhtn.supabase.co") {{
    origins.add("https://gismate-staging.pages.dev");
    origins.add("{QA}");
  }}
  return origins;
}}'''

def single_secret(var, staging_const):
    return (f'const {var} = Deno.env.get("STUORA_ALLOWED_WEB_ORIGIN") ?? "";',
            f'const {var} = Deno.env.get("STUORA_ALLOWED_WEB_ORIGIN") ?? "";\n'
            f'// Exact browser origins: the configured one plus, on the staging project only, the\n'
            f'// employer QA preview alias. No wildcard. The single secret still drives the gates.\n'
            f'const {var}s = new Set([{var}, ...(url === {staging_const} ? ["{QA}"] : [])].filter(o => o !== ""));')

EDITS = {
    "external-data": {"_shared/http.ts": [(HTTP_OLD, HTTP_NEW)]},
    "stuora-assistant": {"_shared/http.ts": [(HTTP_OLD, HTTP_NEW)]},
    "delete-account": {"_shared/http.ts": [(HTTP_OLD, HTTP_NEW)]},
    "institution-email": {"_shared/http.ts": [(HTTP_OLD, HTTP_NEW)]},
    "group-file-download": {"index.ts": [
        single_secret("allowedOrigin", "STAGING_URL"),
        ("if (origin && origin === allowedOrigin) {", "if (origin && allowedOrigins.has(origin)) {"),
        ("if (origin && origin !== allowedOrigin)", "if (origin && !allowedOrigins.has(origin))"),
    ]},
    "group-file-intake": {"group-file-intake/index.ts": [
        single_secret("webOrigin", "STAGING_API_URL"),
        ("if (origin && origin === webOrigin) {", "if (origin && webOrigins.has(origin)) {"),
        ("if (origin && origin!==webOrigin) return", "if (origin && !webOrigins.has(origin)) return"),
    ]},
    "listing-photo-intake": {"listing-photo-intake/index.ts": [
        single_secret("allowedOrigin", "STAGING_API_URL"),
        ("  if (origin === allowedOrigin) {", "  if (origin !== null && allowedOrigins.has(origin)) {"),
        ("if (origin && origin !== allowedOrigin) return", "if (origin && !allowedOrigins.has(origin)) return"),
    ]},
}

def blob(b):
    return subprocess.run(["git", "cat-file", "-p", b], check=True, capture_output=True, cwd=HERE).stdout

def build():
    out = {}
    for line in open(os.path.join(HERE, "baseline.tsv"), encoding="utf-8"):
        if line.startswith("#") or not line.strip():
            continue
        fn, path, b = line.rstrip("\n").split("\t")
        data = blob(b)
        out[("baseline", fn, path)] = data
        text = data.decode("utf-8")
        for old, new in EDITS.get(fn, {}).get(path, []):
            if text.count(old) != 1:
                sys.exit(f"edit for {fn}/{path} matched {text.count(old)} times: {old[:60]!r}")
            text = text.replace(old, new)
        out[("patched", fn, path)] = text.encode("utf-8")
    for fn, files in EDITS.items():
        for path in files:
            if out[("baseline", fn, path)] == out[("patched", fn, path)]:
                sys.exit(f"no change produced for {fn}/{path}")
    return out

def manifest(out):
    rows = ["kind\tfunction\tpath\tsha256\tbytes"]
    for (kind, fn, path), data in sorted(out.items()):
        rows.append(f"{kind}\t{fn}\t{path}\t{hashlib.sha256(data).hexdigest()}\t{len(data)}")
    return ("\n".join(rows) + "\n").encode()

if __name__ == "__main__":
    out = build()
    files = {os.path.join(HERE, k, fn, p): d for (k, fn, p), d in out.items()}
    files[os.path.join(HERE, "MANIFEST.tsv")] = manifest(out)
    if "--check" in sys.argv:
        bad = [p for p, d in files.items() if not os.path.exists(p) or open(p, "rb").read() != d]
        if bad:
            sys.exit("package out of date: " + ", ".join(os.path.relpath(p, HERE) for p in bad))
        print(f"package verified: {len(files) - 1} files match baseline.tsv + edits")
    else:
        for p, d in files.items():
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, "wb").write(d)
        print(f"wrote {len(files) - 1} files + MANIFEST.tsv")
