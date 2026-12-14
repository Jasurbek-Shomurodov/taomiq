# Plan · Colour palette and theming

Requested 8 December 2026: a broader colour system for the customer site and the back office. Keep the brand
primary, add a warm accent where it helps, give success / warning / danger / info one definition, and add a dark
theme to the public site (the back office already has one) with a toggle that follows the device until someone
picks.

**No feature, copy, route or data changes** beyond the theme toggle's labels. No migrations. Builds on
[premium-minimal-redesign.md](premium-minimal-redesign.md) (roles, ink primary, forest bands, gold highlight) and
replaces its line "the public site has no dark theme".

## Review of today's design (8 Dec, ru, demo build, 390 and 1440)

Pages looked at: home, menu, prices, program, order, calculator, quiz, FAQ, delivery, admin sign-in; `globals.css`
and `admin/admin.css` read in full.

| # | Finding | Where |
|---|---|---|
| 1 | The site is black, white and grey everywhere outside the forest hero and anatomy. Selected state, primary button, progress, bars and chips are all the same ink, so nothing says "this is the action" or "this is food" | every light page |
| 2 | The order call to action (header, phone bar, hero, order summary, calculator result) looks the same as every other black control, including the selected chips right next to it on `/order` and `/menu` | header, `MobileCtaBar`, `/order`, `/calculator` |
| 3 | Macro figures carry no colour: the day totals and the calculator draw protein, fat and carbohydrate as three identical black bars | `MenuDay` totals, calculator result |
| 4 | Dish badges ("До 350 ккал", "Много белка") and the "Пробный" tag are grey pills, easy to miss | `dish-parts.tsx`, `/order` |
| 5 | Status colours are defined twice with different values: `--color-danger #a4442f` (brand layer) and `--negative #c4262c` (roles); the public site has no info tone, no tints, and the admin builds tints ad hoc with `color-mix` | `globals.css`, `admin.css` |
| 6 | No public dark theme. The roles are already variables and the components already use role utilities (199 `text-muted-foreground`, 172 `text-foreground`, 50 `border-border` …), so a dark theme is mostly a variable swap. What is not on roles: the logo's forest ink on light, a handful of literal hexes (`BodyGoalCalculator`, `RationLabel`), shadows, the sheet backdrops, `themeColor` | public site |
| 7 | The admin has light and dark, with status tones re-tuned for dark. Its tokens are a second copy of the same values (`--adm-positive` = `--positive`) | `.admin` in `globals.css` |
| 8 | Program identity colours (sage, gold, terracotta) come from the catalogue as hex and show only as a 2 px bar | program cards |

What is good and stays: the neutral canvas and ink type, the forest hero and anatomy bands, gold as the small brand
highlight, the motion system, contrast of body and muted text (6:1 and up).

## Research notes

- Food and delivery brands use a warm colour (orange, red) for the action because it reads as appetite and
  energy, and green for health and freshness. A green primary with an orange accent is the common "healthy food"
  pairing. Used sparingly it fits the brandbook's calm voice; used as a page colour it would not.
- Dark themes: the same WCAG ratios apply (4.5:1 text, 3:1 large text and non-text marks). Use a near-black, not
  `#000`. Raise surfaces by getting lighter, not by shadows. Lighten and slightly desaturate accents and status
  colours, because the light-theme values vibrate or fail on dark. Set `color-scheme` so native controls and
  scrollbars follow.
- Flash-free theme in the App Router: an inline script in `<head>` that sets an attribute on `<html>` before first
  paint. This repo already does exactly that for the admin (`admin/shell/theme.tsx`, and
  `node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md`). The public site reuses the
  pattern; it must not read `cookies()` in the layout (that would make every prerendered page request-bound).

## Decisions

1. **Brand stays.** Forest `#183C34`, ivory, gold `#C7A86B`, sage and graphite keep their brandbook values and
   roles: forest for the editorial bands and the logo, gold for the small highlight. Ink stays the neutral primary
   (selected chips, secondary actions, text).
