import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// The migration role on Supabase holds TRIGGER on auth.users but does not own it.
test('Employer auth.users trigger installs, rolls back and reinstalls without table ownership', () => {
  const out = execFileSync(process.execPath, [new URL('../scripts/auth-owner-probe.mjs', import.meta.url).pathname], { encoding: 'utf8' });
  for (const step of ['install function', 'install trigger', 'rollback: neutralise function', 'reinstall function', 'reinstall trigger (guarded)'])
    assert.match(out, new RegExp(`^OK +${step.replace(/[()]/g, '\\$&')}$`, 'm'), step);
  assert.match(out, /^FAIL drop trigger as non-owner .* 42501/m);
  assert.match(out, /triggers on auth\.users after reinstall: 1$/m);
  assert.match(out, /state after email change: revoked$/m);
});
