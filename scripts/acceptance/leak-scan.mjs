// Counts credential leaks in files: every manifest password, bearer headers and JWT-shaped
// tokens. Prints ONLY the count, never what matched.
//   node scripts/acceptance/leak-scan.mjs <manifest.json> <file-or-dir>...
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function countLeaks(passwords, texts) {
  let n = 0;
  for (const t of texts) {
    n += passwords.filter(p => p && t.includes(p)).length;
    n += (t.match(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g) || []).length;
    n += (t.match(/Bearer\s+[A-Za-z0-9._-]{20,}/g) || []).length;
  }
  return n;
}
function files(p, out = []) {
  if (!existsSync(p)) return out;
  if (statSync(p).isDirectory()) for (const f of readdirSync(p)) files(join(p, f), out); else out.push(p);
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [manifest, ...targets] = process.argv.slice(2);
  const passwords = JSON.parse(readFileSync(manifest, 'utf8')).accounts.map(a => a.password);
  process.stdout.write(String(countLeaks(passwords, targets.flatMap(t => files(t)).map(f => readFileSync(f, 'latin1')))));
}