2. **Warm accent: apricot orange `#F08A4B`**, the one colour for *ordering*. It fills the order call to action
   (`.btn-accent`) in both themes and on the forest bands, always with a dark label. It also tints dish badges and
   colours the carbohydrate bar. It is never a page or section background and never long text.
3. **Semantic colours have one home.** `success`, `warning`, `danger`, `info`, each with an ink (text and icons),
   a tint (pale surface) and a line (border). The admin's `--adm-positive|negative|caution|info` and the public
   `--positive|negative|caution` and `--color-danger` all point at them.
4. **Macro colours** (data): protein green, fat amber, carbohydrate apricot, kcal ink. Always with the label next
   to the bar, so colour is never the only signal.
5. **Public dark theme** uses the same neutral near-black family as the admin's (page `#0a0a0a`, raised greys), so
   both products feel like one. The forest bands stay forest in dark: they are the brand, and they already carry
   their own light text.
6. **Theme choice**: follows the device (`prefers-color-scheme`) until the person presses the toggle; the choice is
   kept in `localStorage` (`taomiq-theme`), not a cookie, so nothing new is stored server-side and the privacy text
   does not change. The admin keeps its own cookie and toggle.

## Palette

Contrast is WCAG 2.x, computed with the script in slice 1. "on" = on page / card / panel.

### Neutrals (roles)

| Role | Light | Dark | Notes |
|---|---|---|---|
| `--background` | `#fafafa` | `#0a0a0a` | page |
| `--card`, `--popover` | `#ffffff` | `#141414` | raised surface |
| `--secondary`, `--muted` | `#f4f4f5` | `#1c1c1f` | panel |
| `--accent` (hover surface) | `#f0f0f1` | `#232326` | |
| `--foreground` | `#0a0a0a` | `#fafafa` | 19:1 / 17.7:1 / 16.3:1 in dark |
| `--muted-foreground` | `#5f5f66` | `#a1a1aa` | light 6.1 / 6.3 / 5.8; dark 7.7 / 7.2 / 6.6 |
| `--primary` / `--primary-foreground` | `#0a0a0a` / `#fff` | `#fafafa` / `#0a0a0a` | filled neutral control |
| `--primary-hover` | `#2a2a2d` | `#e4e4e7` | |
| `--border` | `#e5e5e5` | `#27272a` | hairline, decorative |
| `--input` | `#d9d9dc` | `#3f3f46` | field border |
| `--ring` | `#0a0a0a` | `#d4d4d8` | focus |
| `--mark-bg` / `--mark-fg` | `#0a0a0a` / `#fff` | `#fafafa` / `#0a0a0a` | |
| `--brand-ink` (logo TAOM, TQ on a page surface) | `#183c34` | `#f6f1e8` | 11.6:1 light, 17.6:1 dark |
| `--shadow-card` / `--shadow-float` | as today | `0 1px 2px rgb(0 0 0 / 30%), 0 20px 40px -20px rgb(0 0 0 / 70%)` / `0 2px 4px rgb(0 0 0 / 30%), 0 28px 48px -20px rgb(0 0 0 / 80%)` | the admin's dark values |

### Brand (unchanged, both themes)

`--color-forest #183c34`, `-deep #122e28`, `-soft #23493f`, `--color-ivory #f6f1e8`, `--color-gold #c7a86b`,
`--color-gold-ink` (gold as text on a page surface): light `#806226` (5.5 / 5.7 / 5.2), dark `#d2b578`
(10.0 / 9.3 / 8.6). Ivory on forest 10.8:1.

### Warm accent

