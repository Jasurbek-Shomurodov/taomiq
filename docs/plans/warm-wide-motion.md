# Plan · Warm, wide, animated back office (Zar Kebab feel)

Requested 14 December 2026 by Jasurbek: "design the whole app similar to admin.zarkebab.uz: wide width, warmer
colours, animations, hover motions, shakes, rolling numbers that align correctly, a better dark mode. Start the
whole big UI/UX refactor." Both reference screenshots are admin.zarkebab.uz (his own product; borrowing its look is
fine). The back office is the main target; the customer site takes the warm palette and the motion primitives
where they fit.

**No feature, data, route or permission changes. No migrations.** Every slice is a look-and-feel change that
leaves `main` working.

## What we take from Zar Kebab, and what we don't

Reference: `~/Desktop/zar-kebab-pos/DESIGN.md`, `src/styles/workspace.css`, `src/index.css` (roll-* rules).

| Take | Don't take |
|---|---|
| Warm neutrals (cream canvas, warm charcoal dark, warm greys) | Its orange brand colour as our identity: TaomIQ stays forest + ivory + gold |
| Full-width content on wide windows (his window is ~2494 px) | Its Onest / Cormorant fonts: admin stays Inter, wordmark Manrope |
| Big sidebar rows with icons under small group headings, the current row on a warm tint | Its logo |
| Underlined tabs in the top bar, square theme button at the right | |
| KPI tiles with an icon chip and a rolling figure | **Its rolling-digit bug** (screenshot 2: "2 56 0 …" with digits half out of their slot) |
| Card grids with photos, chip filters with icons, grid / list switch | |
| Hover lift, press give, list and page entry, a short shake on errors | Motion that runs under reduced motion |

### Why Zar Kebab's roll misaligns, and how ours avoids it

Its digits are strips of `height: 1lh` inside `inline-flex` with `align-items: flex-start`, with the separators and
"UZS" outside the strips. `1lh` follows the inherited line-height, which differs between the digit spans, the
grouping spaces and the suffix, and the strip moves with `translateY(-N × 100%)` of a box whose height is not the
mask's height. Mid-roll (and when a new value arrives before the last roll ends) the strip stops between two
digits.

Ours (`RollingNumber`, slice 3):

- One fixed box per digit: `height: 1em; line-height: 1em` on the mask **and** each cell, set on the component's
  root, so nothing inherits a different line-height. The strip moves by `translateY(calc(-1em * d))`, an exact
  multiple of the cell, never a percentage.
- `font-variant-numeric: tabular-nums` and `font-feature-settings: "tnum"` so every digit is the same width;
  grouping spaces and the unit are plain inline text on the same baseline (`vertical-align: top` on all parts,
  `display: inline-flex; align-items: baseline` on the root).
- The figure is formatted once (`formatMoney` / the existing formatters), then split into characters: digits roll,
  everything else is static. When the number of digits changes, new digits enter from the left with the same roll.
- A new value mid-roll restarts from the strip's *current* computed position (transition on `transform`, not a
  keyframe), so it never jumps.
- The real value is in an `sr-only` span; the rolling copy is `aria-hidden`. Reduced motion: no transition, the
  value just changes.
- Print: static.

## Palette (slice 1)

