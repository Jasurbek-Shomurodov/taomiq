# Plan · TAOMIQ Scan: native iOS and Android app

Status: **research done, plan drafted 25 Nov 2026, waiting for the owner's answers to the open
questions at the end.** Replaces the 23 Nov draft (web page / Telegram Mini App). The stack is the
owner's decision: Kotlin Multiplatform for shared logic, SwiftUI on iOS, Jetpack Compose on Android,
inside this repository under `mobile/`.

## 1. Goal

A calorie and fitness app for Uzbekistan in uz (Latin), uz (Cyrillic) and ru:

- Photograph a meal → calories and protein / fat / carbs in a few seconds, corrected in one or two
  taps.
- A food diary with a daily target, water, weight and steps.
- Recommendations: one useful next step a day, plus a weekly summary.
- Reminders at the person's own meal times, which they can turn off one by one.
- Short home workouts with a timer and animations, and calories burned.
- **TAOMIQ clients get their delivered meals in the diary automatically**, with exact numbers from
  the kitchen's technological cards, and unlimited scans. No competitor can copy this.

The app is also an acquisition channel: after a week of logging it can say "you average 2,400 kcal;
BALANCE 1800 does this for you" and link to the order page.

## 2. What the research says

Four research passes on 25 Nov 2026 (sources in §14). The essentials:

### 2.1 Market facts that shape the plan

| Fact | Consequence |
|---|---|
| **Android has 82% of mobile traffic in Uzbekistan** (Statcounter, Oct 2026; iOS 18%) | Android must not lag. Both apps ship together, Android beta first |
| App Store in Uzbekistan takes **only Visa / Mastercard cards**. Apple Pay arrived 27 Oct 2026; Humo and Uzcard joined it 17 Nov 2026 for two banks, unclear whether they pay App Store subscriptions | Store billing reaches a minority. Keep the free tier generous, price low, test Humo/Uzcard on a real phone |
| Google Play supports paid apps and subscriptions in Uzbekistan, charged in USD | Same as above |
| **Telegram now allows only Stars for digital goods** in bots and Mini Apps (Nov 2026) | A Telegram bot is a free reach channel, not a payment path |
| Local leader **Eda AI**: 4.6★ from 35k ratings, photo scan, ru/en, Uzbek added late | Real local competition exists; it does not have kitchen-exact meals or a strong Uzbek dish base |
| **Osh Tracker** and **Kaloriya** (Telegram): Uzbek dishes in local units (kosa, dona, piyola), 663 dishes in Kaloriya, voice and text in Uzbek | Local units and Uzbek text/voice input are table stakes here |
| **Kalogram** (new iOS app): $3.99 / month, $19.99 / year, Suhoor and Iftar meal slots | Local price anchor; Ramadan matters |
| Global apps (MFP, Yazio, Lifesum, FatSecret, Cal AI) have no Uzbek; MFP's AI features are English only | Language is a real gap |
| Health & Fitness apps keep about **4% of users at day 30** (Braze), 8% (Adjust). Push opt-in median ≈ 50% | Retention is the product. Design reminders, widgets and streaks from day one |
| Accuracy study (Nutrition 2026): photo apps undercount by **250–345 kcal per meal**, mostly missed fat | Never sell precision. Correction and hidden-oil prompts are core features |

### 2.2 How the leaders are built

| App | Home | Scan flow | Money | Lesson |
|---|---|---|---|---|
| **Cal AI** (MFP owns it since Mar 2026) | Date strip, calorie ring, macro rings, score, steps, water, today's log, **floating +** | + opens a grid: photo, barcode, label, voice, manual, saved. Result: dish, kcal, macros, ingredients with portions, **"Fix issue"** free-text correction that re-runs the AI | 28-step quiz → 3-day trial → yearly. 46 paywall placements, 123 A/B tests | Fast logging won the category. Its one-star reviews are about billing after cancelling and inconsistent numbers for the same plate |
| **MacroFactor** | Dashboard + weekly coaching | Photo / photo + text → **"Plate" view**, items matched to **lab-verified database entries first**, AI invents only what is missing; label scanner creates a food from front + label photos | No free tier, $72 / year | Match to a real database first. Weekly target adjustment from weight trend keeps people paying |
| **SnapCalorie** | Meal timeline | Photo, then a **voice note for what the camera can't see** ("fried in a spoon of oil") | 1–3 free photos a day | Hidden fat prompt. Edits only after logging annoyed users |
| **MyFitnessPal** | Today tab (Apr 2026 redesign) | Meal Scan, voice, barcode: all Premium | $80 / year | The redesign buried the diary and cost ~1.7 rating stars. Paywalling the barcode scanner caused lasting anger |
| **Yazio** | Tabs: Diary, Recipes, Fasting, Analysis, Profile | Barcode free, photo PRO | ~$45 / year | Water, weight and activity live on the day screen. Mifflin-St Jeor, default 0.5 kg / week, max 1 kg / week |
| **Lifesum** | Diary + weekly **Life Score** with one next action | Photo, voice, text, barcode; AI-first logging can be switched off | ~$100 / year | One weekly action beats a stream of tips. Billing complaints sank its Trustpilot score |
| **Lose It!** | Log, goals, social | Snap It, Say It | ~$40 / year | Budget recalculates as weight drops; **calorie scheduling** (higher days, lower days) |
| **Calo, Trifecta** (meal delivery) | Subscription-first | Delivered meals pre-logged (Trifecta, single source) | With the plan | Nobody combines delivered meals + full diary + AI scan. That is our slot |

