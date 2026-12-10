# Plan · Tap feedback

Status: planned 10 Dec 2026. Follows [motion-mobile-ux.md](motion-mobile-ux.md) (press states, slice 1) and [premium-polish.md](premium-polish.md) (hover layer). Requested by the owner: "tapping on the buttons is very bad", improve every tap with motion, a shake and vibration where fitting, then a full QA pass.

## What is wrong today (measured on taomiq.uz, Pixel 7 profile, 10 Dec)

| # | Finding | Evidence |
|---|---|---|
| 1 | **A tapped menu chip does nothing visible for 0.6–1.0 s.** Program, calorie and allergen chips on `/menu` are plain `<Link>`s to a per-request page. The chip only turns selected when the server answers. Only the day circles have a pending ring (`PendingRing` in `DayPicker.tsx`) | Tap BALANCE: selected colour arrives after 978 ms; PROTEIN 654 ms; 2500 kcal 650 ms. Slower on a phone in Tashkent |
| 2 | The same holds for every other link to a dynamic page (header nav, cards, call-to-action links, admin nav and tabs): nothing says "got it" until the new page paints | No global navigation indicator exists |
| 3 | **The press itself is nearly invisible on a quick tap.** `:active` lasts about 60–90 ms on a tap and the press takes 100 ms to scale to 0.97, so it reverses before it is seen | `globals.css` "Press feedback": 100 ms in, 150 ms out, 3 % |
| 4 | Many tappable things have no press state at all: header and footer links, locale pills, theme toggle, account link, breadcrumbs, FAQ rows, text links, most admin table links | Only `.btn`, `.press`, `.press-wide`, `.lift`, radio cards, `.adm-btn`, `.adm-row`, `.adm-nav-row`, `.adm-card-link` respond |
| 5 | An invalid submit changes a border colour and adds a line of text; easy to miss on a phone | motion plan chose "one 4 px nudge"; the owner now asks for a shake |
| 6 | No haptics anywhere | `navigator.vibrate` is unused |

## Goal

Every tap answers within one frame, on the element that was tapped, and anything slower than about 150 ms shows that it is working. Calm, not playful: short, small, no loops, no colour flashes, all of it off under `prefers-reduced-motion: reduce`.

## Architecture

No new dependencies, no routes, no data model, no migrations. One stylesheet block and one small client component mounted in both root layouts, so every page (public and back office) is covered without editing each screen.

| Piece | Where |
|---|---|
| Press layer v2, generic press for plain links and buttons, pending looks, shake keyframes | `src/app/globals.css` ("Press feedback" block), `src/app/admin/admin.css` |
| `TapFeedback` client component: navigation-pending marker, haptics, shake on invalid, iOS `:active` enabler | new `src/components/TapFeedback.tsx`, mounted in `src/app/[locale]/layout.tsx` and `src/app/admin/layout.tsx` |
| Haptics and shake helpers (callable from forms) | new `src/lib/feedback.ts` |
| Navigation progress line | inside `TapFeedback` (one fixed 2 px element) |
| Tests | new `e2e/tap-feedback.spec.ts` (phone and desktop projects, demo build) |

### 1. Press layer v2 (CSS)

- **Asymmetric timing**: press in 60 ms, release 300 ms with `--ease-out`. A 70 ms tap now reaches the pressed state and visibly settles back.
- `--press: 0.96`, `--press-wide: 0.98` (still 1 under reduced motion).
- Pressed buttons and chips also shift tone a step, so the press reads where a 4 % scale is hard to see (small pills): filled controls dim slightly, outlined ones take the `--accent` tint. Works in light, dark and inside the forest bands. Under reduced motion the tone step stays (it is not movement) and the scale does not.
- **Generic press** for everything tappable that has no press class: `a`, `button`, `summary`, `[role="button"]`, `[role="tab"]`, `label` wrapping a checkbox or radio. Pressed, it drops to about 60 % opacity in 60 ms and returns in 300 ms. Low specificity (`:where()`), excluded where a richer press already applies (`.btn`, `.press`, `.press-wide`, `.lift`, radio cards, `.adm-*` controls) and never on disabled controls. Text does not move.
- `-webkit-tap-highlight-color: transparent` and `touch-action: manipulation` on all of the above (the grey Android/iOS tap box is replaced by the press state).
- Admin: same timing and depth for `.adm-btn`, `.adm-row`, `.adm-nav-row`, `.adm-card-link`, segmented and tab options (they have no press today because of the travelling marker; give them the tone step only).

### 2. Navigation pending (the main fix)

