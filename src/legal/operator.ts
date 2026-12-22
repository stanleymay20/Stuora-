// Operator and legal-text configuration for the Impressum (§ 5 DDG), privacy
// notice (Art. 13 GDPR), terms and safety pages. These values are public by
// nature, so EXPO_PUBLIC_* is appropriate; no secret may ever be placed here.
// Production builds refuse to run until every required field is filled and
// the operator has confirmed that a lawyer reviewed the texts.
export type OperatorEnvironment = Record<string, string | undefined>;
export type OperatorConfig = {
  name: string;
  address: string;
  email: string;
  representative: string;
  register: string;
  vatId: string;
  privacyContact: string;
  supervisoryAuthority: string;
  legalReviewed: boolean;
  placeholder: boolean;
  /** Processors named in the privacy notice; set when chosen (EXPO_PUBLIC_*, public facts). */
  webHost: string;
  emailProvider: string;
};

export const OPERATOR_FIELDS = {
  name: 'EXPO_PUBLIC_STUORA_OPERATOR_NAME',
  address: 'EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS',
  email: 'EXPO_PUBLIC_STUORA_OPERATOR_EMAIL',
  representative: 'EXPO_PUBLIC_STUORA_OPERATOR_REPRESENTATIVE',
  privacyContact: 'EXPO_PUBLIC_STUORA_PRIVACY_CONTACT',
  supervisoryAuthority: 'EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY',
} as const;
const OPTIONAL_FIELDS = {
  register: 'EXPO_PUBLIC_STUORA_OPERATOR_REGISTER',
  vatId: 'EXPO_PUBLIC_STUORA_OPERATOR_VAT_ID',
} as const;
export const LEGAL_REVIEW_FLAG = 'EXPO_PUBLIC_STUORA_LEGAL_REVIEWED';
const PLACEHOLDER = /\[\[|TODO|TBD|example\.(com|org|net|test)|placeholder/i;

const clean = (value: string | undefined) => (value ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);

export function readOperatorConfig(env: OperatorEnvironment): OperatorConfig {
  const required = Object.fromEntries(Object.entries(OPERATOR_FIELDS).map(([k, name]) => [k, clean(env[name])])) as Record<keyof typeof OPERATOR_FIELDS, string>;
  const optional = Object.fromEntries(Object.entries(OPTIONAL_FIELDS).map(([k, name]) => [k, clean(env[name])])) as Record<keyof typeof OPTIONAL_FIELDS, string>;
  const webHost = clean(env.EXPO_PUBLIC_STUORA_WEB_HOST);
  const emailProvider = clean(env.EXPO_PUBLIC_STUORA_EMAIL_PROVIDER);
  const placeholder = [...Object.values(required), webHost, emailProvider].some(v => !v || PLACEHOLDER.test(v)) ||
    Object.values(optional).some(v => PLACEHOLDER.test(v)) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(required.email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(required.privacyContact);
  const show = (v: string, label: string) => (v && !PLACEHOLDER.test(v) ? v : `[[${label} — to be completed by the operator]]`);
  return {
    name: show(required.name, 'Operator legal name'),
    address: show(required.address, 'Postal address for service'),
    email: show(required.email, 'Contact email'),
    representative: show(required.representative, 'Authorised representative'),
    privacyContact: show(required.privacyContact, 'Privacy contact email'),
    supervisoryAuthority: show(required.supervisoryAuthority, 'Competent data-protection supervisory authority'),
    register: optional.register,
    vatId: optional.vatId,
    legalReviewed: env[LEGAL_REVIEW_FLAG] === 'confirmed',
    placeholder,
    webHost: show(webHost, 'web hosting provider'),
    emailProvider: show(emailProvider, 'email delivery provider'),
  };
}

/** Throws for production builds that still contain placeholder legal data. */
export function assertLegalReady(mode: string | undefined, env: OperatorEnvironment): void {
  if (mode !== 'production') return;
  const config = readOperatorConfig(env);
  const missing = [
    ...Object.entries(OPERATOR_FIELDS).filter(([key]) => /^\[\[/.test(config[key as keyof typeof OPERATOR_FIELDS])).map(([, name]) => name),
    ...Object.entries(OPTIONAL_FIELDS).filter(([key]) => PLACEHOLDER.test(config[key as keyof typeof OPTIONAL_FIELDS])).map(([, name]) => name),
    ...(config.legalReviewed ? [] : [LEGAL_REVIEW_FLAG + '=confirmed']),
    ...(/^\[\[/.test(config.webHost) ? ['EXPO_PUBLIC_STUORA_WEB_HOST'] : []),
    ...(/^\[\[/.test(config.emailProvider) ? ['EXPO_PUBLIC_STUORA_EMAIL_PROVIDER'] : []),
  ];
  if (config.placeholder || missing.length) {
    throw new Error(`GISMATE configuration: production requires completed legal pages. Missing or placeholder: ${missing.join(', ') || 'contact email format'}.`);
  }
}

// Shown until every operator detail is real AND the operator has confirmed the legal review.
const DRAFT = {
  en: { details: 'Draft for review: operator details are not complete yet. This build must not be used publicly.', review: 'Draft: this text has not been legally reviewed yet.' },
  de: { details: 'Entwurf zur Prüfung: Die Betreiberangaben sind noch nicht vollständig. Diese Version darf nicht öffentlich genutzt werden.', review: 'Entwurf: Dieser Text ist noch nicht rechtlich geprüft.' },
};

/** Empty only when operator details are complete and legal review is confirmed. */
export function legalDraftNotice(config: Pick<OperatorConfig, 'placeholder' | 'legalReviewed'>, language: 'en' | 'de'): string {
  return [config.placeholder && DRAFT[language].details, !config.legalReviewed && DRAFT[language].review].filter(Boolean).join(' ');
}
