# Plan · Landing experience and conversion pass (13 Dec 2026)

Asked by Jasurbek on 13 Dec 2026: review the customer site and design it by marketing best practice, so the first
visit is the best experience. This builds on the softened light theme (`8b63d20`), the week on a curve (`7f28bf8`) and
the trial deal (`c4be466`). It undoes none of them.

## Review (taomiq.uz, 390 px and 1440 px, ru and uz, 13 Dec 2026)

Measured on a throttled phone (slow 4G, 4× CPU): LCP 1.3–1.5 s, CLS 0, 392 KB transferred. **Speed is already good
and is not part of this plan.**

| # | Where | Finding | Practice it breaks |
|---|---|---|---|
| 1 | Home hero | The h1 is the brand tagline («Умное питание. Каждый день.»). It does not say what the visitor gets | The headline states the offer in the visitor's words |
| 2 | Home hero, phone | Three blocks of text (subtitle, a 45-word answer paragraph) sit between the h1 and the button. The button lands at the very bottom of the first screen | One idea, one action above the fold |
| 3 | Home hero | Nothing near the button lowers the risk. The trial (2 days, now 15% off) is only named in the last section of the page | Offer and risk reversal next to the call to action |
| 4 | Home hero | No trust signals near the button. Halal, delivery included and the open menu are facts we already state deeper in the site | Proof next to the ask |
| 5 | Home, phone | Order of sections: hero, pillars, ration anatomy (four chapters, about 2 500 px), how it works, then programs at about 4 500 px down | Show the product and price early; story after |
| 6 | Home | Pillars take about 500 px on a phone as four stacked paragraphs | Scannable proof |
| 7 | Final call to action | Says "start with two trial days" but the button opens the order form on 7 days (1 967 000 soʻm) | The button does what the sentence says |
| 8 | Program page, phone | The ingredient list (about 3 000 px) sits between the hero and the price and menu | Price and proof before detail |
| 9 | Whole site | No customer reviews, no phone, no legal entity, no photos | Social proof. **Owner content, not code.** Nothing is invented here |

What is already right and stays: one primary action per screen, the sticky phone order bar, the price always
visible, the open 30-day menu, the stepped order form, the FAQ, calm motion, both themes.

## Goal and flow

A visitor from Instagram or search understands in one screen what TAOMIQ is, sees why to trust it, and has one
low-risk next step. Scrolling shows the product and price first, then real food, then how it works and the story.

Phone first screen after this plan: eyebrow with the tagline, a benefit headline, one sentence, three trust chips, the
order button, the menu button, one quiet offer line with the trial.

## Architecture

No new routes, no server actions, no dependencies, **no migrations, no price changes**. Files:

| Piece | Where |
|---|---|
| Hero copy, chips, offer line, section order, final call to action | `src/app/[locale]/page.tsx` |
| Copy | `src/i18n/ru.ts`, `uz.ts`, `uzc.ts` (all three, always) |
| Chip and compact pillar styles | `src/app/globals.css`, existing tokens only |
| `?days=` preselects a duration | `src/app/[locale]/order/page.tsx` (through the existing `prefill.days`) |
| How-it-works lead | `src/components/ServiceSections.tsx` (optional `lead` prop) |
| Program page order | `src/app/[locale]/programs/[slug]/page.tsx` |

## Design rules

- Brand tokens and fonts only. Calm premium: no timers, no banners, no pop-ups, no invented numbers or reviews.
  The trial deal is one quiet line, never a badge wall.
- Every claim on a chip must already be true and stated elsewhere on the site: halal (FAQ), delivery included in the
  price (Included, prices), the 30-day menu open before ordering (menu). Do **not** add "no sugar" or review scores.
- The h1 keeps its two-tone, two-line shape and stays the LCP element. Never fade it from opacity 0.
- Phone at 390 × 844: the h1, the chips and the primary button are all on the first screen in ru, uz and uzc.
- All three locales. Uzbek Cyrillic follows `src/lib/translit.ts` and the existing `uzc.ts`.
- Both themes. Tap targets at least 44 px. The layout smoke tests keep passing.

## Slices

### Slice 1 · Hero that sells, and a trial the button really opens

