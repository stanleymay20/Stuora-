// Euro amounts typed by students, in either language. German writes "590,50", English
// "590.50"; both are accepted. Thousands separators are NOT accepted, because "1.200" is
// 1,200 in German and 1.2 in English: a value with grouping, both separators, or more than
// two decimals is rejected instead of guessed. Cents are computed from the digits (no
// floating-point arithmetic), so "0,29" is exactly 29 cents.
export const MAX_PRICE_CENTS = 999_999_999; // 9,999,999.99 EUR, the existing limit

/** Complete amount -> exact cents, or null if not a valid amount. */
export function parsePriceCents(input: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents <= MAX_PRICE_CENTS ? cents : null;
}

/** Whether text can still become a valid amount while typing ("12," or "12."). */
export const isPartialPrice = (input: string) => /^\d{0,7}(?:[.,]\d{0,2})?$/.test(input);

/** Cents -> text for an input field, in the app language's decimal mark. */
export function priceInputText(cents: number, language: 'de' | 'en'): string {
  const text = (cents / 100).toFixed(2);
  return language === 'de' ? text.replace('.', ',') : text;
}
