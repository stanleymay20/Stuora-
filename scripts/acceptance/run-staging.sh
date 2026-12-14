#!/usr/bin/env bash
# Runs the staging acceptance runner for ONE approved QA run with credential hygiene enforced:
#   scripts/acceptance/run-staging.sh <run>
# Works wherever both staging hosts are reachable (this sandbox once allowed, or Stanley's own
# computer). It never prints credentials: the runner's raw output goes to a 0600 file, is scanned
# for every manifest password and for bearer/JWT tokens, and only a sanitised summary (statuses,
# counts, ids from .local/<run>-results.json) is printed. On any leak the raw output and all
# Playwright artefacts are destroyed and the script fails.
set -euo pipefail
run="${1:-}"; [[ "$run" =~ ^[a-z0-9]{4,16}$ ]] || { echo "usage: $0 <run id>"; exit 2; }
cd "$(dirname "$0")/../.."
manifest=".local/qa-accounts-$run.json"; ledger=".local/$run-ledger.json"
for f in "$manifest" "$ledger"; do
  [ -f "$f" ] || { echo "missing $f"; exit 2; }
  [ "$(stat -c %a "$f")" = 600 ] || { echo "$f must be mode 0600"; exit 2; }
done
git check-ignore -q "$manifest" || { echo "$manifest is not git-ignored; refusing"; exit 2; }
for host in uptjcspizukpjcoayhtn.supabase.co qa-employer-e04.gismate-staging.pages.dev; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$host/" || true)
  [ "$code" != 000 ] || { echo "cannot reach $host; nothing was run"; exit 3; }
done
raw=".local/$run-runner-output.txt"; umask 077; : > "$raw"; chmod 600 "$raw"
set +e
QA_RUN="$run" npx playwright test -c playwright.staging.config.ts > "$raw" 2>&1
status=$?
set -e
# Leak scan: passwords of this run, bearer headers and JWT-shaped tokens, in output and artefacts.
leaks=$(node scripts/acceptance/leak-scan.mjs "$manifest" "$raw" test-results playwright-report)
if [ "$leaks" != 0 ]; then
  shred -u "$raw" 2>/dev/null || rm -f "$raw"; rm -rf test-results playwright-report
  echo "LEAK CHECK FAILED ($leaks occurrence(s)); raw output and artefacts destroyed. Treat this run's credentials as exposed."
  exit 4
fi
rm -rf test-results playwright-report
echo "leak check: 0 credentials or tokens in output and artefacts"
results=".local/$run-results.json"
[ -f "$results" ] && node -e '
  const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  for (const [id, t] of Object.entries(r.tests)) console.log(`${t.outcome.padEnd(4)}  ${id}  ${JSON.stringify(t.evidence)}`);' "$results"
grep -E '^\s+[0-9]+ (passed|failed|skipped|did not run)' "$raw" || true
exit "$status"
