# Plan · Languages become Uzbek (Latin), Russian, English

Status: requested by the owner, 13 Dec 2026 ("Keep only uz ru eng, and apply this everywhere"). Supersedes [third-locale-uzbek-cyrillic.md](third-locale-uzbek-cyrillic.md): Uzbek Cyrillic (`uzc`) is removed from the site and the back office, English (`en`) takes its place.

## Goal

The public site (taomiq.uz) and the back office (admin.taomiq.uz) offer exactly three languages, in this switch order: `Oʻz` · `Рус` · `Eng`. Every user-facing text exists in all three. Old Cyrillic links keep working by redirecting. Telegram group messages stay Russian only (unchanged).

## Locale model

| Code | Language | `<html lang>` / hreflang | OG locale | Switch label | Full name |
|---|---|---|---|---|---|
| `uz` (default) | Uzbek, Latin | `uz-Latn` | `uz_UZ` | `Oʻz` | `Oʻzbekcha` |
| `ru` | Russian | `ru` | `ru_UZ` | `Рус` | `Русский` |
| `en` | English | `en` | `en_US` | `Eng` | `English` |

- `src/i18n/config.ts`: `locales = ["uz", "ru", "en"]`. Everything derives from it (static params, sitemap, hreflang, switch, proxy). `x-default` stays `uz`. `localeNameRu.en = "английский"`, `localeNameEn.en = "English"`.
- `plural()`: English needs its own rule (1 → singular, else plural). Callers pass forms from the dictionary; make English work (e.g. forms `["day","days","days"]` with an `en` branch, or a locale-aware helper). Check every caller.
- Proxy: `Accept-Language` `en…` → `en`; `uz…` (any script) → `uz`; `ru…` → `ru`; else `uz`.
- **Redirects:** any public path whose first segment is `uzc` (`/uzc`, `/uzc/...`) → 308 to the same path with `uz` (query kept). Keep this permanently so indexed Cyrillic URLs pass their ranking to Latin pages. Remove `uzc` from sitemap / hreflang / llms.txt (automatic once the array changes).
- Admin: `staff.locale` may still hold `uzc` in old rows (none today); read it as `uz`. The `admin_locale` cookie likewise. The switch offers uz/ru/en; the server action accepts only those three.

## Texts

- `src/i18n/en.ts` (site) and `src/i18n/admin/en.ts` (admin), typed `Dictionary` / `AdminDictionary`, translated from `ru.ts` (the reference) with `uz.ts` for context. Natural, concise British-neutral English, same tone as the brand docs (calm, premium, plain). Brand/program names stay as they are (`TAOMIQ`, `LIGHT`, `BALANCE`, `PROTEIN`, `Payme`, `Click`, `Telegram`). Currency is written `sum` (as locals do in English, e.g. "215 000 sum"). Units `kcal`, `g`.
- Delete `src/i18n/uzc.ts`, `src/i18n/admin/uzc.ts`. Every other `Record<Locale, …>` with copy (anatomy, goal pages, SEO, allergens, ingredient icons, direct answers, structured data, …) gets an `en` entry; the compiler finds them.
- `src/lib/translit.ts`, `scripts/check-translit.mjs` and `CyrillicField.tsx` go away if nothing else needs them (search folding may — keep what search uses).

## Database content

Migration `0043_english_locale.sql` (additive; widening checks only, no row changes):

- `programs.tagline_en`, `programs.description_en`, `dishes.name_en`, `dishes.ingredients_en`, `ingredients.name_en`, `ingredient_categories.name_en`: `text not null default ''`, with the same length checks and the same column `grant insert/update` as their `_uzc` siblings. Do **not** drop the `_uzc` columns (destructive; left unused).
- Widen checks to include `'en'` (keep `'uzc'` accepted so no row can become invalid): `orders.locale`, `staff.locale`, the `telegram_owner_locale` setting check, and `submit_order(...)` (re-create the latest version from the newest migration that defines it, only the locale list changes, re-state revoke/grant).
- Migration `0044_english_content.sql`: fill the new `_en` columns for existing rows, matched by `name_ru` (or program `tagline_ru`), only where the `_en` value is still `''`. Data only, nothing existing is overwritten.

Reading rule (`src/lib/data/localized.ts`): `en` → the `_en` value if non-empty, else the `_ru` value. RPC payloads that carry `name_ru/name_uz/name_uzc` but no `name_en` (purchases analytics, tech cards, cost days) fall back to `name_ru` in English; adding `name_en` to those RPCs is a follow-up.

Back office forms (programs, dishes, ingredients, categories): the Cyrillic field becomes a plain English field (`*_en`), optional. Server actions read/validate `*_en` with the same limits; `*_uzc` is no longer written.

## Slices (built in parallel, shipped together)

1. Site dictionary `src/i18n/en.ts`.
2. Admin dictionary `src/i18n/admin/en.ts`.
3. Plumbing: config, proxy + redirects, dictionaries index, every `Record<Locale>` copy, `localized()`, forms/actions/queries/types/demo data, print `lang=`, migration 0043, e2e specs and mock, docs (04-website-spec §12, 08-open-questions #9).
4. Content migration 0044.

Gate: build, tsc, lint, e2e. Reviewer: slice 3 + migrations (RLS grants, `submit_order`).
