// Pure helper: no React Native imports, so Node tests can load it directly.
/**
 * Maps employer RPC failures to specific, non-revealing notices. The server raises
 * 22023 with a user-safe sentence for validation problems; 42501 (insufficient_privilege)
 * when employer review is not open in this environment or the account does not qualify
 * (the two are deliberately indistinguishable server-side); anything else is transport.
 */
export function employerErrorNotice(error: unknown, review: boolean, stage: 'action' | 'status'): string {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message.trim() : '';
  if (code === '22023' && message && message.length <= 120 && /^[\p{L}\p{N} .,'’()-]+$/u.test(message)) return message + '.';
  if (code === '42501') {
    if (message === 'This vacancy is not currently available') return 'This vacancy is not currently available.';
    return review
      ? 'Employer review is not open in this environment, or this account is not the platform administrator.'
      : 'Employer registration is not open right now, or this account cannot use it yet. It needs a confirmed email and a completed profile.';
  }
  if (!code) return 'Could not reach GISMATE. Check your connection and try again.';
  return stage === 'action'
    ? (review ? 'Decision not saved. Refresh before retrying.' : 'Request not sent. Refresh your status before retrying.')
    : 'Could not confirm the latest status. Refresh before retrying.';
}
