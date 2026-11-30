# Premium minimal redesign

Requested 30 November 2026: redesign all four of the owner's apps in one premium minimal language with smooth,
interactive motion. finance-app and game-club-finance are done. The shared language is
`/Users/Jasurbek_Shomurodov/Desktop/finance-app/docs/design-language.md` — read it before every slice; this plan
only says how it lands in TAOMIQ.

**No feature or behaviour changes.** Same routes, same copy, same data, same server actions. Only tokens, markup
classes, and motion. Keep uz / ru / uzc locales and mobile-first layout working. No migrations.

## Goal and user flow

A visitor sees a near-white canvas, black ink, black primary buttons whose arrow nudges on hover, white cards that
float on soft wide shadows and lift under the pointer, big bold tight sans headings, small uppercase micro-labels,
and short, smooth motion (150 / 250 / 400 ms). The admin reads as the same family: neutral canvas, white panels,
black filled controls, a neutral near-black dark theme.

## Brand decisions (how the brandbook survives)

`docs/01-brand-foundation.md` fixes forest `#183C34`, ivory `#F6F1E8`, gold `#C7A86B`, sage, graphite, and the
Noto Serif Display heading face. Under the new language they become **accents**, not the base:

- Keep the `--color-forest*`, `--color-gold*`, `--color-sage`, `--color-ivory*` tokens defined at their brandbook
  values (other code and the print/OG images may use them). Do not rename or delete them.
- **Base roles** are the design-language roles. The public site uses them through semantic utilities
  (`bg-background`, `bg-card`, `bg-secondary`, `text-foreground`, `text-muted-foreground`, `border-border`,
  `bg-primary text-primary-foreground`, `ring-ring` …) — the shadcn names already declared in `globals.css`; repoint
  them to the design-language light values.
- **Forest stays** for the two editorial dark bands the owner signed off on 28 Nov: the home hero ground and the
  ration anatomy story (`RationAnatomy`, `.hero-ground`, `.anatomy`). Inside them the primary button is inverted
  (white fill, ink label) and gold stays for dots, the progress line and the glow. Their layout and scroll
  behaviour do not change; only typography and the button follow the new language.
- **Gold** is the accent for small highlights only: the logo's IQ / monogram, decorative dots, the admin new-orders
  count, a key number at most. Never body text, never a button fill on light surfaces. Text gold on light keeps
  `gold-ink`.
- **Neutrals move to the design language**: canvas `#fafafa` (was ivory), panel `#f4f4f5` (was ivory-deep), ink
  `#0a0a0a` (was graphite/forest text), muted text `#5f5f66`, hairline `#e5e5e5` (was line). Do this by sweeping
  the utilities in components, not by changing the brand tokens' values.
- **Type**: display headings use the sans (Manrope, already loaded) at 700, tracking −0.025em (−0.035em on the
  largest), per the type scale. Noto Serif Display stays only in the logo wordmark (`Logo.tsx`) and may stay as an
  accent in the hero/anatomy bands' largest title if it reads better there — builder's call, say which in the
  report. Keep the Onest fallback for Uzbek Cyrillic as it is.
- Program tags / per-program colours, if any, keep their colours (they carry meaning).

## Architecture

All tokens in `src/app/globals.css` (public + shared) and `--adm-*` in the same file (admin). `src/app/admin/admin.css`
reads `--adm-*` only.

### Token layer (`globals.css`)

Add under the design-language names, once, in `:root` (plain custom properties) and expose to Tailwind with
`@theme inline` where a utility is wanted:

- colour roles: `--background --card --popover --muted --secondary --accent --foreground --muted-foreground
  --primary --primary-foreground --border --input --ring --mark-bg --mark-fg --positive --negative --caution`
  (light values from the design language). Repoint the existing shadcn `--color-background … --color-ring` to them.
  The public site has no dark theme: do not add one.
- type: `--type-display-xl --type-page --type-display --type-stat --type-body --type-small --type-caption
  --type-micro --type-label --weight-display --tracking-display --tracking-label`.
