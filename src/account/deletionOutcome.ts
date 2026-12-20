import { useSyncExternalStore } from 'react';
import { supabase } from '../backend/supabase';
import { ServiceError } from '../backend/externalData';
import type { MessageKey } from '../i18n/messages';

export type AccountState = 'gone' | 'exists' | 'unknown';

/**
 * Asks the sign-in service whether the account behind this token still exists. Only its own
 * "user not found" proves a deletion. An ended session, a refusal or no answer proves nothing.
 */
export async function accountState(token: string, userId: string, timeoutMs = 8000): Promise<AccountState> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); });
  try {
    const reply = await Promise.race([supabase.auth.getUser(token), late]);
    if (!reply) return 'unknown';
    if (reply.data.user?.id === userId) return 'exists';
    return reply.error?.code === 'user_not_found' ? 'gone' : 'unknown';
  } catch { return 'unknown'; } finally { clearTimeout(timer); }
}

/** Could the server have deleted the account although this error arrived? Then nothing may be claimed without asking. */
export function mayHaveDeleted(error: unknown): boolean {
  return !(error instanceof ServiceError)
    || ['NO_RESPONSE', 'UNAVAILABLE', 'AUTH', 'ACCOUNT_DELETE_FAILED', 'ACCOUNT_UNCONFIRMED'].includes(error.code);
}
/** No usable answer at all: the request may still be running, so "still exists" is only true for now. */
export const mayStillRun = (error: unknown) =>
  !(error instanceof ServiceError) || ['NO_RESPONSE', 'UNAVAILABLE', 'ACCOUNT_UNCONFIRMED'].includes(error.code);

// The account screen changes when the session ends, so the result lives outside it. Memory only.
let notice: MessageKey | null = null;
const listeners = new Set<() => void>();
export function setDeletionNotice(next: MessageKey | null) { notice = next; listeners.forEach(l => l()); }
export const useDeletionNotice = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => notice, () => notice);