Targets everyone uses: **Mifflin-St Jeor × activity factor ± goal**, pace capped at 1 kg / week,
floors of **1,200 kcal (women) and 1,500 kcal (men)**, warn and suggest a slower pace rather than
silently clamp.

Exercise calories: Yazio, Lifesum, MFP and Lose It! all add them to the budget by default with a
toggle, and dedupe against Apple Health / Health Connect by crediting only burn above the baseline.

### 2.3 What we copy, and what we refuse

Copy:
1. One **+** button with every way to log: photo, text, voice, search, recent, saved meal, barcode,
   label.
2. Result as a **list of items with editable grams / pieces**, plus a "Fix" box in free text that
   re-runs the model, and an explicit **oil and sauce** question for fried and pilaf dishes.
3. **Database first, model second**: the model names dishes and estimates portions; calories come
   from our `foods` table and the kitchen's `dishes`.
4. Diary home with a big remaining-calories ring, meal sections, water, weight, steps on one screen,
   swipe between days.
5. Mifflin-St Jeor, pace limits, floors, recalculation as weight changes; weekly adjustment later.
6. A weekly score with one next action (Lifesum), and a daily recommendation that can name a real
   TAOMIQ dish that fits what is left.
7. Logging streak with freezes; home-screen widget with calories left and a scan button.
8. Short goal quiz → plan summary → soft paywall that can be skipped.

Refuse:
1. No hard paywall after the quiz, no spin-the-wheel discounts, no exit paywalls, no rating prompt
   before the person has used the app. Cancelling is one tap to the store's subscription page,
   explained in uz / ru.
2. Never move a free feature behind the paywall later. Decide the free set now (§8).
3. No edits only after saving. Correction happens on the result screen.
4. No inconsistent numbers for the same TAOMIQ dish: one source of truth.
5. No pushy alerts that can't be turned off; no shaming copy when a streak breaks.
6. No English-only features: every AI path works in uz and ru.
7. Streaks reward logging, never eating less.

## 3. User flow

### 3.1 First launch (about 12 short screens, skippable where it makes sense)

