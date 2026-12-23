# Page-by-page redesign to DESIGN.md

Requested 23 December 2026: "do the refactoring redesign for each page one by one using this new design". The new
design is `DESIGN.md` (added the same day). Every page of the site, the account and the back office is taken in turn,
brought fully in line with it and shipped on its own.

**No feature or behaviour changes.** Same routes, copy, data and server actions; no migrations. The brand stays
(forest, apricot for ordering, warm paper, Manrope on the site, Inter in the back office). A change of direction (a
new palette, font, page structure or a removed section) is a question for the owner first, not part of a slice.

## What "redesign" means for one page

1. **Measure**: `/dr <route>` at 320, 393 × 660, 768, 1440 and 2494 px, Russian everywhere, uz and en at 393, light and
   dark, against the account build with made-up data.
2. **Look** at every screenshot against DESIGN.md: one clear primary action, hierarchy (one `h1`, section headings on
   the display scale, labels as `.label`), an even 8 px rhythm, no dead areas, no card stretched by its neighbour,
   states (empty, failed, loading, long names), thumb reach on the phone, use of the width at 2494.
3. **Refactor** the page's code to the system: role utilities and type tokens instead of one-off values, the shared
   components (`.btn*`, `.card`, `.label`, `Field`, `DateInput`, `MoneyInput`, `EmptyState`, `Notice`, `Panel`,
   `adm-*`) instead of local copies, a value that repeats becomes a token or a class in `globals.css` / `admin.css`.
4. **Check**: the sweep again for that route, `tsc`, lint on the changed files, the specs that cover the page; a
   first-screen picture that moved is redrawn and compared with the old one before it is committed.
5. **Ship** one commit per page (or per small group), straight to `main`, and log the result in
   `.claude/skills/dr/references/cases.md`.

Shared pieces (header, footer, phone order bar, dish sheet, admin shell, `kit/`) are done with the first page that
shows them and re-checked on the others.

## Slices

Site, by traffic:

1. Home `/`
2. Menu `/menu` (with the dish sheet)
3. Programs `/programs`, program page `/programs/[slug]`
4. Order `/order` (three steps, errors), `/order/success`
5. Prices `/prices`, goals `/goals/[goal]`
6. Quiz `/quiz`, calculator `/calculator`
7. Delivery `/delivery`, FAQ `/faq`, privacy `/privacy`, not-found
8. Login `/login`, account `/account` (pause sheet)

Back office, by daily use:

9. Shell (top bar, tabs, drawer), overview `/`
10. Requests, orders (list, detail, new, edit)
11. Deliveries, Noor tester
12. Kitchen, shopping list
13. Menu board, cycle (the print sheets keep their own sizes)
14. Dishes, tech cards
15. Ingredients, price sheet, purchases, equipment
16. Programs, promotions
17. Customers, customer page
18. Finance: month, records, history, close, year, payroll
19. Reports
20. Settings, team, audit, login, setup

## Risks

- Other threads edit the same checkout: stage by path, never a shared file whole.
- Picture baselines (`e2e/*-snapshots`) change with the first screen of a page: redraw only that page's pictures.
- The site has had several design passes; where a page already holds, the slice is small. That is a result, not a
  reason to invent changes.

## Log

| Slice | Date | Commit | What changed |
|---|---|---|---|
| 1 Home | 2026-12-23 | 7c2df18 | FAQ: heading and "all questions" beside the list from 1024 px; footer: every column has a heading; program cards: "from 255 000" and "sum a day" never split; 48 px less dead space under the week row; site column 84 rem from a 1920 px window (was 72), the hero headline capped at 10 em |
| 2 Menu | 2026-12-23 | 481c59d | 60 to 70 px less empty space between the intro and the pickers (the first dish is one row higher on a phone); from 768 px the levels take the row's free width instead of wrapping in half of it; the day's caption breaks at a dot, never inside "day 10 of 10" |
| 3 Programs | 2026-12-23 | 5e49c34 | phones: a calorie level's price card opens to its prices (the first starts open, the rest show "from … a day"), so six levels are one screen instead of 3 000 px, on the program page and on /prices; two programs fill the row as two columns; the sample day's caption breaks at the dot |
| 4 Order | 2026-12-23 | d247c84 | one gap instead of two between the lead and the form from md; on a tablet the program cards are two across beside the summary (a third of 376 px cut "BALANCE"); the header's row fits at 1024 px in Russian, so the order button no longer wraps to two lines; the success page needed nothing |
| 5, 6 Prices, goals, quiz, calculator | 2026-12-23 | ff3174d | one gap instead of two under the page head on all four (the head and the next block each brought a full padding: 128 to 160 px of empty page); the goal page's sample-day caption breaks at the dot. Left as is: the quiz's centred column under a left-aligned head (a structure change, not a pass) |
| 7, 8 Delivery, FAQ, privacy, login, account | 2026-12-23 | 76052f8 | one gap instead of two under the page head on all five; the privacy text starts at the page's left edge under its title instead of a centred column beside it; the login and account titles sit in the same column as the form and the cards. Not found needed nothing |
| 9 to 20 Back office | 2026-12-23 | (next commit) | all 30 screens measured and looked at on 393, 768, 1440 and 2494 px (Russian light, Uzbek dark, English): one real fault, a price in the new order's summary broke between the number and "сум", fixed. The rest already follows DESIGN.md after the 23 Dec review; the sweep's other leads are designed behaviour (clamped intros, tab rows that scroll, switches that wrap). Left as is: the cycle table's "Заполнен частично" pill wraps in its narrow column (widening the column squeezed the dish columns) |
