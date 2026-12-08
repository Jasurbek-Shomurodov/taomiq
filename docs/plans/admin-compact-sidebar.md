# Plan · Compact back-office sidebar

Requested 8 December 2026 (owner, on a screenshot of the sidebar): "too many pages, make it compact". The owner
sees 17 rows in four groups; on a 720 px tall window only 11 fit and the rest scroll.

## Goal

The sidebar shows 12 rows for the owner instead of 17 and fits a 720 px tall window without scrolling. No page,
route, permission or data changes: only the sidebar (rail and phone drawer).

## Design

Three rows become **sections with children**. A section shows only its parent row until you are inside it; then
its children show under it, indented.

| Group | Rows (children in brackets) |
|---|---|
| (none) | Обзор |
| Продажи | Заказы · Доставки · Клиенты |
| Кухня | Производство · Меню на 30 дней · **Блюда** [Блюда, Техкарты] · **Склад** [Ингредиенты, Закупки, Инвентарь] |
| Бизнес | Программы и цены · Финансы · Отчёты · **Настройки** [Настройки, Команда, Журнал изменений] |

- A parent row is a link to its first child the role may open. It carries a small chevron at the end
  (right when closed, down when open).
- A section is open when the current page is one of its children. Only then are the children rendered (so
  keyboard and screen-reader users do not tab through hidden links). The parent has `aria-expanded`; when open,
  the parent row is *not* drawn as the current page (the child is: `aria-current="page"` on the child only),
  it is just bold.
- Children: same `.adm-nav-row`, 28 px tall, no icon, indented to the parent's label (a hairline guide at the
  icon's centre), 13 px text.
- Badges: a child's badge (the team requests count) shows on the child when the section is open and on the
  parent when it is closed. Orders is not in a section, so its gold count is unchanged.
- A parent shows only if the role may open at least one child; a section with exactly one allowed child renders as
  that child's plain row (no chevron, no nesting).
- Density (as built; the first draft kept 36 px rows and the old header and foot, which measured 52 px over a
  720 px window closed and up to 154 px over with a section open):
  - Rows 32 px (were 36), children 28 px; under a finger (`pointer: coarse`) every row, child included, stays 44 px.
  - Row gap 2 px (was 4), group bottom margin 8 px (was 20), group heading padding 0 / 4 px (was 4 / 8), nav
    padding 0 top / 8 px bottom (was 4 / 16).
  - Header (lockup, fold button) padding 8 / 6 px: 58 px tall (was 70).
  - Foot (language, account): padding 6 px top / 8 px bottom, gap 4 px (was 12 / 12, gap 8 plus 4 above the
    account): about 110 px tall (was 128). Its content is unchanged.
  - Short windows: on the desktop rail only, at `(min-width: 64rem) and (max-height: 800px)`, the group headings
    are hidden (the group keeps its `aria-label`) and a 1 px `--adm-hairline` divider separates the groups, 6 px
    above and below. Taller windows and the phone drawer keep the headings.
- New labels, admin dictionaries (`src/i18n/admin/ru.ts`, `uz.ts`, `uzc.ts`): `nav.stock` — «Склад» / «Ombor» /
  «Омбор». The other two parents reuse `nav.dishes` and `nav.settings`.
- Motion: none for opening (the page changes anyway). The existing marker motion (`MarkerMotion.tsx`) must keep
  working for top-level rows and children; if it cannot follow a child cleanly, the child gets the static marker.
- Both themes, rail and drawer, uz / uzc / ru. In the drawer, following a parent or a child closes the drawer as
  today.

## Architecture

- `src/app/admin/shell/nav.ts`: describe sections in data (for example a `section` key on the child rows plus a
  `NAV_SECTIONS` map with the parent's label key and icon), keep `NAV`, `navFor`, `activeNavKey` and `NavKey`
  working for every existing caller (page titles, role checks, badges). Icons: Склад → `Warehouse` or `Package`,
  the other two keep the current first-child icon.
- `src/app/admin/shell/Sidebar.tsx`: render sections as above.
- `src/app/admin/admin.css`: child row, guide line, chevron, the tighter gaps.
- `src/app/admin/(panel)/layout.tsx` / `AdminShell.tsx`: pass the section label; badges as described.

## Slices

1. Everything above (one slice).

## Risks

- Tech cards, purchases, inventory, team and the change log are one click further away the first time. Routes are
  unchanged, so going back to flat rows is a change to `nav.ts` only.
- The signed-in admin cannot be opened locally in demo mode; the result is checked on production after the push.