Warmed inside the brandbook: the canvas leans to ivory, greys take a little brown, text is graphite, the filled
control is **forest** (the brand's primary), the selection marker is the existing **apricot** warm accent, gold
stays the small highlight. Dark is a **warm charcoal**, not neutral black. All pairs checked with the contrast
script from docs/plans/color-palette-theming.md (text ≥ 4.5:1, large figures and marks ≥ 3:1); the builder fixes
any value that fails and records the measured ratios in `docs/01-brand-foundation.md`.

### Back office (`--adm-*` in `src/app/globals.css`)

| Token | Light (now → new) | Dark (now → new) |
|---|---|---|
| `--adm-page` | `#fafafa` → `#F7F3EC` | `#0a0a0a` → `#13110F` |
| `--adm-surface` | `#fff` → `#FFFFFF` | `#141414` → `#1C1916` |
| `--adm-surface-muted` | `#f4f4f5` → `#F1EBE2` | `#1c1c1f` → `#221E1A` |
| `--adm-hover` | `#f0f0f1` → `#ECE5DA` | `#232326` → `#2A2520` |
| `--adm-border` | `#e5e5e5` → `#E7DFD3` | `#27272a` → `#352E28` |
| `--adm-text` | `#0a0a0a` → `#22201C` | `#fafafa` → `#F4EFE8` |
| `--adm-text-muted` | `#5f5f66` → `#68625A` | `#a1a1aa` → `#ACA296` |
| `--adm-accent` (filled control) | ink → forest `#183C34` | white → ivory `#F6F1E8` |
| `--adm-accent-hover` | → `#23493F` | → `#E9E1D3` |
| `--adm-on-accent` | → ivory `#F6F1E8` | → forest `#183C34` |
| `--adm-accent-ink` (selected text, active tab, links) | → `--warm-ink` light `#A63C0B` | → `--warm-ink` dark `#F5A673` |
| `--adm-accent-tint` (current sidebar row, selected chip surface) | → `#FBE9DC` | → `#3A2416` |
| `--adm-ring` | → `#A63C0B` | → `#F5A673` |
| shadows | warm-tinted: `rgb(60 40 20 / x)` instead of black | as now, a touch deeper |

Status tones, macro colours, `--warm*` and gold keep their values (they were tuned for these contrasts already);
the dark status inks are re-checked against the new charcoal.

### Customer site (`:root` roles)

The neutral roles take the same warm family (`--background #F7F3EC`, `--secondary/--muted #F1EBE2`,
`--border #E7DFD3`, `--foreground #22201C`, `--muted-foreground #68625A`; dark the charcoal set). The order button
stays apricot, the forest bands stay forest, `--primary` (neutral filled control) becomes graphite `#22201C` /
ivory in dark. The menu's dish photos and the ration anatomy are not touched.

### As built (slice 1, 14 December 2026)

- All planned neutrals passed the contrast check except one pair: the shared success ink `#1d7a52` measured 4.48:1
  on the new `--adm-surface-muted` / `--secondary` `#F1EBE2` and 4.24:1 on `--adm-hover` / `--accent` `#ECE5DA`.
  The surfaces kept their planned values; `--success` moved one step darker to `#1B744E` (4.85 and 4.59:1; the
  protein macro mark keeps `#1d7a52`). Every ratio is in `docs/01-brand-foundation.md`, "Product surfaces".
- The site's light `--primary` stays **forest** (`#183C34` under `#FBF8F2`), not graphite: the owner moved filled
  controls from black to forest on 13 December (color-palette-theming.md, "warm paper"), and forest is also the
  back office's filled control now. Dark `--primary` is ivory under a forest label, as planned.
- Site values not in the table: dark `--input #4A4139`, dark `--ring #D9D0C4`, dark `--selected` / `--mark-bg`
  `#F4EFE8` under `#13110F`; the light `--card` stays `#FFFDFA` and `--input` `#D5CDBF`.
- `--adm-brand-ink` (the logo's TAOM and TQ, the sign-in headings) is forest in light and ivory in dark, per the
  brandbook's logo rules (was ink / near-white).
- Scrims are warm (`rgb(38 32 22 / 45%)` light, `rgb(8 6 4 / 62%)` dark); the light shadows `rgb(60 40 20 / x)`.
- The sweep for literal greys found none left in `src/app/admin/**` or `src/components/**` beyond the theme bar
  colours and the admin's dark first-frame background, both now the page colour.

## Architecture

- Tokens: `src/app/globals.css` only (`:root`, `:root[data-theme="dark"]`, `.admin`, dark `.admin`). Components
  already read roles, so this is a variable swap plus a sweep for literal greys (`#0a0a0a`, `#fafafa`, `zinc-*`,
  `neutral-*`) in admin and public components.
- Motion primitives: CSS in `globals.css` (shared keyframes, `--lift`, `.motion-shake`, `.motion-stagger`), React
  pieces in `src/components/motion/`:
  - `RollingNumber.tsx` (client): `value: number | null`, `format?: (n) => string`, `className`. Described above.
  - `useShake(ref)` / `shake(el)`: adds `.motion-shake` (6 px, 3 swings, 320 ms) and removes it on `animationend`;
    no-op under reduced motion. Hooked into: a form whose server action returns an error, `aria-invalid` fields on
    submit, the sign-in error, a refused confirm dialog, the Toast's error tone.
  - Stagger: `.motion-stagger > *` fades up 8 px with `animation-delay: calc(var(--i) * 30ms)` capped at 12 items;
    used for card grids, stat rows and table bodies on first paint only.
  - Page entry: React `<ViewTransition>` around the panel's `<main>` content (Next 16.4 + React 19.3 support it with
    no config; see `node_modules/next/dist/docs/01-app/02-guides/view-transitions.md`): a 180 ms fade + 6 px rise
    on navigation; tab switches inside a section crossfade. Browsers without support just swap.
  - Hover: `.adm-card-link` and the new `.adm-card` lift 2 px with `--adm-shadow-lift` (pointer devices only);
    buttons and chips keep the existing press give; icon buttons rotate/scale their icon a little on hover.
- Reduced motion: the existing global switch in `globals.css` stays the single off switch; every new animation is
  written inside `@media (prefers-reduced-motion: no-preference)` as well.

## Design rules

- Width: `.adm-page` drops the 72 / 90 rem caps. Content fills the main column with 32–48 px gutters, up to
  `160rem` (2560 px) so a 2494 px window uses it all. Forms keep a readable column inside (`.adm-page-form` →
  `max-width: 72rem` on the form body, not the page). Tables and card grids use the width; grids are
  `repeat(auto-fill, minmax(18rem, 1fr))`.
- Sidebar (Zar Kebab style): 17rem wide, rows 44 px tall with 20 px icons and the label at body size, small
  sentence-case group headings (the existing NAV_GROUPS), current row = `--adm-accent-tint` background with the
  icon and label in `--adm-accent-ink`, hover = `--adm-hover`. Language switch and account card stay at the foot.
  Count badges are warm solid circles.
- Top bar: page title at the left, section tabs as text with a 2 px apricot underline that slides (MarkerMotion),
  a square 44 px theme button at the right with the sun/moon swapping by rotation.
- KPI tiles: label, rolling figure in the stat size, icon chip at the top right, a change pill (↘ −53 %) in the
  tone colour.
- Card grids (dishes, programs, equipment): photo on top (16:10, `object-fit: cover`, a warm placeholder with the
  dish's icon when there is no photo), name, a quiet description line, price/kcal at the right, status pills,
  actions at the foot. Grid / list switch remembered per page in `localStorage`.
- Chip filters: rounded pills with an icon (or the category's photo when it has one) and a count; the selected chip
  is forest filled (ivory in dark). Horizontal scroll with edge fades on phones (the existing `ScrollFade`).
- States: loading = skeletons with the warm shimmer, empty = `EmptyState` with an icon, error = Notice + shake.
- Locales: any new label goes into `src/i18n/admin/{uz,ru,en}.ts` (and the public dictionaries for site copy).
- Phones first: check every slice at 393×660 with motion on (iPhone project) and at 2494 px wide.

## Slices

1. **Warm tokens and dark mode.** New light and dark values for the admin and public roles above; warm shadows;
   sweep literal neutral greys in `src/app/admin/**` and `src/components/**` to tokens; update
   `docs/01-brand-foundation.md` (a "Product surfaces" section with the tokens and measured contrasts) and the
   palette tables in `docs/plans/color-palette-theming.md` as superseded where they changed. Adjust the theme
   `themeColor` / first-paint background (`html[data-theme="dark"] { background-color }`, the inline theme script
   and the manifest) to the new page colours. Theme e2e (`e2e/theme.spec.ts`) updated for the new values.
2. **Wide shell and Zar Kebab-style sidebar and top bar.** `.adm-page` widths, sidebar rows and headings, top bar
   tabs and theme button, mobile drawer gets the same rows. `e2e/admin-layout.spec.ts` updated (widths at 1440 and
   2494).
3. **Motion primitives and rolling numbers.** `src/components/motion/*` (RollingNumber, shake, stagger), the
   ViewTransition page entry in the panel layout, hover lift / icon motion in the kit, `StatTile` uses
   RollingNumber for numeric values (new optional `numeric` prop with a formatter so callers opt in), shake wired
   into the shared form error path, Toast and ConfirmDialog. A unit-ish e2e: the figure's digit masks all share
   one top and height (no misalignment), and under reduced motion the final text is shown at once.
4. **Overview dashboard.** Wide KPI row (4 across from 80 rem, 2 on phones) with rolling figures and change pills,
   charts panel and side panel like the reference, staggered entry.
5. **Dishes and tech cards.** Card grid with photos, category chip filters with icons, grid / list switch, search
   field full width with the add button at the right.
6. **Orders, deliveries, customers.** Wide tables, status chip filters with icons and counts, row hover, rolling
   counts in the headers.
7. **Programs, promotions, stock (ingredients, purchases, equipment), finance, reports, settings, team, audit.**
   Apply the kit: card grids where items have photos, chip filters, KPI tiles with rolling figures.
8. **Customer site.** Motion primitives where they fit (rolling prices on the order summary and calculator result,
   shake on order-form errors, card hover lift on program cards), checked on the iPhone project at 393×660.
9. **Menu board and kitchen (last).** Only after the "Upgrade calorie levels and menu board" thread has pushed:
   the day board and 30-day editor take the kit (chips, card lift, rolling day totals).

## Risks and open questions

- Another thread edits the menu board, levels and dictionaries in this checkout right now: stage by path, pull and
  rebase before each ship, leave slice 9 for last.
- Forest as the filled control changes every primary button from black to green. Chosen as the brand-true default;
  if Jasurbek prefers Zar Kebab's orange buttons, it is one token (`--adm-accent`) to swap.
- View transitions behave a little differently in Safari; they degrade to a plain swap, never block navigation.