1. Welcome: three slides (scan, diary, workouts), language picker (O'zbekcha / Ўзбекча / Русский).
2. Goal: lose / keep / gain weight, eat healthier, more energy.
3. Sex, birth year, height, weight; goal weight if losing or gaining.
4. Activity level (four plain choices with examples, including physical work at home or on a plot).
5. Pace (for lose / gain): slider with a recommended pace; warns below the floor.
6. Workouts: days per week, minutes, level, limitations (knees, back, none).
7. Meals: usual meal times (pre-filled 08:00 / 13:00 / 19:00), "do you fast in Ramadan?".
8. TAOMIQ client? "I already order TAOMIQ" → sign-in links the orders.
9. Plan summary: daily kcal, protein / fat / carbs, water, steps, workout plan, honest wording
   ("an estimate based on the Mifflin-St Jeor formula").
10. Sign in: Google, Apple (iOS), email code, Telegram (see §5.3). Needed to save the diary.
11. Optional Premium screen with a clear "Continue free" button (only once Premium exists, slice 13).
12. Lands on the diary with a hint pointing at **+**.

Under 16: blocked with a kind message. BMI below 18.5: "lose weight" is not offered.

Notifications and Health access are **not** asked during onboarding. They are asked in context
(§7).

### 3.2 Main navigation (bottom bar)

| Tab | Content |
|---|---|
| **Today** | Date strip with swipe; calories-left ring; protein / fat / carbs bars; meal sections (Breakfast, Lunch, Dinner, Snacks; Suhoor / Iftar in Ramadan mode); water glasses; steps; weight card; today's recommendation; delivered TAOMIQ meals with Eaten / Skipped / Half |
| **Progress** | Weight trend chart, weekly average kcal and protein vs target, streak and best streak, weekly score with one next action |
| **+** (centre) | Sheet: Photo, Text / voice, Search, Recent, Saved meals, Barcode (later), Label (later), Water, Weight, Workout |
| **Workouts** | Today's planned workout, programmes, exercise library, history |
| **Profile** | Goals and plan, reminders, Health sync, units, language, TAOMIQ link and "order a plan", Premium, privacy, delete account, sign out |

### 3.3 Photo scan

1. **+ → Photo**: camera with a capture button, gallery button, flash. The first time only, a tip
   card: shoot from above, the whole plate, a non or a fist in frame helps with size.
2. The photo is shrunk on the phone to about 1024 px, EXIF removed, sent to the server. A skeleton
   result shows within a second; the result arrives in 3–6 s.
3. **Result screen** (nothing is saved yet):
   - Photo thumbnail and the meal it goes into (guessed from the time, changeable).
   - Items, each with name, amount in grams **or** local unit (1 kosa, 2 dona, 1 piyola), kcal,
     protein / fat / carbs, and a mark: **exact** (TAOMIQ dish), **table** (matched our food table),
     **rough** (model's own estimate).
   - Each item: stepper for amount (½ · 1 · 1½ · 2 and grams), swap to another food, delete.
   - **Oil question** for fried, pilaf, lagman, samsa and similar: light / normal / oily.
   - **"Fix" box**: type or say what is wrong ("it was two, not one", "no rice") → the model
     re-runs with the photo and the correction.
   - Add item (search).
   - Total at the bottom, **Save**.
4. Failure states: no food found ("try another photo or type it"); network error (photo kept,
   retry); daily limit reached (explains the limit, offers text entry, which stays unlimited);
   server timeout after 15 s.
5. Sanity rules on the server: any single item above 2,000 kcal or a plate above 3,500 kcal is
   flagged for the person to confirm.

### 3.4 Text and voice entry

"2 ta somsa va choy", "плов, полкосы". The server parses into items and matches them to the
food table exactly as for photos, so the same result screen is used. Voice uses the phone's own
speech-to-text where it supports the language; otherwise the audio goes to the server (open
question 6). Text entry is free and unlimited.

### 3.5 TAOMIQ client day

A signed-in person with an active order sees each delivery day's dishes in the diary already, with
weights and exact values from `dishes` × `menu_items.weight_g`. Each has Eaten / Half / Skipped;
the default is "Eaten" from the evening of that day unless changed (open question 4). Scans are
unlimited while an order is active.

### 3.6 Workouts

1. Programmes generated from onboarding answers: 3–5 days a week, 10–30 minutes, home or
   bodyweight only in v1.
2. Workout screen: looping silent animation, exercise name, big timer or rep target with Done,
   rest screen previewing the next exercise, voice cues in uz / ru (pre-recorded short phrases),
   skip, pause, "too hard" swaps in the easier variant.
3. Finish screen: minutes, calories burned (net METs, §6.4), streak.
4. Calories burned are added to the day's budget by default, toggle in Profile.

## 4. Architecture

```
taomiq/                              (this repository)
├─ src/app/api/mobile/...            ← new API routes the apps call
├─ src/lib/scan/                     ← model calls, matching, limits (server only)
├─ src/app/admin/foods/              ← food table editor for staff
├─ supabase/migrations/              ← one database for web and apps
├─ docs/api/mobile.md                ← the contract: every endpoint's request and response
└─ mobile/                           ← Gradle root
   ├─ shared/                        ← KMP library (no UI)
   │  └─ src/commonMain/kotlin/uz/taomiq/
   │     ├─ core/       api client, errors, dates, units, result types
   │     ├─ auth/       sign-in, session, delete account
   │     ├─ profile/    body data, goals, target calculation
   │     ├─ diary/      entries, day totals, offline cache, sync
   │     ├─ scan/       upload photo or text → items → save
   │     ├─ foods/      search, recent, saved meals
   │     ├─ taomiq/     delivered meals from orders
   │     ├─ workouts/   programmes, sessions, calories
   │     ├─ reminders/  what to remind and when (logic only)
   │     ├─ progress/   weight trend, weekly score, streak
   │     └─ analytics/  event names + one tracker interface
   ├─ androidApp/                    ← Jetpack Compose
   ├─ iosApp/                        ← SwiftUI, uses shared via direct integration
   └─ CLAUDE.md                      ← mobile rules and gate
```

### 4.1 Who talks to what

| Call | Goes to | Why |
|---|---|---|
| Sign-in, session refresh | Supabase Auth directly (supabase-kt) | Same project and accounts as the website |
| Diary, goals, weight, water, workouts, saved meals | Supabase PostgREST directly, protected by RLS | Simple CRUD, owner-only rows |
| Food search | Supabase directly (public `foods`, a search function) | Public data |
| **Photo / text scan** | `POST taomiq.uz/api/mobile/scan` with the user's access token | The AI key stays on the server; limits enforced before the model call |
| TAOMIQ delivered meals | Security-definer function `my_delivered_meals(from, to)` | Joins orders → menu → dishes without exposing those tables |
| Delete account | `POST taomiq.uz/api/mobile/account/delete` | Needs the service role to delete the auth user |
| Push token registration | Supabase directly (`push_devices`) | Owner-only rows |

The apps never hold a service key or an AI key. Only the Supabase publishable key and URL are
built into the apps.

### 4.2 Server: scan endpoint

`POST /api/mobile/scan` (Node runtime, `fra1`):
- Auth: `Authorization: Bearer <supabase access token>`, verified with `getUser`.
- Body: `{ kind: "photo" | "text", image?: base64 JPEG ≤ 1.5 MB, text?: ≤ 500 chars, locale,
  meal?, fix?: { previousItems, note } }`.
- Steps: check and count the daily limit (`scan_usage`, one atomic function) → call the model
  through **Vercel AI Gateway** with structured output (items with `food_key?`, name, amount,
  unit, grams, cooking: light / normal / oily, confidence) → match each item to `foods` by key,
  then by alias, then fuzzy name → compute nutrition from the table; keep the model's own numbers
  only for unmatched items, marked "rough" → sanity rules → return.
- The photo is **never stored**: it goes to the model and is dropped. Only the saved entries remain.
- The model is one string in an environment variable (`SCAN_MODEL`), chosen in slice 0.
- Rate limit per user and per IP besides the daily count; payload size limit; 15 s timeout.

### 4.3 Offline

The diary works offline: entries saved to SQLDelight first, synced when online (each row has a
client-generated UUID, so retries are safe). Scans need a network; the photo waits in a queue and is
sent when the phone is back online, with a visible "waiting" item.

### 4.4 Libraries (versions checked 25 Nov 2026; pin exact versions)

| Area | Choice |
|---|---|
| Language | Kotlin 2.4.21, KMP stable; AGP 9 layout (`shared` library + `androidApp` + `iosApp`) |
| Swift interop | **SKIE 0.10.16** (async, AsyncSequence, exhaustive enums). Kotlin's Swift export is still Alpha: not used |
| Supabase | supabase-kt 3.9.0 via BOM (auth, postgrest, functions); moving to the `supabase` org, expect a coordinate change |
| HTTP | Ktor 3.6.x (OkHttp engine on Android, Darwin on iOS) |
| Offline cache | SQLDelight 2.4.1 |
| DI | Koin 4.2.x |
| Basics | kotlinx-coroutines, -serialization, -datetime |
| Analytics | **PostHog KMP** (EU host, same project as the website, see `analytics.md`); pre-1.0, behind our own interface |
| Push | Local notifications for reminders (no server needed). Remote push (FCM, APNs via FCM) only from slice 9, through KMPNotifier 2.0.x or platform SDKs |
| Health | HealthKit (Swift) and Health Connect (Kotlin) behind one shared interface; HealthKMP 1.7.0 is an option but is a community library |
| Subscriptions | RevenueCat purchases-kmp 4.2.0 (free up to $2,500 monthly revenue) |
| Camera, barcode | CameraX + ML Kit on Android; AVFoundation / PhotosPicker + VisionKit on iOS. Native UI code, not shared |
| Images | Coil 3 (Compose), AsyncImage (SwiftUI) |
| Minimums | Android 8.0 (API 26, supabase-kt's minimum), target the latest API; iOS 17 |

### 4.5 Repository guards (slice 1)

- `vercel.json`: an ignore-build command so a push touching only `mobile/` does not deploy the
  site.
- `.vercelignore`: `mobile/`.
- `.gitignore`: `.gradle/`, `**/build/`, `mobile/local.properties`, `DerivedData/`,
  `*.xcuserstate`, `xcuserdata/`, `.kotlin/`.
- `CLAUDE.md` gate gets a mobile branch: changes in `mobile/` run `./gradlew :shared:allTests
  :androidApp:assembleDebug lint` and `xcodebuild` for the iOS simulator; web changes keep the
  current gate; a change touching both runs both.
- ESLint and `tsconfig` already ignore Kotlin and Swift. Check `eslint.config.mjs` ignores
  `mobile/**` so build outputs are never linted.

### 4.6 CI and releases

- **GitHub Actions on Linux**: shared tests, Android build and lint on every push touching
  `mobile/`. Cheap.
- **Xcode Cloud** for iOS archives and TestFlight (25 hours a month included with the Apple
  developer membership). A `ci_post_clone.sh` installs a JDK for the Gradle step.
- Android uploads to Play internal testing from GitHub Actions (later; manual uploads at first).
- Signing keys and store credentials are entered by the owner only, never by an agent.

## 5. Accounts and sign-in

### 5.1 One account for web and app

The apps use the same Supabase Auth project and `profiles` table as taomiq.uz. Orders already link
to `orders.user_id`, so a client who signs in with the same method sees their delivered meals.

### 5.2 Methods

| Method | iOS | Android | How |
|---|---|---|---|
| Google | Yes | Yes | Native: Google Sign-In (iOS) / Credential Manager (Android) → ID token → `signInWith(IDToken)` |
| Apple | Yes (required by App Store rule 4.8 when Google is offered) | No | `ASAuthorizationAppleIDProvider` → identity token + nonce → `signInWith(IDToken)` |
| Email code | Yes | Yes | Same 6-digit flow as the website |
| Telegram | Yes | Yes | Web OAuth in an in-app browser session (ASWebAuthenticationSession / Custom Tabs), redirect to the app's link, `exchangeCodeForSession`. Needs a spike in slice 4; if it fails, Telegram stays web-only |

Supabase dashboard changes (owner or `operator`): enable Apple provider with the bundle ID, add
the iOS and Android Google client IDs, add the app's redirect URLs.

### 5.3 Delete account

Required by both stores. Profile → Delete account → confirm → server deletes the auth user; every
app table cascades on `auth.users` delete. Orders keep `user_id` set to null, as today.

## 6. Data model

All tables new and additive. Every one has RLS enabled. "Owner" means
`user_id = (select auth.uid())`.

### 6.1 Migrations

**`0017_nutrition_core.sql`**

| Table | Columns | Access |
|---|---|---|
| `foods` | `id uuid pk`, `key text unique` (e.g. `osh_tashkent`), `name_uz`, `name_uzc`, `name_ru`, `aliases text[]` (uz, uzc, ru spellings), `kcal_100`, `protein_100`, `fat_100`, `carbs_100`, `default_portion_g`, `units jsonb` (e.g. `[{"unit":"kosa","g":350},{"unit":"dona","g":90}]`), `oily_factor numeric` (extra fat for "oily"), `category`, `source text` (`kitchen` / `reference` / `label`), `verified bool`, `dish_id uuid null → dishes`, `active`, timestamps | Public read of active rows; staff write (`private.is_staff()`) |
| `nutrition_profiles` | `user_id pk → auth.users on delete cascade`, `sex`, `birth_year`, `height_cm`, `activity_level`, `goal`, `goal_weight_kg`, `pace_kg_week`, `kcal_target`, `protein_g`, `fat_g`, `carbs_g`, `water_ml`, `steps_target`, `count_exercise bool default true`, `meal_times jsonb`, `ramadan_mode bool`, `updated_at` | Owner read / write |
| `diary_entries` | `id uuid pk` (client-made), `user_id`, `eaten_on date`, `meal` (`breakfast`, `lunch`, `dinner`, `snack`, `suhoor`, `iftar`), `source` (`photo`, `text`, `voice`, `search`, `recent`, `saved`, `taomiq`, `barcode`, `label`), `food_id null`, `dish_id null`, `name`, `grams`, `kcal`, `protein`, `fat`, `carbs`, `accuracy` (`exact` / `table` / `rough`), `created_at`, `updated_at`, `deleted_at` (soft delete for sync) | Owner |
| `weight_entries` | `id`, `user_id`, `measured_on date`, `kg numeric(5,1)`, `source` (`manual` / `health`), unique (`user_id`, `measured_on`, `source`) | Owner |
| `water_entries` | `user_id`, `day date`, `ml int`, pk (`user_id`, `day`) | Owner |
| `saved_meals` | `id`, `user_id`, `name`, `items jsonb`, `created_at` | Owner |
| `scan_usage` | `user_id`, `day`, `count`, pk (`user_id`, `day`) | Owner read; written only by `private.take_scan(user, limit)` (security definer, atomic) |

Indexes: `diary_entries (user_id, eaten_on)`, `weight_entries (user_id, measured_on)`,
`foods` trigram index on names and aliases (`pg_trgm`) for search.

**`0018_taomiq_diary_link.sql`**: function `my_delivered_meals(p_from date, p_to date)`, security
definer, returns for the caller's own orders only: date, slot, dish id, names, weight, kcal and
macros. How a calendar date maps to `menu_items.cycle_day` must match what the kitchen day sheet
uses (`kitchen-day-sheet.md`); the builder reads that code first.

**`0019_workouts.sql`**

| Table | Columns | Access |
|---|---|---|
| `exercises` | `id`, `key`, `name_uz/uzc/ru`, `cue_uz/uzc/ru`, `met numeric`, `kind` (`reps` / `time`), `level`, `areas text[]`, `easier_id null`, `media_path`, `active` | Public read; staff write |
| `workout_programs` | `id`, `key`, names, `level`, `minutes`, `days_per_week`, `steps jsonb` (exercise keys, reps or seconds, rest) | Public read; staff write |
| `workout_sessions` | `id` (client-made), `user_id`, `program_id null`, `started_at`, `minutes`, `kcal`, `items jsonb` | Owner |

**`0020_push_and_premium.sql`** (slices 9 and 13): `push_devices` (`id`, `user_id`, `platform`,
`token`, `locale`, `updated_at`; owner), `entitlements` (`user_id`, `product`, `expires_at`,
`source`; owner read, written only by the RevenueCat webhook with the service role).

### 6.2 Privacy and law

- Weight, height, food and activity are health-related personal data. They stay owner-only in
  Supabase Frankfurt, never go to PostHog (only event names and counts do), never into push text,
  never into ads. Apple rule 5.1.3, Google Play user-data policy.
- No photos stored. No face or voice biometrics kept (Uzbek law requires biometrics to stay in the
  country; `05-technical-architecture.md`). Voice audio, if sent to the server, is dropped after
  transcription.
- Privacy page on taomiq.uz gets a section for the app, in all three locales; the same URL goes in
  both store listings and the Health Connect declaration.
- Consent at sign-up for storing health data in the EU.

### 6.3 Target calculation (shared code, unit-tested)

- BMR: Mifflin-St Jeor. TDEE = BMR × activity factor (1.2 / 1.375 / 1.55 / 1.725).
- Goal: lose / gain at the chosen pace, default 0.5 kg / week, max 1 kg / week; 1 kg ≈ 7,700 kcal.
- Floors: 1,200 kcal (women), 1,500 kcal (men). Below the floor: warn and offer a slower pace.
- Macros: protein 1.6 g / kg for lose, 1.2 g / kg otherwise (capped), fat 25–30% of kcal, carbs
  the rest.
- Water: 30 ml / kg. Steps default 7,000.
- Recalculated when weight changes by 1 kg or more.

### 6.4 Calories burned

- In-app workouts: **net** METs from the 2024 Adult Compendium: (MET − 1) × kg × hours.
- Steps and active energy read from HealthKit / Health Connect; only burn above the baseline
  activity level counts, so the phone and the in-app workout never double-count.
- Added to the budget when `count_exercise` is on (default on, toggle in Profile).

## 7. Retention: reminders, widgets, streaks

### 7.1 Permissions in context

- Never at first launch. After the **first saved meal**, a priming screen: "Remind you at lunch and
  dinner?" with the person's own times. Only "Yes" triggers the system prompt.
- iOS: provisional authorisation is allowed earlier (quiet delivery) so the value shows before the
  full prompt.
- Android 13+: `POST_NOTIFICATIONS` requested after the priming screen; a rationale screen when
  the system says one is needed.
- Health access asked when the person opens Steps or Weight sync, listing only the data types used.

### 7.2 Reminder types (each with its own toggle; one Android channel per type)

| Type | Default | Rule |
|---|---|---|
| Meal log | On, 2–3 a day at the person's meal times | Skipped if that meal is already logged |
| Evening check | On, 20:30 | Only if nothing was logged today |
| Workout | On for plan days | At the chosen time |
| Weigh-in | On, weekly, morning | |
| Water | Off | |
| Weekly summary | On, Sunday evening | |
| Re-engagement | Days 2, 4, 7, 14, 30 after last open, then stop | Remote push (slice 9) |

Caps: at most 3 a day and 10 a week across all types. Quiet hours 22:00–08:00 Tashkent time.
Ramadan mode moves meal reminders to suhoor and iftar. No numbers about the person's body in the
text. Never the "time-sensitive" level on iOS.

Meal and workout reminders are **local notifications** scheduled by the app from shared logic, so
they need no server and work offline.

### 7.3 Widgets

Home-screen widget on both platforms (WidgetKit, Glance): calories left, protein, and a Scan button
opening the camera. Lock Screen widget on iOS. Watch, Live Activities: later.

### 7.4 Streak

Days with at least one logged entry. One free freeze earned per week, applied automatically. A
break shows "best streak: 14 days", no loss message. No leaderboards on weight.

### 7.5 Recommendations

- **Daily**: one line on Today, from rules in shared code first (protein low, water low, kcal far
  over, no breakfast for 3 days…), with one suggested action. For TAOMIQ menu dishes that fit what
  is left: "Grechka with chicken from today's menu fits your 520 kcal left".
- **Weekly score** (0–10) on Progress: logging days, target hit, protein, water, workouts, with one
  next action.
- An AI coach chat is out of scope for v1 (cost and safety); revisit after launch.

## 8. Free and Premium

Premium is **not** part of the first release. Ship free, measure, then add it (slice 13).

| Always free | Premium (later) |
|---|---|
| Diary, search, recent, saved meals, text entry, barcode | Unlimited photo scans |
| **3 photo scans a day** | Weekly target adjustment from weight trend |
| Water, weight, steps, Health sync, widget | Full programme library, custom workouts |
| Basic workouts (beginner programmes) | Detailed reports |
| Reminders, streak, daily recommendation | |
| **TAOMIQ clients: everything, unlimited, while an order is active** | |

Price idea from the local market: about **$2.99 / month, $19.99 / year**, a 7-day trial with a
reminder before charging. Store billing through RevenueCat. A Payme / Click purchase on taomiq.uz
that unlocks Premium on the account is possible later, after checking store rules.

## 9. Content

- **Food table**: about 300 rows at launch:
  - TAOMIQ dishes, linked by `dish_id`, exact.
  - About 150 Uzbek dishes with local units: osh by region, somsa, manti, lagman, shashlik per
    skewer, non, norin, chuchvara, mastava, shurpa and so on.
  - About 150 common foods and drinks: bread, eggs, fruit, tea with sugar, Coca-Cola, and others.
- Values come from the kitchen's technological cards where we have them, otherwise public
  references, corrected over time. Staff edit them in `admin/foods`.
- **Exercises**: 40–60 bodyweight exercises and about 10 programmes. The animations need a decision
  (open question 3).
- **Copy**: all screens in uz, uzc and ru, reusing the web's tone and brand words. The app's string
  files live in `shared` (or per platform) and are reviewed by a native speaker before beta.

## 10. Design rules

- Brand tokens from the website: forest `#183C34`, ivory `#F6F1E8`, gold `#C7A86B`, sage
  `#A8B8A3`, graphite `#2D2D2A`; Noto Serif Display for big numbers and headings, Manrope for body.
- Each platform feels native: SwiftUI navigation and sheets on iOS, Material 3 components themed
  with the brand on Android. They share the same layout, words and icons, but are not
  pixel-identical.
- Every screen has loading (skeleton), empty (with one action), error (with retry) and offline
  states.
- Thumb-reachable **+**, large tap targets, Dynamic Type / font scaling, dark mode, TalkBack and
  VoiceOver labels.
- Numbers: kcal without decimals, grams rounded to 5, units in the person's language ("1 kosa",
  "1 косa", "1 коса").

## 11. Slices

Each slice leaves `main` working and the website untouched. UI slices build **Android and iOS
together** on top of the same shared code, Android first within the slice.

0. **Accuracy test (no app code).** 40 photos of weighed dishes: 20 TAOMIQ, 20 Uzbek home or
   restaurant food. Run them through Claude Haiku, Gemini Flash and Qwen-VL via AI Gateway with the
   planned prompt and structured output, and compare against the scale. A script in `scripts/`
   writes a results table. This picks `SCAN_MODEL` and tests whether "model names, table counts"
   beats the model's own numbers. Cost under $2. **Needs the owner:** the photos and an AI Gateway
   key in Vercel.
1. **Repository guards and skeleton.**
   - The `mobile/` Gradle project (`shared`, `androidApp`, `iosApp`), an empty "Hello TAOMIQ"
     screen on both, brand theme and fonts.
   - The §4.5 guards, `mobile/CLAUDE.md` and the gate update, and GitHub Actions for shared tests
   and the Android build.
   - Proves that the website does not redeploy on a mobile-only push.
2. **Nutrition database and food table.** Migration `0017`, seed of about 300 foods, the
   `admin/foods` editor on the admin site, and a food search function.
3. **Scan API.** `/api/mobile/scan` (photo and text), matching, limits, sanity rules,
   `docs/api/mobile.md`, and unit tests with recorded model responses. Reviewer required, because
   it touches auth and cost.
4. **Shared core and sign-in.**
   - In shared code: supabase-kt, the session, Google, Apple and email sign-in, a Telegram spike,
     the profile, target calculation with tests, and the diary repository with the SQLDelight cache
     and sync.
   - Account deletion endpoint and UI.
   - Supabase provider settings, done by `operator` with the owner.
5. **Onboarding and plan** UI on both platforms (§3.1).
6. **Today and manual logging.** Diary home, the + sheet, search, recent, saved meals, water,
   weight, and day swipe.
7. **Photo and text scan UI.** Camera, upload queue, result screen, fix box, oil question, and
   failure states.
8. **Progress and Health.**
   - Weight trend, weekly view, streak and weekly score.
   - HealthKit / Health Connect for steps, weight and active energy, and writing nutrition back.
9. **Reminders, widgets and push.** Local reminders (§7), the priming screens, home-screen widgets,
   and the daily recommendation rules. Remote push (`push_devices`, FCM) for re-engagement can trail
   in a sub-slice.
10. **Workouts.** Migration `0019`, seed of exercises and programmes, plan from the onboarding
    answers, player screen, history, and calories burned.
11. **TAOMIQ link.** Migration `0018`, delivered meals in the diary with Eaten / Half / Skipped,
    unlimited scans for active clients, and the "order a plan" card. Reviewer required.
12. **Store release.**
    - Listings in uz and ru, screenshots, privacy page update, age rating 16+.
    - The Google Play health declaration and Health Connect forms, and the App Store privacy labels.
    - TestFlight plus a Play closed test with 12 or more testers for 14 days, started as early as
      slice 7.
    - Then production.
13. **Premium** (after launch). RevenueCat, the paywall screen, entitlements and the webhook
    (migration `0020`), plus a cancel guide. Reviewer required.

Rough timeline for one builder working through slices with review: slices 0–4 take about 4 weeks,
5–9 about 7 weeks, 10–12 about 5 weeks. That is **about 4 months to store launch**, with the Android
closed test running in parallel with the last slices.

## 12. Risks

| Risk | Mitigation |
|---|---|
| Photo accuracy (a third off is normal) | Slice 0 before building the UI, database-first matching, oil question, "estimate" wording, method page |
| Building two UIs takes longer than a cross-platform UI | Shared logic carries the rules, both UIs are built in one slice, and the scope is kept small (no coach chat, no fasting, no Watch in v1) |
| Few people can pay through the stores (Visa/Mastercard only) | Launch free; TAOMIQ clients get everything; low price; web payment option later |
| Telegram sign-in may not work well inside the app | Spike in slice 4; Google, Apple and email cover everyone |
| Pre-1.0 libraries (PostHog KMP, HealthKMP), supabase-kt moving to the `supabase` org | Wrap them behind our own interfaces and pin versions |
| Store review (rules 1.4.1, 5.1.1, 5.1.3, Play health declaration) | Estimate wording, in-app account deletion, minimal Health scopes, privacy page first |
| Google Play closed test for a new personal account (12 testers × 14 days) | Recruit testers from TAOMIQ clients early, or register an organisation account (needs D-U-N-S) |
| Cost abuse by free users | 3 photo scans a day, per-user and per-IP rate limits, sign-in required to scan |
| Scope competes with website work (payments, subscriptions) | The website stays on its own plans; app slices are paused the moment a website fix is urgent |
| Health claims | No medical advice, calorie floors, BMI guard, 16+, "consult a doctor" in the method page |

## 13. Open questions for the owner

1. **Developer accounts:** register as a person or as the company? A company Google account avoids
   the 12-tester rule but needs a D-U-N-S number. Apple $99 a year, Google $25 once. The owner pays
   and enters everything.
2. **App name in the stores:** "TAOMIQ" or "TAOMIQ Scan" or a separate brand for the standalone
   audience?
3. **Exercise animations:**
   - (a) License a library, about $300–3,500 (WorkoutLabs, RepDB; check that the licence allows an
     app).
   - (b) Have a designer draw 40–60 simple brand-style loops.
   - (c) Film a local trainer later.
   - Recommended: (a) for launch, (c) later.
4. **TAOMIQ meals by default:** count a delivered meal as "eaten" automatically in the evening, or
   only when the client taps?
5. **Food table values:** can the kitchen technologist check the Uzbek dish values, or do we start
   from public references?
6. **Voice entry in Uzbek:** phone speech recognition for Uzbek is weak. Is it acceptable to send
   audio to the server for transcription (dropped right after), or text-only for Uzbek at first?
7. **Photos for slice 0:** can the kitchen photograph and weigh 20 dishes, plus 20 home and
   restaurant plates?
8. **Premium:** confirm free at launch and Premium after (§8), and the price idea.

## 14. Sources (research 25 Nov 2026)

- Market: [Statcounter UZ mobile OS](https://gs.statcounter.com/os-market-share/mobile/uzbekistan) ·
  [Apple payment methods by country](https://support.apple.com/en-us/111741) ·
  [CBU Apple Pay](https://cbu.uz/en/press_center/releases/4929729/) ·
  [Spot: Humo/Uzcard in Apple Pay](https://www.spot.uz/en/2026/11/17/apple-pay-cards/) ·
  [Google Play buyer locations](https://support.google.com/googleplay/android-developer/answer/9306917) ·
  [Meduza: Telegram Stars only](https://meduza.io/en/news/2026/11/18/telegram-to-bar-in-app-card-payments-for-digital-services-exempting-vpn-bots-in-authoritarian-countries)
- Local apps: [Osh Tracker](https://oshtracker.uz/) · [kaloriya.uz](https://kaloriya.uz/) ·
  [Eda AI](https://apps.apple.com/uz/app/eda-ai/id6642710058) · [UzFIT](https://uzfit.uz/) ·
  [Kalogram](https://apps.apple.com/app/id6760027472) · [Sifatly](https://apps.apple.com/us/app/id6751727727)
- Scan apps: [Cal AI screens](https://screensdesign.com/showcase/cal-ai-calorie-tracker) ·
  [Superwall Cal AI case](https://superwall.com/case-studies/cal-ai) ·
  [MFP buys Cal AI](https://techcrunch.com/2026/03/02/myfitnesspal-has-acquired-cal-ai-the-viral-calorie-app-built-by-teens) ·
  [MacroFactor AI logging](https://help.macrofactorapp.com/en/articles/258-ai-food-logging) ·
  [SnapCalorie](https://apps.apple.com/us/app/-/id1574239307) ·
  [Foodvisor](https://apps.apple.com/app/1064020872)
- Diary apps: [MFP redesign backlash](https://piunikaweb.com/2026/04/24/myfitnesspal-new-update-complaints/) ·
  [MFP nutrition goals](https://support.myfitnesspal.com/hc/en-us/articles/360032626031-A-Message-about-MyFitnessPals-updated-nutrition-goals) ·
  [Yazio calorie goal](https://help.yazio.com/hc/en-us/articles/4410156873233-How-does-Yazio-calculate-my-calorie-goal) ·
  [Lifesum calorie goal](https://lifesum.helpshift.com/hc/en/3-lifesum/faq/235-how-do-you-calculate-the-calorie-goal) ·
  [Cronometer photo logging](https://cronometer.com/blog/photo-logging/) ·
  [FatSecret Premium](https://www.fatsecret.com/Premium)
- Fitness and retention: [2024 Compendium](https://pacompendium.com/) ·
  [Yazio activity calories](https://help.yazio.com/hc/en-us/articles/360002474498-Why-do-my-calorie-goal-and-nutrient-goals-change) ·
  [Lose It! calorie bonus](https://loseit.zendesk.com/hc/en-us/articles/47492557422740-Using-Fitbit-with-Lose-It) ·
  [Braze retention](https://www.braze.com/resources/articles/mobile-app-retention) ·
  [Airship push benchmarks 2026](https://www.airship.com/mobile-app-push-notification-benchmarks-for-2026/) ·
  [Android notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission) ·
  [WorkoutLabs licensing](https://workoutlabs.com/exercise-illustrations-licensing/)
- Store rules: [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) ·
  [Health Connect publishing](https://developer.android.com/health-and-fitness/health-connect/publish) ·
  [Play closed testing for new accounts](https://support.google.com/googleplay/android-developer/answer/14151465)
- Accuracy: [Nutrition 2026 study](https://www.news-medical.net/news/20260726/Photo-based-calorie-tracking-apps-fall-short-in-estimating-meal-nutrition.aspx)
- Tech: [KMP project structure](https://kotlinlang.org/docs/multiplatform/multiplatform-project-recommended-structure.html) ·
  [KMP iOS integration](https://kotlinlang.org/docs/multiplatform/multiplatform-ios-integration-overview.html) ·
  [Swift export (Alpha)](https://kotlinlang.org/docs/native-swift-export.html) ·
  [SKIE](https://github.com/touchlab/SKIE) · [supabase-kt](https://github.com/supabase/supabase-kt) ·
  [RevenueCat KMP](https://github.com/RevenueCat/purchases-kmp) ·
  [PostHog KMP](https://posthog.com/docs/libraries/kmp) ·
  [Xcode Cloud](https://developer.apple.com/xcode-cloud/get-started) ·
  [GitHub runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)

Many review and pricing articles are written by competing apps; facts that rest only on them were
treated as unverified and kept out of the decisions above.