- space `--space-1 … --space-8`, `--space-page`; radius `--radius-card` 12px, `--radius-control` 10px,
  `--radius-chip` 999px (plain custom properties — **do not** define a Tailwind `--radius-*` scale, it would redefine
  `rounded-*`); shadows `--shadow-card`, `--shadow-float`; `--lift` −2px; `--press` .97, `--press-wide` .985.
- motion: `--motion-fast` 150ms, `--motion-base` 250ms, `--motion-slow` 400ms, `--motion-exit` 140ms,
  `--motion-lead` 120ms, `--ease-out`, `--ease-in`, `--ease-spring`. Keep the existing `--duration-*`,
  `--ease-out-calm`, `--ease-exit` names as **aliases** pointing at the new values (`--duration-fast` → 150ms,
  `--duration-base` → 250ms, `--duration-slow` 400ms; `--duration-instant` stays 100ms for the press-down,
  `--duration-slower` 700ms stays for count-up/bars). Do not rename every rule.

### Shared component layer

- `.btn`: radius `--radius-control` (not a pill) — a pill stays allowed for chips. New `.btn-primary` (black fill /
  white label, hover a step lighter, inverted inside `.hero-ground` / `.anatomy` or any forest band) and
  `.btn-secondary` (white card fill, hairline border, ink). Keep `.btn-gold`, `.btn-forest`, `.btn-outline`,
  `.btn-tracked` working (alias `.btn-forest` to the primary look on light surfaces so old call sites follow).
- `.cta-arrow`: the existing `.nudge` pattern — an `ArrowRight` (lucide, already a dependency) that moves 3px ahead
  with `--ease-spring` on hover/focus, mirrored in RTL. Add it to the primary call-to-action buttons (order,
  pick-program, hero CTA, final submit). Leave `.nudge` as an alias.
- Cards: `.card` (bg-card, 1px hairline, `--shadow-card`, `--radius-card`); `.lift` hover → translate `--lift`,
  `--shadow-float`, motion base. Press on cards/rows → `--press-wide`.
- `.label` (micro-label) → 11px, 600, uppercase, `--tracking-label` (0.08em), muted colour by default. Wide-tracked
  data lines ("BALANCE / 1800") keep their wide tracking as a separate class if `.label` is used for them — check
  call sites; don't break the brand's data-line look.
- `.field`: radius control, `--input` border, ring focus (ink), 16px.
- `.tabular` / `tabular-nums` on every price, kcal, macro, count and date figure.
- `NumberedSteps` component (new, `src/components/NumberedSteps.tsx`): "01 02 03" micro-labels each over a 2px
  hairline; passed steps ink; the current step's line grows in (scaleX from 0, `--motion-slow`, `--ease-out`),
  shrinks back on Back. Aria-hidden like today's `StepProgress` (the focused step heading already names the step).
  Replaces the visual of `order/StepProgress.tsx` (keep its props/behaviour and the Back button slot) and is used for
  the quiz progress if the quiz has one.
