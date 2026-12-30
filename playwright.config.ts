import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke suite for the public site and the host routing (`npm run test:e2e`, the gate's fourth step).
 * It builds and serves its own production copy of the app in demo mode (scripts/e2e-server.mjs): never the
 * real database, never Telegram. The `demo-mode` project runs first and stops the run if demo mode is off.
 *
 * The `account` project is the signed-in suite (e2e/account-signout.spec.ts, account-orders.spec.ts, account-pauses.spec.ts,
 * account-delivery.spec.ts), the back office (e2e/admin-prices.spec.ts, admin-nutrition.spec.ts, admin-ration-print.spec.ts, admin-cost-history.spec.ts, admin-food-cost.spec.ts, admin-layout.spec.ts, admin-forms.spec.ts, admin-menu-board.spec.ts, admin-kitchen-sheet.spec.ts, admin-promotions.spec.ts, admin-noor.spec.ts, admin-length-discounts.spec.ts: a made-up owner or admin on admin.localhost)
 * the motion primitives (e2e/motion.spec.ts: rolling figures on the overview, reduced motion, the error shake),
 * the program page without ingredient data (e2e/program-ingredients-empty.spec.ts) and promotions on the site
 * (e2e/promotions-on.spec.ts; the mock holds them, the demo build has none: e2e/promotions-off.spec.ts):
 * a second build, served by `scripts/e2e-server.mjs --account` against a local mock of Supabase with a made-up customer.
 * Only those specs run there, and it never runs against the demo build (where sign-in
 * is off, which e2e/account.spec.ts asserts).
 *
 * The `iphone` project is Safari's engine on a phone: WebKit with an iPhone profile, the viewport set to an iPhone's
 * visible area with Safari's bars (393 × 660) and motion on. It runs only e2e/iphone.spec.ts (page-wide layout checks
 * while scrolling, the week carousel, the chip rows, the quiz steps and first-screen screenshots in
 * e2e/iphone.spec.ts-snapshots), against the demo build, after `demo-mode`; `phone` and `desktop` skip that file.
 * WebKit is installed once per machine with `npx playwright install webkit` (Chromium with `npx playwright install chromium`).
 *
 * The `account-iphone` project is the same iPhone on the back office: WebKit, the `iphone` project's device and
 * 393 × 660 viewport, against the account build, signed in as the made-up owner. It runs only
 * e2e/admin-iphone.spec.ts (docs/plans/admin-ux-pass.md, slice 2: no sideways scroll, nothing past the right edge,
 * the top-bar title, 44 px tap targets, the stat tiles, the period filter, the page intros); no other project runs
 * that file. The two iPhone passes share e2e/iphone-checks.ts.
 */
const port = Number(process.env.E2E_PORT ?? 5599);
const baseURL = `http://localhost:${port}`;
const accountPort = Number(process.env.E2E_ACCOUNT_PORT ?? 5598);
const accountURL = `http://localhost:${accountPort}`;
// The motion primitives (e2e/motion.spec.ts: rolling figures, reduced motion, the error shake) on the back office.
const MOTION_SPEC = /(^|[\\/])motion\.spec\.ts$/;
// The public site's iPhone pass only: e2e/admin-iphone.spec.ts ends in the same words and is the back office's.
const IPHONE_SPEC = /(^|[\\/])iphone\.spec\.ts$/;
const ADMIN_IPHONE_SPEC = /admin-iphone\.spec\.ts$/;
const ACCOUNT_SPEC = /(account-(signout|orders|pauses|delivery)|admin-(kitchen-sheet|save-state|prices|nutrition|ration-print|cost-history|food-cost|layout|forms|requests|menu-board|menu-cycle|menu-editing|promotions|levels|eight-meals|noor|length-discounts)|program-ingredients-empty|promotions-on)\.spec\.ts$/;

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "demo-mode", testMatch: /demo-mode\.setup\.ts$/, use: { ...devices["Desktop Chrome"] } },
    // Phones are the main audience. Pixel 7 is a Chromium device profile (mobile viewport, touch).
    { name: "phone", dependencies: ["demo-mode"], testIgnore: [ACCOUNT_SPEC, MOTION_SPEC, IPHONE_SPEC, ADMIN_IPHONE_SPEC], use: { ...devices["Pixel 7"] } },
    { name: "desktop", dependencies: ["demo-mode"], testIgnore: [ACCOUNT_SPEC, MOTION_SPEC, IPHONE_SPEC, ADMIN_IPHONE_SPEC], use: { ...devices["Desktop Chrome"] } },
    // iPhone Safari: WebKit, an iPhone 15 Pro (393 px wide, touch, 3× pixels) with Safari's bars taking the screen to 660 px.
    {
      name: "iphone",
      dependencies: ["demo-mode"],
      testMatch: IPHONE_SPEC,
      use: { ...devices["iPhone 15 Pro"], browserName: "webkit", viewport: { width: 393, height: 660 } },
    },
    { name: "account", testMatch: [ACCOUNT_SPEC, MOTION_SPEC], use: { ...devices["Desktop Chrome"], baseURL: accountURL } },
    { name: "account-phone", testMatch: [ACCOUNT_SPEC, MOTION_SPEC], use: { ...devices["Pixel 7"], baseURL: accountURL } },
    // The back office in iPhone Safari: the `iphone` project's device and visible area, on the account build.
    {
      name: "account-iphone",
      testMatch: ADMIN_IPHONE_SPEC,
      use: { ...devices["iPhone 15 Pro"], browserName: "webkit", viewport: { width: 393, height: 660 }, baseURL: accountURL },
    },
  ],
  webServer: [
    {
      command: "node scripts/e2e-server.mjs",
      url: `${baseURL}/robots.txt`,
      // Never test whatever else might be listening on the port (a dev server holds the real keys).
      reuseExistingServer: false,
      timeout: 300_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "node scripts/e2e-server.mjs --account",
      url: `${accountURL}/robots.txt`,
      reuseExistingServer: false,
      timeout: 300_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});
