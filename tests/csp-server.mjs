// Serves the exported web app with the policy from dist/_headers ENFORCED (the deployed header is report-only)
// and records every violation the browser reports. Used by playwright.csp.config.ts (R-13).
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, appendFileSync, writeFileSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';

const root = process.env.CSP_DIST ?? 'dist';
const log = process.env.CSP_LOG ?? 'csp-report/violations.jsonl';
const port = Number(process.env.CSP_PORT ?? 4173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };

// The deployed policy, word for word. Only the test backend's host is added next to *.supabase.co.
export function enforcedPolicy(headers) {
  const line = headers.split('\n').find(l => /^\s*Content-Security-Policy(-Report-Only)?:/.test(l));
  if (!line) throw new Error('dist/_headers has no content security policy.');
  const policy = line.slice(line.indexOf(':') + 1).trim();
  return policy
    .replace('https://*.supabase.co;', 'https://*.supabase.co https://stuora-test.invalid;')
    .replace('wss://*.supabase.co;', 'wss://*.supabase.co https://stuora-test.invalid wss://stuora-test.invalid;')
    + '; report-uri /__csp-report';
}

if (process.argv[1]?.endsWith('csp-server.mjs')) {
  const policy = enforcedPolicy(readFileSync(join(root, '_headers'), 'utf8'));
  writeFileSync(log, '');
  createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__csp-report') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => { appendFileSync(log, body.replace(/\n/g, ' ') + '\n'); res.writeHead(204).end(); });
      return;
    }
    // Positive control: this page breaks the policy on purpose. No report for it = the harness is blind.
    if (url.pathname === '/__csp-control') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': policy });
      res.end('<!doctype html><title>control</title><p id="r">blocked</p><script>document.getElementById("r").textContent="RAN"</script>');
      return;
    }
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(normalize(root))) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404, { 'Content-Security-Policy': policy }).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': policy, 'Cache-Control': 'no-cache' });
    res.end(readFileSync(file));
  }).listen(port, '127.0.0.1');
}
