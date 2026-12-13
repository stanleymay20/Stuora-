import type { MessageKey } from '../i18n/messages';
// Each check returns a message key ('' when valid); the screen translates it.
export type ValidationIssue = MessageKey | '';

export function emailError(email: string): ValidationIssue {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'validation.email';
  return '';
}

export function credentialsError(email: string, password: string, signup: boolean): ValidationIssue {
  const emailIssue = emailError(email);
  if (emailIssue) return emailIssue;
  if (!password) return 'validation.password';
  if (signup && password.length < 8) return 'validation.passwordLength';
  return '';
}

export function newPasswordError(password: string, confirmation: string): ValidationIssue {
  if (password.length < 8) return 'validation.newPasswordLength';
  if (password !== confirmation) return 'validation.passwordMismatch';
  return '';
}

export function profileError(name: string, city: string, bio: string): ValidationIssue {
  if (name.trim().length < 2 || name.trim().length > 80) return 'validation.nameLength';
  if (city.trim().length < 2 || city.trim().length > 120) return 'validation.cityLength';
  if (bio.trim().length > 600) return 'validation.bioLength';
  return '';
}