| Token | Light | Dark | Contrast |
|---|---|---|---|
| `--warm` (fill) | `#F08A4B` | `#F08A4B` | label `--on-warm` on it 7.65:1; fill on forest 4.9:1, on dark page 8.0:1 |
| `--warm-hover` | `#F39A62` | `#F39A62` | label 8.7:1 |
| `--on-warm` | `#1a0d05` | `#1a0d05` | |
| `--warm-ink` (text, icons, thin marks on a surface) | `#A63C0B` | `#F5A673` | light 6.2 / 6.4 / 5.8, on tint 5.8; dark 10.0 / 9.3 / 8.6, on tint 8.5 |
| `--warm-tint` | `#FFF1E8` | `#2B180D` | |

`#F08A4B` on white is only 2.3:1, so in light it is a *fill under a dark label* only; anything thin or textual in
the warm colour on a light surface uses `--warm-ink`.

### Semantic

| Tone | Ink light | Tint light | Ink dark | Tint dark | Ink contrast (page / card / panel / own tint) |
|---|---|---|---|---|---|
| success | `#1d7a52` | `#E7F4EC` | `#4cc38a` | `#0F2A1D` | light 5.1 / 5.3 / 4.8 / 4.7; dark 8.9 / 8.3 / 7.7 / 6.9 |
| warning | `#8A5100` | `#FCF1DC` | `#E2B866` | `#2C2110` | light 6.2 / 6.5 / 5.9 / 5.8; dark 10.6 / 9.9 / 9.1 / 8.5 |
| danger | `#B4232A` | `#FCECEC` | `#F2A097` | `#301614` | light 6.3 / 6.5 / 5.9 / 5.7; dark 9.7 / 9.0 / 8.3 / 8.2 |
| info | `#2A5B88` | `#E8F1FA` | `#8fbbea` | `#11202F` | light 6.8 / 7.1 / 6.5 / 6.2; dark 9.9 / 9.2 / 8.5 / 8.2 |

Token names: `--success`, `--success-tint`, `--success-line` (= ink at 30 % over transparent), and the same for
`warning`, `danger`, `info`. Tailwind names through `@theme inline`: `text-success`, `bg-success-tint`,
`border-success-line`, … and `text-warm-ink`, `bg-warm`, `bg-warm-tint`, `text-on-warm`.

Old names stay as aliases so no call site breaks: `--positive` → `--success`, `--negative` → `--danger`,
`--caution` → `--warning`, `--color-danger` → `--danger` (this moves the public error red from `#a4442f` to
`#B4232A`, one red instead of two).

### Data (macros)

| Token | Light | Dark | On page / card (non-text needs 3:1) |
|---|---|---|---|
| `--macro-protein` | `#1d7a52` | `#4cc38a` | 5.1 / 5.3; 8.9 / 8.3 |
| `--macro-fat` | `#B7791F` | `#E0B252` | 3.5 / 3.6; 10.1 / 9.4 |
| `--macro-carbs` | `#C4501A` | `#F08A4B` | 4.5 / 4.7; 8.0 / 7.4 |
| `--macro-kcal` | `var(--foreground)` | `var(--foreground)` | |

Program colours keep coming from the catalogue (sage `#A8B8A3`, gold `#C7A86B`, terracotta `#B5714F`). They are
decoration next to the program's name (bar, dot), never text, so they need no dark variant: all three are 5:1 and
up on the dark surfaces.

## Architecture

- **Tokens**: all in `src/app/globals.css`. Light values in `:root`; dark values in
  `:root[data-theme="dark"]` (inside `@media screen`, as the admin does, so paper prints light). `color-scheme:
  light` / `dark` set with them. The admin block maps its tone tokens to the shared ones:
  `--adm-positive: var(--success)` etc., in both themes, so there is one definition. `data-theme` is the same
  attribute the admin uses; the two never share a document (separate root layouts).
- **Theme runtime (public)**: `src/components/theme.tsx`, modelled on `src/app/admin/shell/theme.tsx`
  (inline script through the same `InlineScript` approach, `useSyncExternalStore`, a custom event). Storage:
  `localStorage["taomiq-theme"]` = `light | dark`; absent → system, live (`matchMedia` change listener). The script
  sets `data-theme` on `<html>` and the `theme-color` meta (`#fafafa` / `#0a0a0a`) before first paint; wrapped in
  try/catch (private mode). `<html>` in `[locale]/layout.tsx` gets `suppressHydrationWarning`. No `cookies()`,
  nothing request-bound. If the admin's `InlineScript` lives under `admin/shell`, move it to `src/components/` and
  import it from both.
