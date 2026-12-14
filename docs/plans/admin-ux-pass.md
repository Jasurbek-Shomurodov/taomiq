# Plan · Back-office UX pass (wide screens, phones, form controls)

Requested 13 December 2026 (owner): "upgrade the UI/UX of the admin panel too", after the customer-site redesign
([landing-conversion.md](landing-conversion.md)). The frame, kit and dark theme already exist
([admin-portal-upgrade.md](admin-portal-upgrade.md), [admin-compact-sidebar.md](admin-compact-sidebar.md)); text was
made two steps larger on 10 December. This pass fixes what a review of the built panel found. It adds no page, no
route, no permission and no data.

## How it was reviewed

- `scripts/qa-sweep.mjs --staff` over 24 panel pages on the account build (made-up owner on `admin.localhost`),
  phone 390 × 844 and desktop 1440 × 900, light and dark, with screenshots: 96 page loads, no errors, 46 warnings
  (small tap targets, controls with no pressed look).
- The live panel in the owner's own browser: the window is **2494 × 1289 CSS px at 1× density**.

## Findings

| # | Where | What is wrong |
|---|---|---|
| W1 | Every page, wide screens | `.adm-page` stops at 72 rem (1152 px). On the owner's 2494 px window the content is a strip in the middle and more than half of the screen is empty; tables with seven columns sit in 660 px-looking strips while there is room for everything on one line |
| W2 | Sidebar header | The role pill is cut: "Владел" instead of "Владелец" (since the text got larger) |
| W3 | Tech cards, reports | Five or six stat tiles wrap 4 + 1 / 4 + 2 and leave an orphan row |
| W4 | Tech cards table | The dish name column is so narrow that names wrap to three and four lines while other columns have spare room |
| P1 | Phone, every page with tiles | Stat tiles stack one per row: the overview's first screen is four tiles and nothing else, tech cards five |
| P2 | Phone, top bar | The page title loses to the buttons: "М.." (Меню), "Но…" (Новый заказ), "Новое…", "пн, 14.12.202…", "Доставки · п…" |
| P3 | Phone, reports | The period switch, the from/to dates and the explanation line run off the right edge and are cut |
| P4 | Phone, ingredients | The category select collapses to a 30 px box with no visible label |
| P5 | Phone, every page | The intro paragraph takes three to five lines above the content on each visit |
| P6 | Phone | Date inputs and month selects in the bar are 34 px tall, the "Год" tab is 31 px wide, the menu's level chip 40 px: under the 44 px the kit promises under a finger |
| F1 | Dish form, programs, settings, tech cards, new order | Raw browser checkboxes, 13–16 px, some alone on a line under their label; a yes/no setting should read as a switch and the whole row should take the tap |
| F2 | Dish form | A raw file input ("Choose File No file chosen", in English) instead of the kit's `PhotoField` button; programs' photo field shows the same raw control |
| C1 | Finance month note | "…2026 г.. Дни" and "…ноября 2026 г.." — a doubled full stop after the year |

