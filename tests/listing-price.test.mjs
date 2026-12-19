// Price entry accepts a decimal comma or dot, never guesses grouping, and keeps exact cents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isPartialPrice, MAX_PRICE_CENTS, parsePriceCents, priceInputText } from '../src/listings/price.ts';

test('decimal comma and dot give the same exact cents', () => {
  for (const [input, cents] of [['590', 59000], ['590.5', 59050], ['590,5', 59050], ['590.50', 59050], ['590,50', 59050],
    ['0', 0], ['0,29', 29], ['0.29', 29], ['1,05', 105], [' 12,34 ', 1234], ['9999999.99', MAX_PRICE_CENTS], ['9999999,99', MAX_PRICE_CENTS]]) {
    assert.equal(parsePriceCents(input), cents, input);
  }
  // 0.29 * 100 is 28.999999999999996 in floating point; the digits give exactly 29.
  assert.equal(parsePriceCents('0.29'), 29);
});

test('grouping, mixed separators, extra decimals, signs and out-of-range values are rejected', () => {
  for (const input of ['1.200', '1,200', '1.200,50', '1,200.50', '1.234.567', '590,505', '590.505', '12,', '12.', ',5', '.5',
    '-5', '+5', '5e2', '1 200', '€590', '590€', '10000000', '', ' ', 'abc', '12,3,4', '٥٩٠']) {
    assert.equal(parsePriceCents(input), null, JSON.stringify(input));
  }
});

test('while typing, a trailing separator is allowed but a second one is not', () => {
  for (const ok of ['', '5', '59', '590,', '590.', '590,5', '590.50']) assert.ok(isPartialPrice(ok), ok);
  for (const bad of ['590,50,', '590.5.', '1.200,', 'a', '590,505', '12345678']) assert.ok(!isPartialPrice(bad), bad);
});

test('prefilled edit values use the app language decimal mark and parse back exactly', () => {
  assert.equal(priceInputText(59050, 'de'), '590,50');
  assert.equal(priceInputText(59050, 'en'), '590.50');
  for (const cents of [0, 1, 29, 59050, MAX_PRICE_CENTS]) for (const lang of ['de', 'en']) {
    assert.equal(parsePriceCents(priceInputText(cents, lang)), cents, `${cents} ${lang}`);
  }
});