- **Toggle**: `src/components/ThemeToggle.tsx` (client), an icon button (lucide `Moon` / `Sun`, both in the
  markup, CSS shows the right one from first paint, like the admin's). 44 px target, `aria-pressed`, one accessible
  name. Placement: header, between the language switch and the order button from `lg`; on phones and tablets inside
  the `MobileNav` sheet as a full row with its text label ("Тёмная тема"), so the 390 px header row does not get a
  fourth control.
- **Copy** (`src/i18n/uz.ts`, `uzc.ts`, `ru.ts`, and the `Dictionary` type): `theme.dark` — «Тёмная тема» /
  «Tungi rejim» / «Тунги режим»; `theme.toDark` — «Включить тёмную тему» / «Tungi rejimni yoqish» / «Тунги режимни
  ёқиш»; `theme.toLight` — «Включить светлую тему» / «Kunduzgi rejimni yoqish» / «Кундузги режимни ёқиш».
- **Logo**: `Logo.tsx` `onDark={false}` draws TAOM / TQ with `--brand-ink` (new `fill-brand-ink` /
  `text-brand-ink` utility) instead of `fill-forest`, so it turns ivory on the dark page. `onDark` (forest bands)
  is unchanged.
- **Contrast check**: `scripts/check-contrast.mjs` holds the pairs from the tables above (it parses the token
  values out of `globals.css`, light and dark) and exits non-zero under 4.5:1 for text pairs or 3:1 for non-text
  pairs. Run by hand and by the builder of each slice; not part of the gate.

## Design rules

- A page shows at most one warm *fill* per screen region: the order call to action. Everything else warm is ink
  or tint.
- Colour is never the only signal: status has an icon or words, macros have labels, the selected chip keeps its
  filled shape.
- Dark theme: no pure black or pure white surfaces beyond the roles above; elevation is the lighter surface plus
  the hairline; shadows only under floating cards and sheets. Photos are not dimmed.
- The forest bands (`.hero-ground`, `.anatomy`, `.bg-forest*`) look the same in both themes. Inside them: ivory
  text, gold details, the order button in `--warm`, other buttons as today.
- Focus ring: `--ring` per theme on page surfaces, gold inside forest bands (unchanged rule).
- States to check on every touched screen: default, hover, focus-visible, pressed, selected, disabled, invalid,
  loading skeleton, empty.
- Locales: uz, uzc, ru for every new string. Phones first: 390 and 1440, both themes.
- Transitions: switching theme is instant (no colour transition on `*`), so nothing lags or flashes.

## Slices

Each slice leaves `main` working and shippable.

### Slice 1: One token source and the contrast check

1. `globals.css`: add the warm, semantic, macro and `--brand-ink` tokens (light values) to `:root`; expose them
   with `@theme inline`; repoint `--positive`, `--negative`, `--caution`, `--color-danger` and the admin's
   `--adm-positive|negative|caution|info` (light and dark) to them. Add the dark values of the *new shared* tokens
   under `:root[data-theme="dark"]` now (the admin already sets that attribute), but **not** the public neutral
   roles yet.
2. `scripts/check-contrast.mjs` with every pair in the tables; README gets one line.
3. No component changes. Visible change: public error red becomes `#B4232A`; admin tones shift by a few points to
   the table values.

Done when the build passes, the script passes, and the admin's tone pills and notices read the same in light and
dark (screenshot one page with pills in each theme if a signed-in admin is available locally; otherwise check the
computed variables).

### Slice 2: Public dark theme and the toggle

1. Dark role values, shadows, `color-scheme`, `--color-gold-ink` dark value, `::selection`, range input track and
   thumb, sheet backdrops (`rgb(0 0 0 / 0.6)` in dark), skeletons.
2. `theme.tsx`, the head script, `ThemeToggle`, header and `MobileNav` placement, the three locales.
3. Sweep the public site for anything not on a role: `Logo.tsx` (brand ink), literal hexes in
   `BodyGoalCalculator.tsx`, `BodyFigure.tsx`, `RationLabel.tsx` (the label is an ivory product card: it stays
   ivory in dark, check its text pairs), `bg-white`, `text-graphite`, `text-forest` on page surfaces, `bg-card/95`
   header blur, `GoogleIcon` (brand colours, leave), order success check, Turnstile widget theme (`auto`).
4. `e2e/theme.spec.ts` (phone and desktop projects, demo build): with `colorScheme: "dark"` and no stored choice
   `<html data-theme="dark">` is set before load and `body` background computes to `rgb(10, 10, 10)`; pressing the
   toggle switches to light, survives a reload and a navigation; the toggle has its accessible name in ru and uz;
   no console errors. `e2e/layout.spec.ts` keeps passing.

Done when every public page at 390 and 1440 in dark has no white box, no unreadable text and no invisible border
(review screenshots of home, menu, dish sheet, prices, program, order with an invalid field, calculator, quiz,
FAQ, delivery, privacy, 404, mobile nav sheet), light looks exactly as before, and there is no flash of the wrong
theme on a hard reload.

### Slice 3: Warm accent and colour in use (public site)

1. `.btn-accent`: `--warm` fill, `--on-warm` label, `--warm-hover`; same metrics, press and arrow as `.btn`. Use it
   for the *order* call to action only: header button, `MobileCtaBar`, home hero primary and the closing band,
   program page "order", the order form's submit, the calculator's and the quiz result's "order this ration".
   Every other primary stays ink.
2. Dish badges and the "Пробный" tag: `bg-warm-tint text-warm-ink`.
3. Macro colours: day totals (`MenuDay`), dish sheet macro block, calculator result bars and the ration label
   line use `--macro-*` for the bars and a 6 px dot before each label; figures stay ink.
4. Notices and states through the semantic tokens: order form errors (danger ink, tint behind the summary error),
   the order success check (success), the delivery-cutoff and demo-menu notes (info tint), allergen-marked dishes
   (warning tint and ink, with the existing icon or word).
5. Program colour: keep the 2 px bar; add the same colour as a dot before the program name in chips and the order
   summary.

Done when, at 390 and 1440 in both themes, the order button is the only warm fill in view on each screen, the
three macro bars are told apart by colour and label, and the contrast script passes.

### Slice 4: Back office

1. The admin reads the shared tokens (done in slice 1); add `--adm-warm`, `--adm-warm-ink`, `--adm-warm-tint`
   and a `.adm-tone-warm` pill beside the existing tones.
2. Use: order status pills keep their tones; "new" / "needs action today" counts and the current bar in
   `BarChart` take the warm tone (gold stays the new-orders badge in the sidebar); macro columns in the menu,
   tech-card and nutrition tables get the `--macro-*` dots; program names get their catalogue colour dot.
3. Re-check the admin in dark at 390 and 1440 (dashboard, orders, an order drawer, menu, reports) and print
   (light tokens only).

Done when the contrast script passes for the admin pairs and the pages above read correctly in both themes.

## Risks and open questions

- **Orange on the order button is a visible brand change.** It is one class (`.btn-accent`); pointing it back at
  the ink primary is a one-line revert if the owner prefers the all-ink look.
- The brandbook does not define an orange. If the designer supplies an official accent, only the five `--warm*`
  values change.
- Slice 4 needs a signed-in admin to look at; without one locally it is checked by variables and the next real
  session.
- Dish and program photos are not adjusted for dark. Real photos on a near-black page usually look better, not
  worse, but check once photos exist.
- The Telegram alert image, Open Graph image and printed sheets keep their own fixed colours (not themed).

## Status (8 December 2026)

All four slices are on `main`: slices 1 and 2 in `6ae333a`, slice 3 in `e323017`, slice 4 in the commit after it.

- Built differently from the text above: the layout sets no `themeColor` (the theme script owns the one
  `theme-color` tag); the forest bands and the ration label keep light roles in dark through `.surface-light`;
  Turnstile follows the theme on screen; the toggle icons are drawn in `components/icons.tsx`; the admin's current
  chart bar uses the warm *ink* (the apricot fill is 2.3:1 on a white panel, under the 3:1 a chart mark needs).
- Order buttons left ink on purpose: the per-kcal buttons in `ProgramPrices`, the order buttons on `/programs`
  and `/goals`, and the closing bands on `/delivery` and the unpublished menu (several sit side by side).
- Not yet seen by eye: the signed-in admin screens (dashboard, orders, team, menu editor, dishes, charts) in both
  themes, and the public account, login and order-success pages in dark. The demo build cannot sign in.
- Open: program colour dots in admin lists that only hold the order's saved program name (needs the catalogue
  colour in those queries).