- Staggered entrance: blocks fade up 12px, 40ms apart, ≤200ms total delay (the existing `rise` keyframes and dish-card
  stagger — retime to the tokens, don't add a second system).
- Reduced motion: the existing single switch at "The one reduced-motion switch" stays; make sure new motion
  (arrow, lift, steps line, press) is covered: nothing travels/scales; arrivals only fade ≤150ms.

### Admin (`--adm-*`)

Variable swap, light: page `#fafafa`, surface `#fff`, surface-muted `#f4f4f5`, hover `#f0f0f1`, border `#e5e5e5`,
text `#0a0a0a`, muted `#5f5f66`, accent (filled controls, active marker) `#0a0a0a` / on-accent `#fff`,
accent-ink `#0a0a0a`, accent-tint `#f0f0f1`, highlight stays gold (new-orders count, on-highlight forest), ring
`#0a0a0a`, positive/negative/caution from the design language, info unchanged. Radii: btn 10, control 10, card 12,
dialog 20. Shadows: `--adm-shadow` = card shadow, lift = float. Brand ink (logo TAOM/TQ) → ink.
Dark (`:root[data-theme="dark"] .admin`): neutral near-black per the design language: page `#0a0a0a`, surface
`#141414`, surface-muted `#1c1c1f`, hover `#232326`, border `#27272a`, text `#fafafa`, muted `#a1a1aa`, accent
`#fafafa` / on-accent `#0a0a0a`, ring `#d4d4d8`, positive `#4cc38a`, negative `#f0a096`, caution `#dfb883`,
highlight gold `#d2b578`. Re-check 4.5:1 for text pairs (status tones on their tints).
Signed-out admin pages (`AuthShell`, `.admin-auth-bg`, forest today) → neutral canvas with a white card; keep the
logo.

## Screens

Hand-tuned (layout polish within the existing structure, not new sections):

- Public: site header/footer/mobile nav/mobile CTA bar (`SiteChrome`, `NavLinks`, `MobileNav`, `MobileCtaBar`,
  `Logo`), home (`[locale]/page.tsx`: hero, program cards as floating white cards with large bold names, prices,
  service sections, FAQ; anatomy band typography only), programs list + `programs/[slug]`, menu (`MenuDay`,
  `DayPicker` indicator in ink, `DishSheet`, dish cards with smooth item transitions — the existing view
  transitions retimed), prices, order flow (`OrderForm` + `NumberedSteps`, summary card), order success, quiz,
  calculator.
- Admin: the shell (sidebar, top bar, drawer), the dashboard `admin/(panel)/page.tsx` (`OrdersOverview`,
  `DaysAheadOverview`, `CatalogueOverview`, `ReportsOverview`) and the kit (`StatTile` with micro-label + stat type +
  tabular nums, `Panel`, `Segmented` sliding marker, `Badge`, `EmptyState`, `Skeleton`). Existing tab sets in the
  admin (Segmented) keep their sliding marker; apply `NumberedSteps` only where a real multi-step flow exists.

Tokens only (they follow the sweep, no hand-tuning): faq, delivery, privacy, goals/[goal], account, login, 404
(`[...rest]`), and every other admin screen.

## Data model

None. No migration.

## Slices

1. **Tokens + shared layer + admin palette.** `globals.css` token layer and aliases, `.btn*`, `.cta-arrow`, `.card`,
   `.lift`, `.label`, `.field`, reduced-motion coverage; `--adm-*` light + dark swap; admin `button.tsx` /
   `alert-dialog.tsx` if they hard-code anything; `NumberedSteps` component + `StepProgress` using it; `AuthShell`
   neutral. Leaves `main` working (public pages still read their old utilities, which keep their values).
2. **Public site sweep + hand-tune.** Replace neutral brand utilities in `src/components/**` and
   `src/app/[locale]/**` with the semantic roles (ivory → background, ivory-deep → secondary, graphite / forest-as-
   text → foreground, muted → muted-foreground, line → border, forest buttons → `.btn-primary` + `.cta-arrow`),
   keeping forest/gold only where the brand decisions above allow; serif → sans display headings; hand-tune the
   public screens listed above. Update e2e specs that assert on changed markup/classes.
3. **Admin hand-tune.** Shell, dashboard, kit components as listed; check light and dark.

Each slice: builder → reviewer (judgment; slice 2 touches the order form, so review it) → shipper.

## Verification

Phone (375×812) and desktop (1280×800) for every hand-tuned screen; admin in light and dark; one pass with
`prefers-reduced-motion: reduce`. Locales `uz` and `ru` on home and order at phone width (longer Russian words
must not overflow the bigger sans headings). Then the gate.

## Risks and open questions

- The working checkout `/Users/Jasurbek_Shomurodov/Desktop/taomiq` has the owner's unrelated, uncommitted
  ingredient-nutrition work (admin ingredients files, `src/i18n/admin/*.ts`, migration 0033). This redesign is built
  in the worktree `/Users/Jasurbek_Shomurodov/Desktop/taomiq-redesign` (branch `redesign-premium-minimal`) and must
  not touch or commit those files.
- The brand shift from ivory/forest to neutral is the owner's request (all four apps in one family); forest/gold
  survive as accents and in the two editorial bands.
- OG images / icons / print sheets are out of scope (they keep the brand palette).
