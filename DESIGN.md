# TAOMIQ design system

The one page to read before building or changing a screen. It follows the DESIGN.md layout of
[awesome-design-md](https://github.com/VoltAgent/awesome-design-md) and records what the code already does. The values
live in `src/app/globals.css` (site, shared tones) and `src/app/admin/admin.css` (back-office kit); the brand rules in
`docs/01-brand-foundation.md`. **When this page and a source disagree, the source wins and this page is the bug.**
Review a screen against it with `/dr`.

## 1. Theme and atmosphere

Calm confidence: warm paper, food and figures, very little decoration. Two products share one warm neutral family and
must not mix kits on one screen.

| Product | Where | Font | Classes |
|---|---|---|---|
| Site (taomiq.uz, uz/ru/en) | `src/app/[locale]`, `src/components` | Manrope | `.btn*`, `.card`, `.label`, `.display-*`, role utilities |
| Back office (admin.taomiq.uz) | `src/app/admin` | Inter | `adm-*` and the components in `src/app/admin/kit` |

Most customers are on a phone: design at 393 × 660 first. The owner works in a window about 2494 px wide.

## 2. Colours and roles

Use the role, never the hex. Every role has a light and a dark value.

| Role | Site utility | Back office | Light | Dark |
|---|---|---|---|---|
| Page | `bg-background` | `--adm-page` | `#f7f3ec` | `#13110f` |
| Card | `bg-card` | `--adm-surface` | `#fffdfa` (admin `#ffffff`) | `#1c1916` |
| Inset | `bg-secondary` | `--adm-surface-muted` | `#f1ebe2` | `#221e1a` |
| Hovered row | `bg-accent` | `--adm-hover` | `#ece5da` | `#2a2520` |
| Hairline | `border-border` | `--adm-border` | `#e7dfd3` | `#352e28` |
| Text | `text-foreground` | `--adm-text` | `#22201c` | `#f4efe8` |
| Secondary text | `text-muted-foreground` | `--adm-text-muted` | `#68625a` | `#aca296` |
| Filled control | `bg-primary` | `--adm-accent` | forest `#183c34` | ivory `#f6f1e8` |
| Warm fill (ordering) | `bg-warm text-on-warm` | `--adm-warm` | `#f08a4b` | `#f08a4b` |
| Warm ink, selected marker | `text-warm-ink` | `--adm-accent-ink` | `#a63c0b` | `#f5a673` |
| Success / warning / danger / info | `text-success` … | `--adm-positive` … | `#1b744e` / `#8a5100` / `#b4232a` / `#2a5b88` | `#4cc38a` / `#e2b866` / `#f2a097` / `#8fbbea` |

- Apricot `--warm` means "order". It is a fill under a dark label, never text, an icon or a thin line on light.
- Gold `#c7a86b` is for forest bands and decoration. Gold words on a light surface use `text-gold-ink`.
- Text needs 4.5:1, marks and large text 3:1: `node scripts/check-contrast.mjs`. **Opacity counts:** do not fade
  secondary text, and never nest one opacity in another.
- Macro colours always stand beside their label. Colour is never the only signal.

## 3. Type

| Token | Site | Back office (screen) | Use |
|---|---|---|---|
| `--type-display-xl` | 40 to 64 px | | landing headline |
| `--type-display-lg` | 30 to 44 px | | section heading |
| `--type-page` | 24 to 30 px | | page title |
| `--type-body` | 16 px | 19 px | body |
| `--type-small` | 14 px | 17 px | secondary lines |
| `--type-caption` | 13 px | 16 px | captions |
| `--type-micro`, `--type-label` | 12 px | 15, 14 px | badges; uppercase micro-labels (`.label`) |

- **12 px is the floor** on screen. No `text-[11px]`, no `0.7rem`. Printed sheets keep their own sizes.
- Display weight 700 with tight tracking. Figures are `tabular-nums`.
- Heading levels never skip: a card's title directly under the page's `h1` is an `h2`.

## 4. Components

- **Buttons:** `.btn` with one of `btn-primary`, `btn-accent` (ordering), `btn-secondary`; `adm-btn*` in the back
  office. One primary per area. Two buttons in a row have a 12 px gap. At least 44 px tall for a finger.
- **Cards:** `.card`, or `Panel` in the back office. Add `.lift` only when the whole card answers a press.
- **Fields:** `Field`, `DateInput` for dates, `MoneyInput` for sums. 16 px text or larger, so iOS does not zoom.
- **Badges:** `DealBadge`, `Badge`. A badge that can wrap carries no left margin: the label before it has the right one.
- **Empty, failed, loading:** `EmptyState` says what to do next, `Notice` offers a retry, loading is a shimmer shaped
  like the content. A spinner lives only inside a pressed button. No `window.alert` or `confirm`.
- **Icons:** `lucide-react`, `aria-hidden` beside words, a name when alone.

## 5. Layout

4 px steps on an 8 px rhythm (`--space-*`). Site content sits in `.container-page`. In the back office the shell stays
still and only `<main>` scrolls; a tab row wider than the bar scrolls and fades (`ScrollFade`).

## 6. Depth and shape

Radius: card 12, control 10, chip 999, admin dialog 20. Depth is a hairline plus one soft, wide, warm shadow
(`--shadow-card`, `--shadow-float` when lifted). In the dark theme surfaces rise by getting lighter.

## 7. Motion

150 ms for feedback, 250 for arrivals, 400 for large reveals, 140 for exits. A control gives 4 % when pressed. Movement
stops under `prefers-reduced-motion`; colour changes may stay.

## 8. Do and don't

Do
- Write every line in uz, ru and en, and check Russian first: it is the longest.
- Keep a figure with its unit: `whitespace-nowrap` on "230 000 сум", "в день", "460 000 за 2 дня".
- Dates through `src/lib/dates.ts`, sums through `formatSum`, other figures with `Intl.NumberFormat(numberLang[locale])`
  (Chrome has no Uzbek number data, so `htmlLang` there draws the page twice).

Don't
- Add a hex colour, a second accent, a new radius or a shadow in a component. Add a role to the token file first.
- Use countdowns, flashing sale banners, medical claims or weight-loss promises.
- Cut a name with "…" when it can wrap.

## 9. Widths to check

320 (nothing broken), **393 × 660** (main phone), 768, 1440, **2494** (the owner's window). Light and dark.

## 10. For agents

1. Read this page, then the closest existing screen; reuse its components.
2. Reach for a role utility or an `adm-*` class before an arbitrary value.
3. `docs/design-references/` holds other brands' guides. They are for ideas on rhythm and hierarchy only; their
   colours, fonts and names never enter TAOMIQ.
4. Finish with `/dr diff`.