`TapFeedback` listens once on `document` for `click`. When the target is inside an internal `<a href>` that will navigate in this tab (left button, no modifier keys, no `target`, no `download`, same origin, URL differs from the current one in path or query, not hash-only):

- it sets `data-nav-pending` on that anchor at once;
- it starts the progress line after a 120 ms delay (fast navigations never show it);
- when `usePathname()` or `useSearchParams()` changes, or after a 10 s safety timeout, it removes the attribute and finishes the line.

CSS for `[data-nav-pending]`:

- **Chips** (`.press` chips with a selected style, admin tabs and segmented options): the tapped chip takes the selected look immediately and the previously selected sibling drops it (`:has([data-nav-pending])` on the group), so the choice moves under the finger and the content follows. Add a `data-chip-group` attribute on the three chip rows of `/menu`, the level tabs on the program page and any similar link group found in the audit, plus a `data-selected` (or existing `aria-current`) hook so CSS does not depend on Tailwind colour classes.
- **Buttons that are links** (`a.btn`, `a.adm-btn`): the label dims to 70 % and the control keeps its size. No spinner swap (the link's width must not change).
- **Cards and rows** (`.lift`, `.adm-row`, `.adm-card-link`): stay at the pressed tone until the page changes.
- **Plain links**: stay at the pressed opacity.

Progress line: fixed, top, 2 px, `--foreground` on the public site (gold inside nothing; one colour), `--adm-accent`-equivalent in admin. It grows to about 80 % with a decelerating curve and completes and fades on arrival. `pointer-events: none`, `aria-hidden`, `view-transition-name` of its own so page cross-fades do not snapshot it. Under reduced motion it appears as a static full-width line and disappears.

`useSearchParams` needs a Suspense boundary; read `node_modules/next/dist/docs/` (use-search-params, link, view-transitions) before writing. The component renders nothing on the server.

The day circles keep their `PendingRing`. Do not double up there.

### 3. Shake on an invalid submit

- One keyframe: 5 px, three damped swings, 360 ms, plays once, `translate` only. Class `.shake` (removed on `animationend`). Not defined under reduced motion.
- `TapFeedback` arms on any `submit` event (capture) and on a native `invalid` event. While armed (until the next `input` / `keydown`, at most 15 s) a `MutationObserver` on `aria-invalid` (attribute filter, subtree) shakes the first field that turns `aria-invalid="true"` in that frame, and fires the error haptic once. Live validation while typing never shakes.
- Forms that report only a form-level message (no `aria-invalid`): call `shake(element)` from `src/lib/feedback.ts` on the submit button or message when the error state arrives. Audit every form listed below and make sure one of the two paths fires.
- The order form's existing 4 px nudge is replaced by this shake (one mechanism).

### 4. Haptics (Android; iOS has no web vibration)

`haptic(kind)` in `src/lib/feedback.ts`: no-op without `navigator.vibrate`, under reduced motion, or on a fine pointer.

| Kind | Pattern | When |
|---|---|---|
| `tap` | 8 ms | a selection that changes state: chips, day circles, radio cards, steppers, toggles, the phone call-to-action bar and primary `.btn` / `.adm-btn-primary` |
| `success` | 12, 50, 18 | order sent, form saved |
| `error` | 30, 40, 30 | invalid submit (with the shake) |

Fired from the same document `click` listener by matching the element (a `data-haptic` attribute overrides; `data-haptic="off"` silences). Plain text links, nav links and scrolling do not vibrate. Success is called explicitly from the order form and the account forms.

### 5. Audit list (every tappable; builder checks each one and ticks it in the status table)

Public: header (logo, nav links, locale pills, theme toggle, account link, order button), phone menu button and sheet rows, phone call-to-action bar, breadcrumbs, footer links; home (hero buttons, program cards, anatomy cue, FAQ rows, closing band); `/menu` (program, calorie and allergen chips, clear link, ingredient strip, day circles, dish cards and the dish sheet's close, previous / next day); `/programs/[slug]` (level tabs, price table buttons, ingredient cards); `/prices`; `/delivery`; `/faq`; `/goals/[goal]`; `/quiz` (options, back, result buttons); `/calculator` (segments, sliders, steppers, mini bar); `/order` (radio cards, day picker, steps, location share, submit, Turnstile); `/login`; `/account` (forms, pause sheet, sign out); 404.

Admin (`admin.localhost`): login and setup, sidebar rows and the compact rail, language and theme switches, tabs and segmented switches, period / day / month switchers, table rows and row links, every form's submit (pending state present, width fixed), confirm dialogs, count steppers, search field, print buttons.

For each: press state visible on a 70 ms tap, pending shown if the result takes longer than 150 ms, 44 px target on phones (public) and at least 36 px in admin, disabled controls do not respond.

## Design rules

- Brand tokens only; nothing new in colour. Motion uses the existing `--motion-*` and `--ease-*` tokens plus the two press timings above.
- Only `scale`, `translate`, `opacity` and colours change. Nothing resizes or moves a neighbour.
- Everything is gated: scale and shake under `prefers-reduced-motion: no-preference`; haptics off under reduce.
- No copy changes expected. If a label is needed (for example a pending `aria-label`), it goes in `uz.ts`, `uzc.ts` and `ru.ts`.
- Do not break: the view transitions on `/menu`, the `PendingRing`, the marker slide in admin tabs, LCP rules, the layout smoke tests.

## Slices

### Slice 1: Press layer v2, navigation pending, shake, haptics

Everything in Architecture 1–4, applied across the audit list, plus `e2e/tap-feedback.spec.ts`:

- on `/ru/menu` with the route delayed 800 ms, a tapped program chip shows the selected look within 100 ms and the old one loses it; `data-nav-pending` is gone after arrival; the progress line appears and leaves;
- a `.btn` under a held press has `scale` 0.96; under `reducedMotion: "reduce"` it stays 1;
- submitting the order form empty adds `.shake` to the first invalid field and calls `navigator.vibrate` (stubbed) with the error pattern; with reduced motion neither happens;
- tapping a chip calls `navigator.vibrate(8)` on the phone project and not on desktop;
- no tappable element on `/ru`, `/ru/menu`, `/ru/order` at 390 px is smaller than 44 px in its tap dimension (list the exceptions inline with a reason, for example inline text links in paragraphs).

Done when the gate passes and the menu chip responds within a frame on a throttled connection.

### Slice 2: QA and design review pass

A Playwright sweep (script in `scripts/qa-sweep.mjs`, not part of the gate): every public route × `uz`, `ru`, `uzc` × light, dark × 390, 1440, and the main admin screens on the account build. Per page: console errors, failed requests, horizontal overflow, h1 under the header, broken images, tap targets under 44 px, tappables without a press style, a screenshot. Findings go into the table below; real bugs are fixed in the same slice, each with a test where one is cheap.

## Risks

- **`data-nav-pending` stuck** if a click is cancelled by the app after our listener (React runs before document listeners, so `defaultPrevented` is always true for `<Link>` and cannot tell). Mitigated by the URL-differs check, the 10 s timeout and clearing on `pageshow` / `popstate`.
- **Optimistic chip look and view transitions**: the chip's colour change must not be captured as a stale snapshot. Check the day-glide and day-fade transitions still play.
- **Haptic fatigue**: 8 ms is the floor of what Android motors render; limited to state-changing taps. Easy to turn off: one constant in `feedback.ts`.
- **iOS**: no vibration API. The press, pending and shake layers carry the feedback there. Real-device check on iOS Safari and the Telegram in-app browser is still owed (also open in motion-mobile-ux).

## Status

| Slice | State |
|---|---|
| 1 Press, pending, shake, haptics | built 10 Dec, gate green locally, not yet reviewed or shipped |
| 2 QA and design review | Done 10 Dec 2026: sweep written (`scripts/qa-sweep.mjs`), findings below |

### Slice 1: what was decided where the plan was open

- **Tone step**: filled controls dim to 86 % opacity (`--press-tone`), which reads on any fill, in both themes and on the forest bands; outlined ones take `--accent`. The generic press is 60 % opacity (`--press-dim`).
- **Chips** are one class now (`.chip`, colours from `--chip-line` / `--chip-fill` / `--chip-ink`, selected by `data-selected`), so the optimistic look needs no Tailwind colour class. Groups: `data-chip-group="single"` (program, calories) and `"multi"` (allergens).
- **Link buttons** while pending dim as a whole to 70 % (label and fill together; the size does not change).
- **Admin tabs and segmented options** get ink text only, on press and while pending; the marker still slides on arrival, the old option is not muted (anything more would fight `MarkerMotion`). The selected option has no press step: tapping it does nothing.
- **Day circles** opt out of both the marker and the line (`data-nav-feedback="own"`): the `PendingRing` is their feedback. They still give the tap pulse. The Excel export link opts out too (`data-nav-feedback="off"`): it is a file, there is no arrival.
- **Cards with a stretched link or button** (`.card-action`: program cards, dish cards) now press as a card; before, the guard against inner links stopped them from ever pressing.
- **Shake**: besides `aria-invalid`, the observer also shakes a `role="alert"` message that appears or changes after a submit, which covers the forms that report one form-level message (back office, login, pause sheet) without a call in each. A repeat submit of an unchanged invalid form outside the order form changes nothing in the page and so does not shake again.
- **Haptics**: also needs a user activation first (Chrome logs an intervention otherwise). Success is called from the order form and the account forms only; the back office gives the tap and the error pulse.
- **Tap targets in the back office**: read as "44 px under a finger (the kit's rule), mouse sizes unchanged". Fixed under `pointer: coarse`: the sign-in language pills (also 36 px with a mouse), the "how it is counted" help buttons, "fill from Latin", the Telegram switches. Left as they are: the kit's 28 to 34 px controls with a mouse (sidebar child rows 28 px, help buttons 28 px), rows of 40 to 41 px on a phone, links inside running text.

### Slice 1: audit

Checked by forcing `:active` on every tappable and its ancestors through the DevTools protocol (public pages in `ru`, both themes, 390 and 1440 px, on the demo build; 22 back-office screens, `/login` and `/account` on the mock build, 390 and 1440 px) and by reading the code for the rest.

| Area | Press | Pending | Target | Note |
|---|---|---|---|---|
| Header, phone sheet, call-to-action bar, breadcrumbs, footer | yes | yes | 44 px | |
| Home, `/prices`, `/delivery`, `/faq`, `/goals/[goal]`, `/programs`, 404 | yes | yes | 44 px | FAQ rows: generic press, no haptic |
| `/menu` chips, clear link, ingredient strip, dish cards and sheet, previous / next day | yes | yes, optimistic on chips | 44 px | |
| `/menu` and order day circles | yes | own ring | 44 px | no document marker or line by design |
| `/programs/[slug]` level tabs, price buttons, ingredient cards | yes | n/a (tabs are buttons) | 44 px | |
| `/quiz`, `/calculator` | yes | yes | 44 px | steppers give the tap pulse |
| `/order` radio cards, steps, location share, submit | yes | button's own pending | 44 px | shake and error pulse on an invalid step or submit; success pulse when sent |
| `/login`, `/account` forms, pause sheet, sign out | yes | button's own pending | 44 px | checked on the mock build; shake through the message |
| Back office: sign-in, setup | yes | yes | 44 px under a finger | |
| Back office: sidebar, rail, language and theme switches, tabs, segmented, period switchers | yes (tone) | yes (ink text, then the marker) | 44 px under a finger | selected option: no press |
| Back office: table rows and links, form submits, confirm dialogs, steppers, search, print | yes | rows and link buttons yes; submits keep their own | 44 px under a finger | payment-method cards in the purchase form had no press: fixed |

Not covered: a real iPhone (Safari, Telegram in-app browser) and a real Android motor; Turnstile (off in both test builds; it is the provider's iframe); back-office dialogs and sheets that open only after a click (their buttons are kit buttons, not pressed one by one); `uz` and `uzc` (same components, slice 2 sweeps them).

## QA findings

Sweep of 10 Dec 2026 with `scripts/qa-sweep.mjs`: 344 page loads. Public site on the demo build (19 routes × uz, ru, uzc × light, dark × 390, 1440 = 228), the signed-in account and login on the mock build (24), 22 back-office screens plus the admin login (92). Baseline before the change: the live site, ru only (76).

| # | Where | Finding | Result |
|---|---|---|---|
| 1 | Live site, `/menu` | A tapped chip showed no change for 0.6–1.0 s | Fixed in slice 1: on a route slowed by 900 ms the tapped chip is selected and the old one cleared within 300 ms (first sample), the line shows, the phone pulses 8 ms |
| 2 | Live site, every page | 20 or more links per page with no press state (header, footer, nav) | Fixed: none left on the public site |
| 3 | Order form | An empty address only turned the border red | Fixed: the field shakes once, error pulse 30-40-30 |
| 4 | All 344 loads | Console errors, failed requests, horizontal overflow, h1 under the header, broken images, clipped labels | None. `/login` is a 404 on the demo build by design (sign-in is off there) and fine on the mock build |
| 5 | Public, 390 px | Tap targets under 44 px | None |
| 6 | Back office on a phone | Under 44 px: date and month inputs 34 px (`min-h-[34px]`), ingredient rows 41 px, the menu's level link 40 px, tech-card and program checkboxes 13–16 px, one inline link in Finance 23 px | Open. Left alone: it changes the density of the back office, which is the owner's call |
| 7 | Back office | The selected tab or segmented option has no press step | By design (it is already on; the marker slides on arrival) |

Not covered: a real iPhone (Safari, the Telegram and Instagram in-app browsers) and a real Android motor; vibration is checked through a stub.
