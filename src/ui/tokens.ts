/**
 * GISMATE brand tokens: the single reference for colours, type and shape.
 * See docs/brand/GISMATE_BRAND.md for usage rules. Contrast ratios are
 * WCAG 2.x values against the stated background (checked 9 Dec 2026).
 *
 * Distinctness: GISMATE never uses lime green, teal or square-cornered
 * layouts, which belong to university branding in this market. The mark is a
 * violet-to-cyan "G" frame with an inset bar; it is not a crest or monogram.
 */
export const colors = {
  /** App background on dark surfaces, splash, icons. White text 17.7:1. */
  ink: '#17152F',
  /** Primary text on light surfaces. 17.8:1 on white. */
  text: '#11162F',
  /** Secondary text. 7.9:1 on white. */
  textMuted: '#4A5166',
  /** Tertiary text and placeholders only. 4.8:1 on white. */
  textSubtle: '#6B7287',
  /** Primary action colour. 6.8:1 on white. */
  violet: '#5B34E6',
  /** Action text on violetTint. 7.6:1. */
  violetDeep: '#4325C9',
  violetTint: '#EEE9FF',
  /** Gradient and accents only: 2.3:1 on white, so never body text on light surfaces. 7.9:1 on ink. */
  cyan: '#19BAEF',
  surface: '#FFFFFF',
  line: '#E9EAF1',
  success: '#0E6B45',
  danger: '#A3123A',
  dangerTint: '#FCE8EE',
} as const;

/** Mark gradients (assets/stuora-mark.svg). */
export const gradients = {
  frame: ['#7348FF', '#19BAEF'],
  bar: ['#A744F8', '#6645FA'],
} as const;

/** System UI typefaces in the app for speed and accessibility; weights carry the brand. */
export const type = {
  display: { fontSize: 26, fontWeight: '900' },
  title: { fontSize: 18, fontWeight: '900' },
  body: { fontSize: 15, fontWeight: '400' },
  label: { fontSize: 12, fontWeight: '800' },
} as const;

/** Rounded, friendly geometry. Minimum touch target 44 px. */
export const shape = { radiusCard: 18, radiusControl: 10, radiusPill: 999, touchTarget: 44 } as const;
