import { readFileSync } from 'node:fs';

// Runs after the suite: the control page must have been reported, and nothing else.
export function judge(lines) {
  const reports = lines.map(line => JSON.parse(line)['csp-report'] ?? {});
  const control = reports.filter(r => String(r['document-uri']).includes('/__csp-control'));
  const real = reports.filter(r => !control.includes(r));
  if (!control.length) throw new Error('Policy check is blind: the deliberate violation was not reported.');
  if (real.length) {
    const kinds = [...new Set(real.map(r => `${r['effective-directive'] ?? r['violated-directive']} blocked ${r['blocked-uri']} on ${r['document-uri']}`))];
    throw new Error(`${real.length} content security policy violation(s):\n${kinds.join('\n')}`);
  }
  return control.length;
}
export default function teardown() {
  const lines = readFileSync(process.env.CSP_LOG ?? 'csp-report/violations.jsonl', 'utf8').split('\n').filter(Boolean);
  console.log(`Content security policy enforced: 0 violations by the app (${judge(lines)} deliberate one(s) detected).`);
}
