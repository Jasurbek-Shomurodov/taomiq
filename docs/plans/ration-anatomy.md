# Plan · Ration anatomy (scroll story from the reel)

Status: planned 28 Nov 2026. Source: an Instagram reel Jasurbek shared (a tailoring site demo built with an AI
video tool). Four screenshots were reviewed; the reel itself needs an Instagram sign-in.

## What the reel shows

- A dark, near-black navy page with a faint starfield and a soft cold glow from below.
- Hero: centred, a tiny tracked eyebrow ("THE HOUSE OF FASHION"), a large thin serif headline on two lines, a
  short paragraph, and an outlined button with tracked caps. Footer columns sit low on the same screen.
- The signature: **a scroll-driven "anatomy"**. A garment floats in the middle of the screen and assembles as you
  scroll. First the shirt flies together from separate parts (sleeves and cuffs drift in). Then a waistcoat and tie
  join it. Each step is a numbered chapter (`01`, `02`) on alternating sides: tracked eyebrow ("THE FOUNDATION"),
  a serif title ("A Shirt of Pure Cotton"), two lines of text, a hairline rule and a tracked spec line
  ("CLOTH · EGYPTIAN TWO-PLY POPLIN · 120S").
- A thin progress line along the bottom edge fills as the story advances.

## Decision: same idea, our brand

The reel's own look (navy, a garment, AI-made video frames) is not copied. TAOMIQ already has a dark ground (Deep
Forest), a serif (Noto Serif Display) and a tracked sans data line, so the idea maps onto the brand directly:

| Reel | TAOMIQ |
|---|---|
| Navy-black ground, starfield | `forest-deep` ground, a sparse field of tiny gold dots (static, low opacity) and a soft radial glow of `forest-soft` |
| A suit assembling piece by piece | **A TAOMIQ ration assembling layer by layer**: the container, the grain base, the protein, the vegetables, the sauce, then the lid closes and the packaging label lands on it |
| Chapter: eyebrow, serif title, text, rule, spec line | Same structure; the spec line is our brandbook data line in the tracked sans |
| Bottom progress line | 2px gold line along the bottom of the section's sticky stage |

**Imagery.** The brandbook allows only real dishes, no stock and nothing invented ([01](../01-brand-foundation.md)
§ Imagery). An AI-generated food film would break that, so the assembling ration is a **drawn SVG in brand line
art** (ivory strokes, gold accents, flat forest fills): clearly an illustration, never a fake photo. The stage is
built so the drawing can later be replaced by real footage frames from the kitchen shoot
([kitchen-video.md](kitchen-video.md)) without changing the chapters.

**Numbers.** No figure is invented. Chapter 4's data line uses the same complete-day totals the hero label already
uses (`previewTotals`); without them the line shows words only.

## Chapters (copy in uz, uzc, ru)

| # | Eyebrow | Title (ru) | Spec line (ru) |
|---|---|---|---|
| 01 | Основа | Крупы, а не наполнитель | Бурый рис · булгур · киноа |
| 02 | Белок | Белок на каждый приём пищи | Курица · говядина · рыба · взвешено до грамма |
| 03 | Овощи | Цвет, клетчатка, свежесть | Сезонные овощи · зелень · приготовлено сегодня |
| 04 | Упаковка | Закрыто и подписано | `1800 ккал · Б 38 · Ж 17 · У 54` (real totals) or «Состав · ккал · БЖУ на каждой этикетке» |

Each chapter has two short sentences of body text in the brand voice (calm, no promises). Final copy lives in the
code; uz and uzc are translations of ru.

## Architecture

| Piece | Where |
|---|---|
| Section (server component): heading, chapters, stage | new `src/components/RationAnatomy.tsx` |
| Ration drawing, one `<g>` per layer with a class per layer | new `src/components/RationDrawing.tsx` (inline SVG, `aria-hidden`) |
| Copy | new `src/i18n/anatomy.ts` (`Record<Locale, AnatomyCopy>`), kept out of `ru.ts`/`uz.ts`/`uzc.ts` so it does not collide with other work in those files |
| Scroll motion | `src/app/globals.css`, new "Ration anatomy" block |
| Placement | `src/app/[locale]/page.tsx`: between the hero and "How it works" |
| Tests | `e2e/layout.spec.ts`: no horizontal overflow, the section renders four chapters, h2 present |

No routes, server actions, data model or dependencies. No migrations.

### Motion (CSS only, no JavaScript)

- The section is tall (about 4 × 100svh on desktop). Inside, a `position: sticky` stage holds the drawing at
  the centre; chapters scroll past on alternating sides (desktop) or over the lower half of the stage (phones).
- A named `view-timeline` on the section drives every layer with `animation-timeline` + `animation-range`, so
  layer N arrives while chapter N is on screen: it travels in from up to 48 px away (the reel's "flying parts",
  kept short), with opacity from 0 inside the keyframe only. The lid closes last and the label drops onto it.
- The progress line is `scale-x` from 0 to 1 on the same timeline.
- Rules from [motion-mobile-ux.md](motion-mobile-ux.md) still hold: hidden states live only in keyframes inside
  `@supports (animation-timeline: view())` and `prefers-reduced-motion: no-preference`; without them the section
  is a normal, fully assembled drawing with the four chapters stacked. Only `transform` and `opacity` animate.
  The section is below the fold, so it never affects LCP.

## Design rules

- Brand tokens only; gold is a line, dot or number on forest, never long text. Ivory body text at ≥ 75% opacity.
- Eyebrows and spec lines use `.label` (tracked sans). Titles in the serif, `text-4xl`/`md:text-5xl`.
- Phones (390 px): the stage is the top ~55svh, sticky; each chapter is a forest-deep card with a hairline border
  that scrolls up under it. No horizontal overflow at any width.
- Chapter numbers `01`–`04` in the serif italic, gold, small.

## Slices

### Slice 1: The anatomy section

Build everything above: `RationDrawing`, `RationAnatomy`, `anatomy.ts`, the CSS block, placement on the home
page and the layout test. Done when at 1440 and 390 the layers assemble one per chapter while scrolling, the
progress line fills, reduced motion shows the finished drawing with stacked chapters, and the gate passes.

### Slice 2: Editorial hero touches

Bring the reel's hero details to the existing hero without changing its layout or copy: a faint gold dot field and
a low radial glow on the forest ground (same treatment as the section, so the two read as one), the outlined
button gets tracked caps (`.label` sizing) and a hairline ivory border, and a small "scroll" cue under the pillars
that points to the anatomy. Done when the hero matches the section's ground and nothing about LCP or the CTA bar
changes.

## Risks and open questions

- Real footage would look closer to the reel than line art. If Jasurbek wants a filmed or generated sequence
  instead, the stage swaps the SVG for frames; generated food imagery would need his explicit brand decision.
- Another thread edits the customer site in parallel; this work keeps to new files plus small, local edits to
  `page.tsx`, `globals.css` and `e2e/layout.spec.ts`.