1. **Copy** (`hero` in the three dictionaries). The tagline moves to the eyebrow; the h1 becomes the benefit.

   | Key | ru | uz |
   |---|---|---|
   | `eyebrow` | TAOMIQ · Умное питание. Каждый день. | TAOMIQ · Aqlli ovqatlanish. Har kuni. |
   | `title` | Готовая еда на весь день. | Butun kunlik tayyor taom. |
   | `titleAccent` | Каждое утро у вашей двери. | Har tong eshigingiz oldida. |
   | `subtitle` | Доставка правильного питания по Ташкенту: калории и БЖУ посчитаны, готовим ночью, привозим к утру. | Toshkent boʻylab toʻgʻri ovqatlanish yetkazib berish: kaloriya va OYU hisoblangan, tunda pishiramiz, ertalab yetkazamiz. |
   | `chips` (new, array of 3) | Халяль · Доставка включена · Меню на 30 дней открыто | Halol · Yetkazib berish narxda · 30 kunlik menyu ochiq |
   | `trialOffer` (new) | Попробуйте {days} — от {price} сум в день | {days} sinab koʻring — kuniga {price} soʻmdan |
   | `trialDeal` (new) | Пробные дни сейчас на {pct}% дешевле | Sinov kunlari hozir {pct}% arzon |
   | `trialCta` (new) | Попробовать {days} | {days} sinab koʻrish |

   Check the uz wording of protein, fat and carbohydrate against what `uz.ts` already uses for БЖУ and reuse it. `{days}`
   is the trial duration with its plural word ("2 дня", "2 kun"), built with the existing `plural()` and
   `durations.dayForms`. `uzc` mirrors `uz`.
2. **Hero layout** (`page.tsx`): eyebrow, h1, subtitle (regular weight, `text-ivory/80`), then a `<ul>` of the three
   chips (a small check icon and the text, hairline `border-ivory/20` pills, wrapping), then the two buttons, then the
   offer line, then the quiz teaser. The 45-word direct answer leaves the hero (step 4). The separate "от 215 000 сум
   в день" line is replaced by the offer line.
3. **Offer line**: when the durations include a trial, a link to `/{locale}/order?days={trial.days}` reading
   `trialOffer` with the lowest catalogue price per day for the trial (`minPrice` scaled the way the price rule does it,
   or simply the existing "from" price when that is simpler and still true: say "от" only for a number a visitor can
   really get). While the trial deal is active, add `trialDeal` after it. Without a trial duration: the old
   "от X сум в день" line. Never show a struck-through price here.
4. **Direct answer**: move `directAnswer(...)` from the hero to the lead of "How it works" on the home page (an optional
   `lead` prop on `HowItWorks`). It stays in the server HTML.
5. **Pillars**: on phones a 2 × 2 grid with the title and a one-line text (`text-sm`), instead of four stacked blocks.
   From `sm` unchanged.