## Update, 13 December 2026: warm paper light theme

Jasurbek found the light theme too stark (white page, black text, black selected cards). The light roles moved to a
warm paper family; the dark theme, the warm accent, the semantic tones and the back office's own `--adm-*` neutrals
are unchanged. These values replace the "Light" column of the neutrals table above.

| Role | Light now | Was |
|---|---|---|
| `--background` | `#f8f5ef` (cream) | `#fafafa` |
| `--card`, `--popover` | `#fffdfa` (warm white) | `#ffffff` |
| `--secondary`, `--muted` | `#f1ece3` (sand) | `#f4f4f5` |
| `--accent` | `#ebe5da` | `#f0f0f1` |
| `--foreground` | `#2b2a27` (graphite, 13.5:1 on the page) | `#0a0a0a` |
| `--muted-foreground` | `#5f5d55` | `#5f5f66` |
| `--primary` / `--primary-foreground` / `--primary-hover` | forest `#183c34` / `#fbf8f2` / `#23493f` | ink / white / `#2a2a2d` |
| `--border` / `--input` | `#e7e0d4` / `#d5cdbf` | `#e5e5e5` / `#d9d9dc` |
| `--ring`, `--mark-bg` | forest `#183c34` | ink |
| `--color-gold-ink` | `#7a5d22` | `#806226` |
| shadows, scrim | warm brown tint | black |

