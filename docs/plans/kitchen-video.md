# Kitchen video on the home page

Status: planned, blocked on footage (slice 0).

## Goal and user flow

Show a visitor, within the first screen or two, that TAOMIQ food is cooked, weighed and packed by real
people in a real kitchen. A short silent loop does this faster than text and fits the "calm premium" rule
in `docs/04-website-spec.md` (no pop-ups, no flashing banners) as long as it is slow and has no overlays.

- **Desktop / tablet (md and up):** the loop plays inside the circle on the right of the home hero, where the
  TQ monogram is now. Nothing to click.
- **Phones:** the hero stays text-only (the headline is the LCP element and must stay that way). The loop
  appears lower, in a new "Kitchen" section between Programs and Today's menu, and starts only when it
  scrolls into view.
- **Reduced motion, data saver, or the video fails:** the poster still shows; the page looks finished.

Not a GIF: the same clip as a GIF is several times heavier and limited to 256 colours.

## What the reference brands do

Checked on 2026-11-23: CookUnity runs many small muted looping vertical clips with no controls;
Trifecta and Grow Food use photos only on the home page. None uses a GIF. One calm loop is enough for us.

## Slice 0: the shoot (owner: Jasurbek, not an agent)

Combine with the dish photo shoot that `docs/07-roadmap.md` already lists as a launch dependency.
Brand rule from `docs/01-brand-foundation.md`: real dishes, real portions, no stock.

**Shot list** (each shot 5–6 s held steady, so 3 s can be cut from the middle):

| # | Shot | Why |
|---|---|---|
| 1 | Top-down: hands plating a menu dish into the TAOMIQ container | The core "cooked by people" frame |
| 2 | Close-up: finishing touch (sauce, herbs, a slice of lemon) | Appetite |
| 3 | A portion on the kitchen scale, the number readable | Backs the verified kcal promise |
| 4 | Lid sealed, label with kcal and Б/Ж/У applied | Matches the label data on the site |
| 5 | The full day set lined up, then placed in the branded bag | Shows what arrives |
| 6 | Optional: bag handed over at a door | Delivery; skip if it looks staged |

**Rules for whoever films:**

- Tripod or slider, no handheld shake, no zooms, no fast cuts. Slow is on-brand.
- Horizontal, 4K, 50 or 60 fps, with the subject in the centre third so one take can be cropped to both a
  square (hero) and a 4:5 vertical (phones).
- Soft daylight or diffused light; clean steel surfaces; gloves, uniform, hair covered.
- Hands only, no faces, unless the person signs a consent. This keeps personal data out of it.
- Only dishes from the real menu in the real packaging with the approved logo.
- No text, logos or music burned in. Sound is not used.
- First and last shot should look alike (same surface, same light) so the loop does not jump.

**Hand-over:** raw files go in a folder outside git (for example `~/Desktop/taomiq-media/`); they are never
committed.

## Architecture

- **Files:** encoded clips and posters live in `public/video/` and are served as static files by Vercel.
  They are small and versioned with the code, so Supabase Storage (used for dish photos) is not needed.
  - `kitchen-square.webm` + `.mp4`, 720×720, 9–12 s, target ≤ 900 KB each
  - `kitchen-portrait.webm` + `.mp4`, 720×900, same cut, target ≤ 1.2 MB each
  - `kitchen-square.avif` / `kitchen-portrait.avif` posters (first frame), ≤ 40 KB each, plus `.jpg` fallback
- **Encoding:** `scripts/encode-video.mjs`, a thin wrapper around `ffmpeg` (crop, scale, strip audio,
  VP9 WebM + H.264 MP4 with `faststart`, poster frame). Run by hand when footage changes; not part of the build.
- **Component:** `src/components/KitchenLoop.tsx` (client component).
  - `<video muted loop playsInline preload="none" poster=…>` with two `<source>` elements, WebM first.
  - No `autoplay` attribute. An IntersectionObserver calls `play()` when at least half is visible and
    `pause()` when it leaves, the same pattern as `InViewGrow.tsx`.
  - Does not play when `prefers-reduced-motion: reduce` or `navigator.connection.saveData` is set.
  - `aria-hidden` and no controls: it is decoration. The meaning is carried by the section text.
  - Fixed aspect ratio box so there is no layout shift.
- **Home page** (`src/app/[locale]/page.tsx`): the hero's right column renders `KitchenLoop` (square) inside
  the existing double gold ring, clipped to a circle. The new Kitchen section renders the portrait cut on
  phones and is where spec section 9 ("Kitchen and team") will later grow.
- **Before coding:** read the relevant guides in `node_modules/next/dist/docs/` (static assets, client
  components) as `AGENTS.md` requires.

## Data model

None. No tables, no migration.

## Design rules

- Hero circle: same 288 px outer ring as now, video clipped to the inner 224 px circle, `border-gold/70`.
  The monogram stays as the fallback if the files are missing.
- Kitchen section: ivory background, serif heading, one short paragraph, clip with `rounded-3xl`,
  `.reveal` on scroll like the other sections.
- States: poster while loading; poster forever on error, reduced motion or data saver. No spinner.
- Locales: heading and paragraph in `src/i18n/uz.ts` and `ru.ts` (and the Cyrillic Uzbek dictionary if
  `docs/plans/third-locale-uzbek-cyrillic.md` has shipped by then). No text inside the video.
- Budgets from `docs/06-seo-marketing.md` hold: LCP < 2.5 s and CLS < 0.1 on 4G Android. The video must
  never be the LCP element on phones.

## Slices

0. **Shoot and hand over footage.** Owner: Jasurbek. Everything below waits for this.
1. **Encode script, `KitchenLoop`, hero placement (md and up).** Ships the square clip in the hero circle.
   Phones unchanged.
2. **Kitchen section with the portrait clip, uz/ru copy.** Visible on all sizes; on desktop it can reuse
   the portrait clip beside the text.
3. **Optional, later:** short per-dish clips on program pages in the CookUnity style. Decide after
   seeing how slices 1–2 affect speed and orders.

Review: not required by the rules (no payments, auth, data). Shipper runs the normal gate. After slice 1,
`operator` checks the live page weight and LCP on `taomiq.uz`.

## Risks and open questions

- **Who films, and when?** A phone on a tripod is enough for a 720 px loop if the light is good.
- **Is the packaging final?** Filming before the approved containers and labels exist means reshooting.
- **Faces or hands only?** Hands only is the default above.
- **Weight on local mobile networks.** If the portrait clip cannot get under about 1.2 MB without visible
  artefacts, shorten it to 6–8 s before lowering quality.
- **`ffmpeg`** must be installed on the machine that runs the encode script.
