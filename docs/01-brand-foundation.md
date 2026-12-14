# 01 · Brand foundation (from Brandbook v1.0)

Source: `TAOMIQ_Brandbook_Modern_Premium.pdf` (12 pages, Tashkent 2026). This file is the website-facing summary: everything the site must obey.

## Essence

- **Name:** TAOMIQ = TAOM (food) + IQ (intelligence). Always written as one word.
- **Tagline:** «Умное питание. Каждый день.» / Premium Daily Nutrition
- **Mission:** make balanced eating tasty, aesthetic and convenient — no daily shopping, cooking or counting.
- **Four pillars:** Вкус (restaurant quality, variety) · Баланс (clear composition, kcal, БЖУ) · Забота (convenient service, reliable delivery) · Доверие (transparency, stable quality).
- **Handle:** @TAOM_IQ (Instagram). Domain: taomiq.uz.

## Logo rules

| Context | TAOM | IQ |
|---|---|---|
| Dark background | Ivory Cream `#F6F1E8` | Champagne Gold `#C7A86B` |
| Light background | Deep Forest `#183C34` | Champagne Gold `#C7A86B` |

- Monogram **TQ** in a thin gold circle: favicon, app icon, Instagram avatar, seals.
- Never stretch or change proportions. Use the simplified TQ at small sizes.
- Gold is an accent, never the colour of long text.
- A vector original (SVG) is still needed — the brandbook only contains a raster sketch. **Blocker for the site header/favicon/OG images.**

## Colour tokens

| Token | Hex | Role |
|---|---|---|
| `forest` | `#183C34` | Primary background, primary buttons on light |
| `ivory` | `#F6F1E8` | Light base background |
| `gold` | `#C7A86B` | Accent (IQ, key numbers, dividers, focus) |
| `sage` | `#A8B8A3` | Secondary surfaces, tags, borders |
| `graphite` | `#2D2D2A` | Body text |

Contrast notes for the web (WCAG):
- Ivory on Forest ≈ 11:1 and Graphite on Ivory ≈ 12:1 — both safe for body text.
- Gold on Forest ≈ 5:1 — fine for headings/labels. **Gold on Ivory ≈ 2.2:1 — fails for text**; on light backgrounds use gold only for decoration, never for readable text or button labels.

## Product surfaces (site and back office, 14 December 2026)

The brand colours above are accents. The screens of taomiq.uz and admin.taomiq.uz sit on a warm neutral family
derived from them: an ivory-leaning cream page, sand insets, brown-tinted greys and graphite text in light, a warm
charcoal in dark (not neutral black). The source of truth is `src/app/globals.css` (`:root`, `:root[data-theme="dark"]`,
`.admin` and its dark override); `node scripts/check-contrast.mjs` reads the values from there and fails under 4.5:1
for text or 3:1 for marks and controls. Plan: `docs/plans/warm-wide-motion.md`, slice 1.

| Role | Back office token | Site token | Light | Dark |
|---|---|---|---|---|
| Page | `--adm-page` | `--background` | `#F7F3EC` | `#13110F` |
| Panel / card | `--adm-surface` | `--card` | `#FFFFFF` (site `#FFFDFA`) | `#1C1916` |
| Inset / panel | `--adm-surface-muted` | `--secondary`, `--muted` | `#F1EBE2` | `#221E1A` |
| Hovered row | `--adm-hover` | `--accent` | `#ECE5DA` | `#2A2520` |
| Hairline | `--adm-border` | `--border` | `#E7DFD3` | `#352E28` |
| Field border | | `--input` | `#D5CDBF` | `#4A4139` |
| Text | `--adm-text` | `--foreground` | `#22201C` | `#F4EFE8` |
| Secondary text | `--adm-text-muted` | `--muted-foreground` | `#68625A` | `#ACA296` |
| Filled control | `--adm-accent` | `--primary` | forest `#183C34` | ivory `#F6F1E8` |
| Its hover | `--adm-accent-hover` | `--primary-hover` | `#23493F` | `#E9E1D3` |
| Label on it | `--adm-on-accent` | `--primary-foreground` | ivory `#F6F1E8` (site `#FBF8F2`) | forest `#183C34` |
| Selected marker, links | `--adm-accent-ink` | (`--warm-ink`) | `#A63C0B` | `#F5A673` |
| Selected surface | `--adm-accent-tint` | | `#FBE9DC` | `#3A2416` |
| Focus ring | `--adm-ring` | `--ring` | `#A63C0B` (site forest) | `#F5A673` (site `#D9D0C4`) |
| Chosen option (site) | | `--selected` / `--on-selected` | forest / `#FBF8F2` | `#F4EFE8` / `#13110F` |
| Logo TAOM, TQ | `--adm-brand-ink` | `--brand-ink` | forest | ivory |
| Success ink | `--adm-positive` | `--success` | `#1B744E` | `#4CC38A` |

