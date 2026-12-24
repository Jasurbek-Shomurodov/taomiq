---
name: dr
description: Thorough design and UX review of a TAOMIQ screen, component or screenshot, on the customer site or in the back office. Measures contrast, text size, overlap, wrapping, tap targets, headings and layout shift on every screen, then checks hierarchy, states, themes, uz/ru/en copy and consistency by eye. Use when the user types /dr.
argument-hint: "[empty = full | diff | route | component | screenshot | site | admin | area code (COL, TYPE, LAY, TOUCH, STATE, COPY, A11Y, RULE)] [fix]"
---

# /dr: design review

> Load the `review-core` skill first (`~/.claude/skills/review-core/SKILL.md`): ground rules, argument grammar,
> S0/S1/S2 scale, report skeleton and fix mode. This file adds only what is specific to TAOMIQ.

Target: `$ARGUMENTS`. Empty or `full` means every site page, the account and every back-office page. With `fix`, apply
the confirmed S0 and the local S1 and S2 fixes afterwards; a change of design direction stays a suggestion.

Sources of truth, in order: `src/app/globals.css` and `src/app/admin/admin.css`, `DESIGN.md`,
`docs/01-brand-foundation.md`, `CLAUDE.md`, the screen's own plan in `docs/plans/`. Known cases and the run log:
`references/cases.md`.

## 1. Measure

Only the account build with its made-up data, never production and never a real account.

```bash
E2E_ACCOUNT_PORT=5788 E2E_MOCK_PORT=5785 node scripts/e2e-server.mjs --account
```


Leave it running, then start several sweeps at once, one per size or language:

```bash
node .claude/skills/dr/scripts/dr-sweep.mjs --port 5788 --out <scratch>/ru393 --sizes 393x660 --langs ru --shots
node scripts/check-contrast.mjs
```

Sizes: 320x568, 393x660, 768x1024, 1024x768 (where the desktop layout starts: the tightest it gets), 1440x900, 2494x1289. Russian at every size, uz and en at 393. Both themes at 393 and
1440. After an edit the server must be restarted: it serves a build. Stop it when done.

## 2. Look

Every sweep line is a lead. Confirm it in a screenshot and in the source. Then look at what no script sees:

- **LAY** one clear primary action, no dead areas, no card stretched by its neighbour, even gaps
- **COL** roles only, apricot only for ordering, both themes intentional
- **TYPE** 12 px floor, figures with their units on one line, no lone last word in a price line
- **TOUCH** 44 px targets, nothing that needs hover, thumb reach at 393 × 660
- **STATE** empty, failed, loading, disabled, pressed, long names, one row and many rows
- **COPY** uz, ru and en all present, Russian fits, no promises the voice rules forbid
- **A11Y** names, heading order, focus ring, reduced motion
- **RULE** dates through `src/lib/dates.ts`, sums through `formatSum` and `MoneyInput`, no `alert`, no spinner outside a
  pressed button, no hex in a component

Open the overlays too: dish sheet, phone menu, the three order steps with an error, pause sheet, admin drawer and sheets.

## 3. Known false leads

- `sr-only` children counted as overlapping text
- `.reveal` headings and the ration anatomy in a full-page shot: they move with scrolling, check by scrolling
- line-clamped intros with a "more" button (`.intro-answer`, `.adm-intro-text`)
- faded side cards of the week carousel and the sliding day marker on `/menu`
- tab rows in the back-office top bar that scroll under a fade (`ScrollFade`)
