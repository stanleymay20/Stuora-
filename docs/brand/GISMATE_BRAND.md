# GISMATE visual identity

GISMATE is an independent, international platform open to everyone. Its identity must never suggest that a university owns, endorses or partners with it. Tokens live in `src/ui/tokens.ts`; the mark in `assets/stuora-mark.svg` (the file name is historical).

## Distinctness check (9 Dec 2026)

Observed on gisma.com (Gisma University of Applied Sciences): lime `#CBDB29`, deep navy `#041E3C`, teal `#2A7B7E`, Albert Sans, square corners, "Gisma" wordmark.

| Element | GISMATE | Overlap |
|---|---|---|
| Primary colour | Violet `#5B34E6`, violet→cyan gradient | None |
| Accent | Cyan `#19BAEF` (accent only), lavender tints | None |
| Dark base | Ink `#17152F` (indigo-violet) | Both dark; different hue. Keep ink, never pure navy blue |
| Type | System UI typefaces, heavy weights; wordmark in caps | No Albert Sans |
| Shape | Rounded cards (18 px), pills, 44 px targets | GISMA uses square corners |
| Mark | Gradient "G" frame with inset bar | No crest, monogram or GISMA logo elements |

## Rules

- Never use lime green, teal, university crests, gowns, mortarboards as the logo, or any university logo or colour set.
- Never write "official", "GISMA's app" or similar. University names appear only as factual references (which email domain verifies student status).
- Always show the independence notice in the footer of legal pages and store listings: "GISMATE is an independent platform open to everyone. It is not operated, endorsed or sponsored by any university, including Gisma University of Applied Sciences."
- Wordmark: `GISMATE` in capitals, one word, never split as "GISMA·TE" or styled to emphasise "GISMA".
- Cyan is never used for text on light backgrounds (2.3:1). Use violet for links and actions.
- Clear space around the mark: one quarter of its width. Minimum size 24 px on screen.

## Colour and contrast (WCAG 2.x)

| Token | Hex | Use | Contrast |
|---|---|---|---|
| ink | #17152F | Dark surfaces, icons, splash | White text 17.7:1 |
| text | #11162F | Primary text | 17.8:1 on white |
| textMuted | #4A5166 | Secondary text | 7.9:1 |
| textSubtle | #6B7287 | Placeholders, tertiary | 4.8:1 |
| violet | #5B34E6 | Actions, links | 6.8:1 |
| violetDeep on violetTint | #4325C9 / #EEE9FF | Secondary buttons | 7.6:1 |
| cyan | #19BAEF | Gradient, accent on ink | 7.9:1 on ink, 2.3:1 on white (decorative only) |
| success / danger | #0E6B45 / #A3123A | Status text | 6.6:1 / 7.8:1 |

## Assets

Generated deterministically by `scripts/generate-stuora-native-icons.cjs` (native icons, favicon) and `scripts/web-postexport.mjs` (web app icons 192/512, maskable 512, Apple touch 180). No external design tools or paid assets.

## Typeface decision

The app keeps the platform system typefaces (San Francisco, Roboto, Segoe UI): no download cost, best legibility and full language coverage. Brand character comes from heavy weights, capitals in the wordmark and the gradient mark. If a marketing typeface is wanted later, use an SIL Open Font License family (free for commercial use) that is not Albert Sans.

## Still for the owner

Trademark filing covers the word mark first; the figurative mark can be filed later once usage settles (see docs/GISMATE_GA_ROLLOUT.md).