Status inks other than success, the macro colours, `--warm*` and gold keep the values in
`docs/plans/color-palette-theming.md`. Shadows are warm brown in light (`rgb(60 40 20 / x)` in the back office,
`rgb(70 52 24 / x)` on the site) and black in dark, a little deeper than before; the scrim behind sheets and dialogs
is `rgb(38 32 22 / 45%)` in light and `rgb(8 6 4 / 62%)` in dark. The browser bar (`theme-color`), the manifest and
the dark first frame (`html[data-theme="dark"]`) use the page colour.

Measured contrast (WCAG 2.x), light / dark:

| Pair | Page | Panel | Inset | Hovered row |
|---|---|---|---|---|
| Text | 14.70 / 16.47 | 16.26 / 15.30 | 13.72 / 14.47 | 13.00 / 13.27 |
| Secondary text | 5.45 / 7.50 | 6.03 / 6.97 | 5.09 / 6.59 | 4.82 / 6.04 |
| Selected marker, links (`--adm-accent-ink`) | 5.80 / 9.49 | 6.42 / 8.82 | 5.42 / 8.34 | 5.13 / 7.65 |
| Success ink | 5.19 / 8.50 | 5.75 / 7.90 | 4.85 / 7.47 | 4.59 / 6.85 |
| Warning ink | 5.83 / 10.12 | 6.45 / 9.40 | 5.44 / 8.89 | 5.15 / 8.15 |
| Danger ink | 5.91 / 9.20 | 6.53 / 8.54 | 5.51 / 8.08 | 5.22 / 7.41 |
| Info ink | 6.44 / 9.39 | 7.12 / 8.72 | 6.01 / 8.25 | 5.69 / 7.56 |
| Gold ink (`--color-gold-ink`) | 5.56 / 9.53 | 6.05 / 8.85 (site card) | 5.19 / 8.37 | |
| Focus ring (mark, 3:1) | 5.80 / 9.49 | 6.42 / 8.82 | | |
| Filled control on page (mark, 3:1) | 10.94 / 16.74 | 12.11 / 15.55 | | |

| Pair | Light | Dark |
|---|---|---|
| Label on the filled control | 10.76 (site 11.42) | 10.76 |
| Label on its hover | 8.90 (site 9.45) | 9.32 |
| Selected marker on the selected surface | 5.44 | 7.33 |
| Text on the selected surface | 13.78 | 12.71 |
| Site text on the card | 16.02 | 15.30 |
| Site secondary text on the card | 5.94 | 6.97 |
| Site chosen option's label on its fill | 11.42 | 16.47 |
| Logo ink on the page | 10.94 | 16.74 |
| New-orders count (forest on gold) | 5.33 | 8.50 |

The success ink was `#1D7A52`; on the new inset and hovered row it measured 4.48 and 4.24:1, so it moved one step
darker to `#1B744E`. The protein macro mark keeps `#1D7A52` (a mark needs 3:1: 4.48 and up).

## Typography

- **Headings:** expressive modern serif. Brandbook illustration uses **Noto Serif Display**; it supports Cyrillic and Latin (needed for RU + UZ-Latin).
- **Body/UI:** **Manrope** or **Inter** (brandbook says "after checking against the previously approved font file" — to confirm). Both cover Cyrillic and Uzbek Latin (oʻ, gʻ).
- Minimal decoration. Data lines such as `TAOMIQ BALANCE / 1800` and `520 ккал · Б 38 · Ж 17 · У 54` are set in the sans with wide letter-spacing.

## Product architecture (programs)

| Program | Purpose | Site audience |
|---|---|---|
| **LIGHT** | Calorie control | Weight loss |
| **BALANCE** | Daily balance | Maintenance, busy professionals |
| **ACTIVE** | Active lifestyle | Fitness |
| **PROTEIN** | High-protein ration | Gym, cutting/recomposition |
| **GAIN** | Mass gain | Bodybuilding, bulking |
| **OFFICE** | Corporate meals | B2B |

- Same logo and packaging for all; only a coloured program tag differs.
- Calorie level is set separately inside each program (e.g. BALANCE / 1800).
- **Brandbook recommendation: launch with 3 programs**, expand after demand is proven.

## Voice

Calm confidence: modern, caring, competent. We explain the benefit; we do not promise miracles.

| Say | Avoid |
|---|---|
| «Питание под ваш ритм жизни» | «Похудей на 10 кг за неделю» |
| «Сбалансированно и вкусно» | «100% лечебное питание» |
| «Прозрачный состав каждого блюда» | «Уникальная волшебная диета» |
| «Больше времени для важного» | Aggressive discounts, loud banners |

Consequences for the site: no countdown timers, no flashing sale banners, no medical claims, no before/after weight promises. Discounts are shown as a quiet duration ladder.

## Imagery

Real photos of real dishes and real portions, calm compositions — **no stock photos**. Menu cards show the actual portion. This makes a food photo shoot a launch dependency.

## Labelling data the site must mirror

Every dish on the site carries the same data as the physical label: dish name, net weight, composition and allergens, kcal and БЖУ, shelf life/storage. Numbers are published only after the technological card is verified.

## Open brand inputs needed before design

1. Vector logo + TQ monogram (SVG).
2. Final body font decision (Manrope vs Inter).
3. Per-program tag colours (brandbook mentions coloured tags but does not define them).
4. Dish photography.
5. Final menu with weights and verified КБЖУ.