New role **`--selected` / `--on-selected`** (`bg-selected`, `text-on-selected`, `border-selected`): the chosen option
(selected chips, radio cards, the day disc, range and progress fills). Forest under ivory in light, near-white under
ink in dark (as before), ivory under forest inside the forest bands. Selected states no longer read `--foreground`.
The browser bar colour (`theme-config.ts`, `manifest.ts`) follows the page. `scripts/check-contrast.mjs` passes.

## Update, 14 December 2026: warm neutrals in both products, warm charcoal dark

Superseded by [warm-wide-motion.md](warm-wide-motion.md), slice 1. The neutral roles of the site (the "Neutrals"
table and the 13 December table above) and the back office's `--adm-*` neutrals now share one warm family, and the
dark theme is a warm charcoal instead of neutral black: page `#f7f3ec` / `#13110f`, panel `#f1ebe2` / `#221e1a`,
hover `#ece5da` / `#2a2520`, hairline `#e7dfd3` / `#352e28`, text `#22201c` / `#f4efe8`, secondary text `#68625a` /
`#aca296`, site card `#fffdfa` / `#1c1916`, dark filled control ivory under a forest label. The back office's filled
control is forest (ivory in dark) and its selected marker the warm ink. The success ink moved from `#1d7a52` to
`#1b744e` (the protein mark keeps `#1d7a52`). The other semantic, warm, macro and gold values in the tables above
stand. The full token table with measured ratios is in `docs/01-brand-foundation.md`, "Product surfaces".
