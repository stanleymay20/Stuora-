// Client for optional university verification. The server decides everything:
// institution-email (Edge Function) issues the code; confirm_institution_email,
// remove_student_affiliation, request_institution and my_student_verification
// are RPCs governed by RLS and server-side limits.
import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { MessageKey } from '../i18n/messages';
import { supabase } from '../backend/supabase';
import { invokeFunction, ServiceError } from '../backend/externalData';
import { hasGismaLoginEmail } from './studentAccess';

/** A ServiceError whose message also has a catalogue key for the translated screen. */
export class VerificationError extends ServiceError {
  constructor(code: string, message: string, readonly key: MessageKey) { super(code, message); }
}

export type Affiliation = {
  id: string; institution: string; email: string; grants_student: boolean; verified_at: string; expires_at: string;
};
export type PendingRequest = { id: string; institution_name: string; email_domain: string; created_at: string };
export type StudentVerification = {
  verified_student: boolean; via_login_email: boolean; affiliations: Affiliation[]; pending_requests: PendingRequest[];
};

export function decodeVerification(value: unknown): StudentVerification | null {
  const v = value as Partial<StudentVerification> | null;
  if (!v || typeof v.verified_student !== 'boolean' || !Array.isArray(v.affiliations) || !Array.isArray(v.pending_requests)) return null;
  return { verified_student: v.verified_student, via_login_email: v.via_login_email === true,
    affiliations: v.affiliations as Affiliation[], pending_requests: v.pending_requests as PendingRequest[] };
}

/** Server-confirmed verified-student state for the signed-in account. */
export function useStudentVerification(session: Session | null) {
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<StudentVerification | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    if (!userId) { setState(null); return; }
    setLoading(true); setFailed(false);
    try {
      const { data, error } = await supabase.rpc('my_student_verification');
      const decoded = error ? null : decodeVerification(data);
      if (!decoded) setFailed(true); else setState(decoded);
    } catch { setFailed(true); } finally { setLoading(false); }
  }, [userId]);
  useEffect(() => { setState(null); void reload(); }, [reload]);
  // While loading, a GISMA login address is a safe hint; the server stays the authority.
  const verifiedStudent = state ? state.verified_student : hasGismaLoginEmail(session);
  return { state, verifiedStudent, loading, failed, reload };
}

export type ConfirmOutcome =
  | { ok: true; verifiedStudent: boolean; needsManualReview: boolean }
  // `message` stays for existing callers; `key`/`vars` are for the translated screen.
  | { ok: false; message: string; key: MessageKey; vars?: Record<string, number> };

export async function sendInstitutionCode(email: string): Promise<{ institution: string | null; grantsStudent: boolean }> {
  return invokeFunction('institution-email', { email: email.trim() });
}

export async function confirmInstitutionCode(code: string): Promise<ConfirmOutcome> {
  const trimmed = code.replace(/\s+/g, '');
  if (!/^\d{8}$/.test(trimmed)) return { ok: false, message: 'Enter the 8-digit code from the email.', key: 'verify.codeFormat' };
  const { data, error } = await supabase.rpc('confirm_institution_email', { p_code: trimmed });
  if (error) return { ok: false, message: 'The code could not be checked. Try again.', key: 'verify.checkFailed' };
  const r = (data ?? {}) as { status?: string; verified_student?: boolean; needs_manual_review?: boolean; attempts_left?: number };
  switch (r.status) {
    case 'verified': return { ok: true, verifiedStudent: r.verified_student === true, needsManualReview: r.needs_manual_review === true };
    case 'incorrect': return { ok: false, message: r.attempts_left ? `That code is not right. ${r.attempts_left} attempt${r.attempts_left === 1 ? '' : 's'} left.` : 'That code is not right. Request a new code.',
      key: r.attempts_left ? (r.attempts_left === 1 ? 'verify.wrongLeftOne' : 'verify.wrongLeft') : 'verify.wrongNew', vars: { n: r.attempts_left ?? 0 } };
    case 'too_many_attempts': return { ok: false, message: 'Too many wrong codes. Request a new code.', key: 'verify.tooMany' };
    case 'expired': return { ok: false, message: 'This code has expired or was already used. Request a new code.', key: 'verify.expired' };
    default: return { ok: false, message: "We can't verify this address. If your university is missing, request it below.", key: 'verify.cannot' };
  }
}

export async function removeAffiliation(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_student_affiliation', { p_affiliation: id });
  if (error) throw new VerificationError('REMOVE', 'The address could not be removed. Try again.', 'verify.removeFailed');
}

export async function requestInstitution(name: string, emailDomain: string, countryCode: string, website: string): Promise<void> {
  const { error } = await supabase.rpc('request_institution', {
    p_name: name.trim(), p_email_domain: emailDomain.trim(),
    p_country_code: countryCode.trim() || null, p_website: website.trim() || null,
  });
  if (error) {
    const key: MessageKey = /already supported/i.test(error.message) ? 'verify.alreadySupported'
      : /too many/i.test(error.message) ? 'verify.requestLimit' : 'verify.requestFailed';
    throw new VerificationError('REQUEST', /already supported/i.test(error.message)
      ? 'This university is already supported. Verify your address above.'
      : /too many/i.test(error.message) ? 'You have sent several requests today. Try again tomorrow.'
      : 'Your request could not be sent. Check the details and try again.', key);
  }
}