6. **Order page** (`order/page.tsx`): `?days=N` preselects that duration when `N` is one of the catalogue's durations
   (set `prefill.days`; a repeat order's days win). Anything else is ignored. No other change to the order flow.
7. **Final call to action**: when a trial duration exists the primary button reads `trialCta` and opens
   `/order?days={trial.days}`. The Telegram button stays. The trial note under the text stays as it is.
8. Update any e2e test that reads the old hero strings; add one test that `/ru/order?days=2` opens with the trial
   selected and that `?days=999` falls back to the default.

Done when, at 390 × 844 in ru, uz and uzc, the h1, the chips and the primary button are on the first screen; the offer
line opens the order form with the trial selected and the trial price in the bar; and the gate passes.

Reviewer: yes (it touches the order page's query handling).

### Slice 2 · Product first: section order on the home and program pages

1. **Home order**: hero (with pillars) → programs → today's menu → the week on a curve → how it works (with the direct
   answer as its lead) → ration anatomy → included in the price → FAQ → final call to action.
2. The hero's scroll cue to the anatomy (`AnatomyScrollCue`) is removed from the hero, since the anatomy is no longer
   next. The anatomy keeps its own ground; check its top edge in both themes now that a light section sits above it.
3. Section backgrounds still alternate (no two `bg-secondary` bands in a row); adjust the bands, not the tokens.
4. **Program page**: after the hero, show the price table (with the goal links), then the menu preview, then "Из чего
   готовим", then the other programs, on every width. Content and components unchanged, only their order. Keep
   in-page anchors and the JSON-LD as they are.
5. Update e2e tests that depend on the order of sections (the week carousel and layout suites).

Decisions while building (13 Dec):
- The home hero's standalone ration label card is hidden under md: on a phone it repeated what the program cards right
  below say and pushed them to 2.5 screens. A program cover photo, once there, still shows on phones; from md unchanged.
- On the program page the prices come before the sample day on every width: on a phone the sample day is about
  1 000 px, which put the price at 2.6–3.3 screens.

Done when a phone visitor reaches the program cards within about one and a half screens of the home page, the program
page shows the price within about two screens, and the gate passes.

Reviewer: optional (layout only).

### Slice 3 · Phone pass (added 13 Dec after the owner's iPhone screenshot)

The owner's screenshot (iPhone, Safari, uz): in the ration anatomy the drawing is pinned over 55 % of the screen, the
order bar covers the foot, and each chapter is cut off under the drawing. About a quarter of the screen is left to read
in. The first review missed it because it was captured with reduced motion, which shows the static fallback.
**Every phone check from now on runs with motion on, at 393 × 660** (an iPhone's visible area with Safari's bars),
as well as 390 × 844.

A pass over every public page at that size found the same family of problems:

| # | Where | Finding | Fix |
|---|---|---|---|
| 1 | Home, ration anatomy | Pinned stage leaves no room to read; chapters clipped | **Done** in `globals.css`: under 48rem nothing is pinned. The drawing sits in the flow and assembles once as it scrolls in (its own view timeline); the four chapters are one swipe row under it with the next card peeking in. Section height went from about 2 870 px to about 950 px. Tablets and desktop unchanged |
| 2 | Menu, programs, program, prices, calculator, delivery pages | The page opens with a 45–60 word "direct answer" paragraph (written for search and AI answers). On a phone it fills the first screen before any content | On phones show the first three lines with a "more" control that opens the rest (CSS line clamp plus a small toggle; the whole text stays in the server HTML). From `md` unchanged |
| 3 | `/menu` | Program chips, level chips, product strip, ten allergen chips with a hint, then the day picker: the first dish is on the third screen | On phones the allergen filter is a closed `<details>` row ("Allergiya bormi?" / «Есть аллергия?») that shows the chosen count when closed. From `md` unchanged |
| 4 | `/calculator` | The body figure card stays pinned (about 220 px) under the header while the result bar is pinned at the foot, leaving about 300 px for the controls | On phones the pinned figure is compact (about 120 px: smaller figures, the two captions on one line each). If that cannot be made to read well, unpin it on phones |
| 5 | Footer | The logo lockup is 208 px wide and with its tagline takes most of a phone screen | 144 px on phones |

Rules: phones only (under 48rem) unless stated; no copy changes except the two new labels (allergen row, "more"/"less") in
uz, uzc and ru; no change to any calculation, filter logic or the order flow. Add a layout test at 393 × 660 with
motion on: on the home page no element of `.anatomy` is `position: sticky`, the page has no sideways scroll, and on
`/menu` the first dish card starts within two screens.

Done when the owner's screenshot can no longer be reproduced, and on a 393 × 660 screen every public page shows its
main content (dishes, prices, controls) within the first two screens.

Reviewer: optional (layout only).

## Risks and open questions

- **The headline change.** The brand tagline moves from the h1 to the eyebrow (it also stays in the logo lockup and
  the footer). If the owner wants the tagline back as the h1, it is a three-string revert.
- **Social proof is still missing.** Reviews, a phone number, the legal entity, the public offer and real dish and
  program photos will lift conversion more than anything in this plan. They are owner content; the proof bar from
  the spec stays hidden until real numbers exist.
- **Default duration** on a plain `/order` stays 7 days. Changing the default is the owner's call (asked on 27 Nov).
- The uz and uzc lines above need the same native-speaker pass as the rest of the site.

## Status

| Slice | State |
|---|---|
| 1 Hero and trial link | Shipped |
| 2 Section order | Shipped |
| 3 Phone pass | Shipped |
