import type { Session } from '@supabase/supabase-js';

// Mirrors the server's member rule (private.is_member_account: a confirmed,
// non-anonymous email with a profile). The server is the authority through
// RLS and Storage policies; this only decides which screen to show.
//
// Verified-student status is a separate entitlement held by the server
// (private.is_verified_student); read it with useStudentVerification().
export type CatalogueAccess = 'member' | 'signed-out' | 'unconfirmed';

export function catalogueAccess(session: Session | null): CatalogueAccess {
  if (!session) return 'signed-out';
  const user = session.user as Session['user'] & { is_anonymous?: boolean };
  return user.email_confirmed_at && !user.is_anonymous && (user.email ?? '').trim() ? 'member' : 'unconfirmed';
}

// The legacy GISMA rule: a confirmed @gisma-student.com login address is a
// verified student without any further step. Used only as an instant hint
// while the server answer loads.
const GISMA_STUDENT_EMAIL = /^[^@\s]+@gisma-student\.com$/i;
export function hasGismaLoginEmail(session: Session | null): boolean {
  return !!session?.user.email_confirmed_at && GISMA_STUDENT_EMAIL.test((session.user.email ?? '').trim());
}
