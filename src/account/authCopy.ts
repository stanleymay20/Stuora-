import type { AuthError } from '@supabase/supabase-js';
import type { MessageKey } from '../i18n/messages';
type AuthAction = 'sign-in' | 'sign-up';
// Never leak raw provider or account-enumeration details to students. Returns a message key.
export function stuoraAuthError(error: Pick<AuthError, 'code' | 'message'>, action: AuthAction): MessageKey {
  switch (error.code) {
    case 'invalid_credentials': return 'auth.error.invalidCredentials';
    case 'email_not_confirmed': return 'auth.error.emailNotConfirmed';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'auth.error.rateLimited';
    case 'email_address_not_authorized': return 'auth.error.emailUnavailable';
    case 'weak_password': return 'auth.error.weakPassword';
    case 'signup_disabled': return 'auth.error.signupDisabled';
    default: return action === 'sign-up' ? 'auth.error.signupFailed' : 'auth.error.signinFailed';
  }
}