Not problems: speed (known to be the routing, [admin-speed] memory), colour and type (set by the redesign and the
owner's size request), the sidebar (compact pass).

## Design rules for the pass

- Kit classes and `--adm-*` tokens only; both themes; uz / uzc / ru (every new string in `src/i18n/admin/ru.ts`,
  `uz.ts`, `uzc.ts`).
- Nothing changes at 1024–1440 px wide unless a finding above names it. Printed sheets do not change.
- No behaviour change: same server actions, same form field names and values, same roles.
- Motion: existing tokens only.

## Slices

### 1. Wide screens

- **Page width by kind** (`admin.css`). `.adm-page` keeps 72 rem up to a 100 rem (1600 px) wide viewport. Above it:
  - default (lists, tables, dashboards, reports, finance, kitchen, deliveries): `max-width: min(100%, 120rem)`, with
    side padding 40 px;
  - forms and editors (settings, dish / ingredient / equipment / purchase / order editors, programs, team): a new
    modifier `.adm-page-form` that stays at 72 rem. Add it on those pages. An editor that already has a side column
    (order detail) may take 88 rem.
- **Use the width.** Where a page lays panels out with fixed column counts (`lg:grid-cols-2` and the like: overview,
  reports tabs, finance panels, year), let them take a third column from 100 rem (`min-[100rem]:grid-cols-3`, or
  auto-fit with a sensible minimum) so charts do not become 1900 px wide bars. A lone full-width chart caps at a
  readable height, not width. Tables simply get the room; text columns stop wrapping.
- **W2**: the role pill shows the whole word in all three languages (no `truncate`; if the lockup and the pill do not
  fit in the 16 rem rail, the pill drops to the micro size before anything is cut).
- **W3**: stat tile rows with five or six tiles fit one row from 80 rem (auto-fit minimum sized so 5 and 6 fit; no
  orphan row at 1440).
- **W4**: the dish name column in the tech cards table gets a minimum width (about 16 rem) from `lg` up.
- Test: `e2e/admin-layout.spec.ts` (account projects; add it to `ACCOUNT_SPEC` in `playwright.config.ts`): at
  2494 × 1289 the orders, ingredients and tech-cards pages' content is wider than 1500 px and has no sideways scroll;
  the settings page stays at most 1152 px; the role pill's `scrollWidth` is not larger than its `clientWidth`.

### 2. Phones

- **P1** `StatTile` on phones (`max-width: 40rem`): tile grids are two per row (a single odd last tile spans both),
  tile padding 12 px, the icon chip 28 px, the stat figure one step smaller, the footer line clamps to two lines.
  Do it in the kit (a `.adm-stat-grid` class the tile rows use, replacing the per-page arbitrary grid classes) so
  every page gets it.
- **P2** Top bar on phones (under 48 rem): the title keeps at least 40 % of the bar. Buttons in `TopBarActions`
  that have an icon show the icon only (label visually hidden, `aria-label`/`title` kept); a primary button without
  an icon gets one (Save → `Check`, Create → `Plus`). The kitchen/deliveries date switcher moves from the bar's
  first row to the tab strip row under it, full width. No title is cut to fewer than 12 characters on a 390 px
  screen on any of the 24 pages.
- **P3** Reports filter: the period switch scrolls sideways inside its own strip (edge fade, like the tab strip),
  the from/to row wraps (two fields per row, 44 px), and nothing in `.adm-page` is wider than the screen. Find why
  the paragraph was cut (a min-content child widening the column) and fix the cause, not with `overflow: hidden`.
- **P4** Ingredients toolbar: on phones the category select takes the full row width under the search field.
- **P5** Page intros: one kit component `PageIntro` (client) used by every page's intro paragraph. From `md` up it
  renders as today. On phones it is clamped to two lines with a "Ещё" / "Yana" / "Яна" toggle when it overflows
  (`aria-expanded`, the same pattern as the public site's folded intros).
- **P6** Under `pointer: coarse`, `.adm-input` (date, month select included, whatever arbitrary `min-h` the page
  sets) is 44 px tall, tabs are at least 44 px wide, the menu's level chips 44 px tall.
- **C1** Fix the doubled full stop (the date formatter already ends with "г."; the sentence must not add another).
  Check uz and uzc for the same join.
- Tests: an `account-iphone` project in `playwright.config.ts` (WebKit, the `iphone` project's device and
  393 × 660 viewport, `baseURL` the account build) running a new `e2e/admin-iphone.spec.ts` only. Reuse the helpers
  of `e2e/iphone.spec.ts` (move the shared ones to `e2e/iphone-checks.ts`; `iphone.spec.ts` must keep passing
  unchanged in behaviour). Signed in as the made-up owner, for `/`, `/orders`, `/orders/new`, `/deliveries`,
  `/kitchen`, `/menu`, `/dishes`, `/dishes/new`, `/tech-cards`, `/ingredients`, `/programs`, `/finance`, `/reports`,
  `/settings`: no sideways scroll of the page or of `<main>`, no element inside `.adm-page` whose right edge is past
  the screen (except inside a declared horizontal scroller), the top-bar title shows at least 12 characters or its
  whole text, and buttons, links, selects and inputs are at least 44 px tall (checkboxes are covered in slice 3).
  Prove each check by planting the bug once, as the public iPhone suite did.

### 3. Form controls

- **F1** Kit: `.adm-switch` (a checkbox drawn as a switch with `appearance: none`: 44 × 26 track, accent when on,
  visible focus ring, works without JavaScript, both themes, reduced motion) and `.adm-check` (an 18 px drawn
  checkbox). A kit component `SwitchRow` (label, optional hint, the switch at the end; the whole row is the
  `<label>`, at least 44 px) and `CheckRow`. Replace the 14 raw checkboxes: on/off settings ("Показывать на
  сайте", "Показывать 1800 ккал", dish active / verified / nutrition from card, Telegram enabled, …) become
  `SwitchRow`; multi-choice ticks (allergens, table row selection, "print with cost") become `.adm-check` with a
  44 px hit area. `name`, `value`, `defaultChecked` and form behaviour stay exactly as they are (the e2e suites that
  tick them by role and name must pass untouched).
- **F2** The dish form's photo uses `kit/PhotoField` like the other screens (same upload action and field); programs
  likewise if it still shows a raw input. No raw `type="file"` control is visible anywhere in the panel.
- Extend `e2e/admin-iphone.spec.ts`: every checkbox's tappable area (its label row) is at least 44 px tall, and no
  visible `input[type=file]`.

### 4. Phone bottom bar (needs the owner's yes: it changes navigation)

On phones the only way between sections is the drawer (two taps, top-left corner, far from the thumb). Proposal: a
bottom bar on phones with four role-based destinations and "Ещё" that opens the drawer: owner and manager —
Обзор · Заказы · Доставки · Производство · Ещё; cook — Обзор · Производство · Меню · Техкарты · Ещё. The new-orders
count sits on Заказы. Pages with their own bottom bar (price sheet) keep theirs above it. Not built until agreed.

### 5. Alignment, and every element shown in full

Requested 13 December 2026 (owner): "work on the alignments, showing fully each element". Measured with a script
over 41 panel pages at 393, 1024, 1440 and 2494 px (text cut sideways or downwards, content past its panel or the
screen, sideways scrollers, controls of one row with different heights or centres, page blocks off the page's edges,
header and cell alignment in tables), then by eye on full-page screenshots. Rule for this slice: **nothing a person
needs to read is cut with an ellipsis, a clamp or a hidden scroll**; long text wraps, and a table that does not fit a
phone becomes stacked rows. The one deliberate fold that stays is the page intro on phones (it has its "Ещё" toggle).

| # | Where | What is wrong | Fix |
|---|---|---|---|
| A1 | Price sheet, phone | Names are cut at 99 px ("Куриное ф…", "Tovuq filesi · …") beside the price field | The name block wraps (no `truncate`); if needed the row becomes name on top, price field and unit under it |
| A2 | Dish cards (393 and 2494) | The second-language name is cut ("Bugʻda pishgan tovuq filesi") | Wrap |
| A3 | Top bar, phone | Titles still cut on detail pages and day pages: "Курица с морковью", "Новый ингредиент", "Доставки · пн, 14.12.2026", "пн, 14.12.2026 · день цикла 14", "Список закупки · пн, 14.12.2026", "Меню на 30 дн…" | Under 48 rem a title that does not fit wraps to two lines at a smaller size (the bar's first row grows with it, min 60 px); no ellipsis. Kitchen / deliveries / shopping drop the date from the phone title only if the day switcher right under it already shows it |
| A4 | Stat tiles, phone | The footer text is clamped to two lines (slice 2): "Подтверждены, не доставлять до оплаты" is cut | Remove the clamp; the tile grows |
| A5 | Tech cards list, phone and 1024 | The table scrolls sideways: at 393 only two of seven columns show and "Отмечена проверенной" is cut | Under `lg` each dish is a stacked row (tick, names, badges, then the figures as label–value pairs); the table stays from `lg`, where it must fit 1024 without scrolling |
| A6 | Purchases "Расход" tab and Finance food-cost table, phone | Same: sideways-scrolling tables | Stacked rows under `sm` |
| A7 | Finance year, 1440 | The year table scrolls by 9 px | Fit it (padding or min-widths), no scroller at 1440 |
| A8 | Filter strips on phones (audit, finance records, the period presets of reports and purchases, the records type switch) | Segmented switches scroll sideways, later choices are off screen | Under `sm` a segmented switch wraps onto more rows (each segment 44 px) instead of scrolling; drop the edge fade there |
| A9 | Tech card editor, purchase form (all widths) | The delete icon of a row sits about 6 px above the centre of the fields beside it; the "—" cost placeholder likewise | Centre them on the field row |
| A10 | Settings → Telegram → Подключение | One "Не задана" badge wraps under its text on the left while the others sit on the right | All status badges in that list on the right edge, first line |
| A11 | Finance year | The "Результат" header is centred over left-aligned cells | Same alignment for a column's header and cells, here and in any other table the script reports |
| A12 | Ingredients, phone | The script reports the list's table header row laid out 479 px wide inside a 361 px panel (not visible, but it widens nothing only by luck) | Take the hidden header out of layout on phones |

Also in this slice: run the same checks in uz and uzc (words are longer: "Rasmni almashtirish", "Ingredient qoʻshish")
and fix what they show; and look at every form for field rows whose labels, fields and hints do not share edges
(labels on one baseline, fields of one row the same height, hints starting at the field's left edge).

Tests: extend `e2e/admin-iphone.spec.ts` and `e2e/admin-layout.spec.ts` with the script's checks as assertions on the
swept pages: no visible text element with `scrollWidth > clientWidth` under a non-scrolling overflow (outside the
folded intro), no clamp hiding text, no sideways scroller inside `<main>` on a phone other than a declared one, a
column's header and cells aligned the same way, and row controls sharing a centre line within 2 px.

### 6. Sidebar sections become top-bar tabs, and text one pixel larger

Requested 14 December 2026 (owner, with a screenshot of the open Склад group): "these should be in the navigation
bar's tabs. Also increase the font by 1 px."

**Navigation.** The sidebar no longer nests. Each section of `NAV_SECTIONS` (Блюда: dishes, tech cards; Склад:
ingredients, purchases, equipment; Настройки: settings, team, audit) is one ordinary sidebar row: section icon and
label, no chevron, links to the first child the role may open, `aria-current="page"` while any of its children is
the current page, and it carries its children's count pills (team requests). Its children are tabs in the top bar,
drawn by the shell (not by each page), so they appear on every list page of the section with no page changes:

- The bar's own title on a section page is the section label (Склад), followed by the tabs (Ингредиенты · Закупки ·
  Инвентарь) in the existing `.adm-tabs` look, the current one marked `aria-current="page"`. Only children the role
  may open are tabs; a section with one allowed child shows no tabs and the child's own title, as today.
- A page that sets its own title (`<TopBarTitle>`: detail and editor pages with a back arrow) shows no section tabs.
- Purchases already fills the bar's tab slot with its own five tabs (new receipt, history, analytics, table, usage).
  Two tab rows cannot share the bar: on purchases the section tabs take the bar and the page's own tabs move to a
  row at the top of the page content (same `.adm-tabs`, same links and `?tab=` values, sticky is not needed).
  Check no other sectioned page uses `<TopBarTabs>`.
- Phones: section tabs sit in the strip under the bar exactly like page tabs do today (`data-tabs`), with the
  ScrollFade edge; the phone title wraps as before. The drawer shows the same flat rows.
- The team-requests pill shows on the Команда tab as well as on the Настройки sidebar row.
- Role checks do not change (pages and RLS guard themselves); this is menu only. `nav.ts` stays the single source.
- Remove CSS and code that only the nested rows used (`adm-nav-children`, `adm-nav-child`, chevron), and update the
  tests that open sections in the sidebar.

**Text size.** Every text size in the back office grows by 1 px on screen: the `--type-*` tokens of the admin scope
in `admin.css`, the fixed `font-size: Npx` rules there, the `text-[Npx]` classes in admin TSX, and Tailwind's named
sizes where admin code uses them (`text-xs`, `text-sm`, `text-base`, `text-lg`…; prefer overriding their theme
variables inside the admin scope over editing every class). Not printed sheets (`pt` sizes and `@media print`), not
the public site, not the login page unless it already shares the admin scale. Control heights stay (44 px taps);
where a larger label no longer fits (stat tiles, tabs, badges, the 16 rem sidebar, table columns at 1024), fix the
layout rather than cutting text. The slice-5 fit checks (`e2e/admin-fit.ts`) must still pass at all widths.

### 7. Language changes in place

Requested 14 December 2026 (owner): "also when changing the languages make it on that place now updating overall
pages or something". Reading: switching language must swap the text where the person is, with the same page, scroll
position and open state, and no flash of skeletons, blank shell or jump to the top.

- **Back office** (`src/app/admin/LanguageSwitch.tsx`, `setAdminLocale` in `src/lib/admin/actions.ts`, which sets the
  cookie, saves `staff.locale` and calls `refresh()`). First reproduce what happens today in the account build and
  write down what is lost on a switch (skeleton or shell fallback shown, scroll reset in `<main>`, an open drawer or
  section closing, form input lost, focus lost). Then make it in place: the switch runs the action inside a
  transition so the current page stays drawn until the new language is ready (no Suspense fallback; if a boundary is
  keyed on the locale or the shell re-mounts, fix that), the pressed segment changes at once (optimistic) with a
  quiet busy state, `<main>` keeps its scroll, the phone drawer stays open, focus stays on the switch. It must still
  work as a plain form before JavaScript loads. Unsaved form text on the page should survive if React keeps the
  client components mounted; if it cannot, say so in the report rather than adding a guard.
- **Customer site** (`src/components/LocaleSwitch.tsx`: links to the same path under `/{locale}`): the navigation is
  already client-side; keep the scroll position (`scroll={false}`) and the query string, and check the header, an
  open mobile menu and the menu-day or order choices in the URL survive. No change to URLs or SEO tags.
- Tests: one account-project test (switch in the sidebar on a scrolled long page: same URL, scroll kept, no skeleton
  seen, labels in the new language, `staff.locale` write sent) and one public test (switch on a scrolled page keeps
  the scroll offset and the query).

### 8. Back-office font: Inter

Requested 14 December 2026 (owner, on a screenshot of Programs and prices): "use different pretty font". The brand
foundation (docs/01-brand-foundation.md) leaves the body font open between Manrope and Inter, so the back office
takes **Inter** and stays inside the brand; the customer site keeps Manrope, and the serif (Noto Serif Display) and
the lockup do not change. Inter covers Cyrillic and the Uzbek Latin ʻ (U+02BB), and its digits are made for tables.

- `src/app/admin/layout.tsx` loads Inter through `next/font/google` (variable weight; subsets latin, latin-ext,
  cyrillic, cyrillic-ext; `display: swap`) in place of Manrope, and the admin scope points `--font-sans` at it (do
  not change `--font-sans` for the public site in globals.css). Login and setup pages under /admin follow.
- Money and quantity columns, stat figures and inputs of numbers use tabular figures (`font-variant-numeric:
  tabular-nums`) so digits line up; keep whatever the kit already sets.
- Check by eye in ru, uz and en that oʻ / gʻ, ё, ў-free Cyrillic and the so'm figures draw from Inter (no fallback
  glyphs), in both themes, and rerun the fit checks: Inter is a little wider than Manrope at the same size, on top
  of slice 6's extra pixel.
- Out of scope: Telegram card images, printed sheets' sizes, the public site.

## Data model

No migration, no new reads.

## Risks

- A wider page changes every list screen at once on large monitors; the 1024–1440 range is protected by the
  breakpoint and by the existing account suites, which run at Desktop Chrome size.
- Icon-only buttons on phones lean on the icon being clear; each keeps its accessible name, and Save / Create are
  the only primary ones.
- The switch is a restyled checkbox, so forms post the same values; the risk is a selector in an e2e spec that relies
  on a checkbox's size or position, which the suites will show.
