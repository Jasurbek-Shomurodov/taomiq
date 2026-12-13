import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { inspectFit } from "./admin-fit";
import { expect, test } from "./fixtures";

/**
 * The back office on wide windows (docs/plans/admin-ux-pass.md, slice 1). The owner's own window is 2494 × 1289: there
 * every page, list or form, has the same 90 rem column, and nothing scrolls sideways. At 1440 the column is the
 * 72 rem it always was, the five tech-card tiles share one row and the dish names have room. The role beside the
 * sidebar's lockup is the whole word for every role in the three languages, on the desktop rail and in the phone
 * drawer. Runs only in the `account` projects, on admin.localhost against the local Supabase mock, whose "staff-"
 * sessions are the owner (scripts/e2e-mock-supabase.mjs).
 *
 * Slice 5 ("alignment, and every element shown in full"): on a laptop with the rail open (1024) and at 1440, in the
 * three languages, no words are cut or clamped, a table's header is aligned like its cells, the controls of a row
 * share a centre line and labelled fields side by side start level (./admin-fit.ts); then one test per finding
 * (A5, A7, A9, A10). Each check was proved once by planting its bug.
 */
const ru = getAdminDictionary("ru");
const ROLE_WORDS = (["ru", "uz", "en"] as const).flatMap((locale) => Object.values(getAdminDictionary(locale).roles));

const OWNER_WINDOW = { width: 2494, height: 1289 };
const LAPTOP_WINDOW = { width: 1440, height: 900 };
/** A small laptop: the rail is open, so the page column is 720 px. */
const SMALL_LAPTOP = { width: 1024, height: 768 };

const DISH = "e2e00000-0000-4000-8000-0000000000d1";
/** The pages read for alignment: every list, form, table and report the made-up owner has. */
const ALIGNED_PAGES = [
  "/",
  "/orders",
  "/orders/new",
  "/deliveries",
  "/customers",
  "/kitchen",
  "/kitchen/shopping",
  "/menu",
  "/dishes",
  `/dishes/${DISH}`,
  "/tech-cards",
  `/tech-cards/${DISH}`,
  "/ingredients",
  "/ingredients/new",
  "/ingredients/prices",
  "/purchases",
  "/purchases?tab=analytics",
  "/purchases?tab=usage",
  "/equipment",
  "/programs",
  "/finance",
  "/finance/records",
  "/finance/payroll",
  "/finance/close",
  "/finance/year",
  "/reports",
  "/reports?tab=orders",
  "/settings",
  "/team",
  "/audit",
];

/** `locale` is the owner's language: the mock's "staff-uz-" and "staff-en-" sessions read in Uzbek and English. */
async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string, locale: "ru" | "uz" | "en" = "ru") {
  const session = `staff-${locale === "ru" ? "" : `${locale}-`}${project}-layout-${title.length}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** Widths of the page column and of the widest panel in it, and how far the page or <main> scrolls sideways. */
async function measure(page: Page) {
  // The streamed parts are in: no skeleton is left on the page.
  await expect(page.locator(".adm-page [aria-busy=true], .adm-page .adm-skeleton")).toHaveCount(0);
  return page.evaluate(() => {
    const column = document.querySelector<HTMLElement>("main .adm-page")!;
    const main = document.querySelector<HTMLElement>("main")!;
    const panels = [...column.querySelectorAll<HTMLElement>(".adm-panel")].map((panel) => panel.getBoundingClientRect().width);
    return {
      column: Math.round(column.getBoundingClientRect().width),
      widestPanel: Math.round(Math.max(0, ...panels)),
      sideways: Math.max(main.scrollWidth - main.clientWidth, document.documentElement.scrollWidth - window.innerWidth),
    };
  });
}

test.describe("wide windows", () => {
  // A phone is never this wide; the phone project checks the drawer below.
  test.skip(({ isMobile }) => isMobile, "desktop windows only");

  // One width for every kind of page: a list, a table, a form and a settings page share the same column.
  for (const path of ["/orders", "/ingredients", "/tech-cards", "/settings", "/programs", "/purchases"]) {
    test(`${path} has the shared 90 rem column on the owner's wide window and does not scroll sideways`, async ({ page, adminURL }, info) => {
      await signIn(page, adminURL, info.title, info.project.name);
      await page.setViewportSize(OWNER_WINDOW);
      await page.goto(adminURL(path));
      const wide = await measure(page);
      expect(wide.column, "the same column on every page").toBe(1440);
      expect(wide.widestPanel, "the content takes the column").toBeGreaterThan(1300);
      expect(wide.sideways, "no sideways scroll").toBeLessThanOrEqual(0);

      // At 1440 the column is the 72 rem it always was.
      await page.setViewportSize(LAPTOP_WINDOW);
      const laptop = await measure(page);
      expect(laptop.column).toBe(1152);
      expect(laptop.widestPanel, "the content takes the column").toBeGreaterThan(1000);
      expect(laptop.sideways).toBeLessThanOrEqual(0);
    });
  }

  test("at 1440 the five tech-card tiles share one row and dish names have room", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    await page.setViewportSize(LAPTOP_WINDOW);
    await page.goto(adminURL("/tech-cards"));
    await measure(page);

    const tiles = page.locator(".adm-stat-grid > *");
    await expect(tiles).toHaveCount(5);
    const boxes = await tiles.evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        const figure = node.querySelector(".adm-stat")!.getBoundingClientRect();
        return { top: Math.round(box.top), left: box.left, right: box.right, figureRight: figure.right };
      }),
    );
    expect(new Set(boxes.map((box) => box.top)).size, "one row, no orphan tile").toBe(1);
    for (const box of boxes) expect(box.figureRight, "the figure stays inside its tile").toBeLessThanOrEqual(box.right);

    // The name column takes the slack (it was 134 px, names on three lines) without making the table scroll sideways.
    const dishColumn = page.getByRole("columnheader", { name: ru.techCards.columns.dish });
    expect((await dishColumn.boundingBox())!.width).toBeGreaterThanOrEqual(190);
    const table = page.locator(".adm-panel:has(> table)");
    expect(await table.evaluate((node) => node.scrollWidth - node.clientWidth), "the table does not scroll sideways").toBeLessThanOrEqual(0);
  });

  // Slice 5: every page, lined up and whole, at the two laptop widths and in the three languages.
  for (const { window, locale } of [
    { window: SMALL_LAPTOP, locale: "ru" },
    { window: LAPTOP_WINDOW, locale: "ru" },
    { window: SMALL_LAPTOP, locale: "uz" },
    { window: SMALL_LAPTOP, locale: "en" },
    { window: LAPTOP_WINDOW, locale: "uz" },
  ] as const) {
    test(`at ${window.width} in ${locale} every page shows its words whole and its rows lined up`, async ({ page, adminURL }, info) => {
      test.slow();
      await signIn(page, adminURL, info.title, info.project.name, locale);
      await page.setViewportSize(window);
      for (const path of ALIGNED_PAGES) {
        const response = await page.goto(adminURL(path));
        expect(response?.status(), path).toBe(200);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        const size = await measure(page);
        const fit = await page.evaluate(inspectFit);
        expect.soft(size.sideways, `${path}: the page scrolls sideways`).toBeLessThanOrEqual(0);
        expect.soft(fit.cut, `${path}: words cut sideways`).toEqual([]);
        expect.soft(fit.clamped, `${path}: words cut by a clamp or a fixed height`).toEqual([]);
        expect.soft(fit.scrollers, `${path}: undeclared sideways scrollers inside <main>`).toEqual([]);
        expect.soft(fit.headings, `${path}: a table header aligned unlike its cells`).toEqual([]);
        expect.soft(fit.offCentre, `${path}: controls of one row off its centre line`).toEqual([]);
        expect.soft(fit.fieldRows, `${path}: fields of one row that do not start level`).toEqual([]);
        expect.soft(fit.insets, `${path}: a panel's head, rows and table start at different insets`).toEqual([]);
      }
    });
  }

  /** A5: with the rail open the tech cards' eight columns do not fit, so each dish is a stacked row; at 1440 a table. */
  test("at 1024 the tech cards are stacked rows, not a table that scrolls sideways", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    await page.setViewportSize(SMALL_LAPTOP);
    await page.goto(adminURL("/tech-cards"));
    await measure(page);
    const table = page.locator("table.adm-stack-lg");
    const panel = page.locator(".adm-panel:has(> table)");
    await expect(table).toHaveCSS("display", "block");
    expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth), "the panel does not scroll sideways").toBeLessThanOrEqual(0);
    await expect(page.getByRole("columnheader", { name: ru.techCards.columns.dish })).toBeHidden();
    // The ticks still post once each, and "select all" keeps its words beside its box.
    await expect(page.locator('tbody input[type="checkbox"][name="id"]')).toHaveCount(3);
    await expect(page.locator("thead").getByText(ru.techCards.selectAll)).toBeVisible();
    await page.getByRole("checkbox", { name: ru.techCards.selectAll }).check();
    await expect(page.getByRole("button", { name: ru.techCards.printSelected(3) })).toBeEnabled();

    await page.setViewportSize(LAPTOP_WINDOW);
    await expect(table).toHaveCSS("display", "table");
    await expect(page.locator("thead").getByText(ru.techCards.selectAll)).toBeHidden();
  });

  /** A7: the year's nine money columns fit the 1440 window; narrower panels get the stacked months instead. */
  test("at 1440 the year table fits its panel", async ({ page, adminURL }, info) => {
    for (const locale of ["ru", "uz", "en"] as const) {
      await signIn(page, adminURL, info.title, info.project.name, locale);
      await page.setViewportSize(LAPTOP_WINDOW);
      await page.goto(adminURL("/finance/year"));
      await measure(page);
      const words = getAdminDictionary(locale).finance.year.columns;
      // The table in its scroller; the chart above has a table of its own for screen readers (.sr-only): not that one.
      const table = page.locator("main div.overflow-x-auto > table").filter({ has: page.getByRole("columnheader", { name: words.month, exact: true }) }).filter({ visible: true });
      await expect(table, `${locale}: the table is drawn`).toHaveCount(1);
      const scroller = table.locator("xpath=..");
      expect(await scroller.evaluate((node) => node.scrollWidth - node.clientWidth), `${locale}: the table does not scroll sideways`).toBeLessThanOrEqual(0);

      await page.setViewportSize(SMALL_LAPTOP);
      await expect(table, `${locale}: stacked months in a narrow panel`).toHaveCount(0);
      await expect(page.locator('[data-testid="statement-month"]').first()).toBeVisible();
    }
  });

  /** A9: a row's delete button and its "—" sit on the centre line of the row's fields. */
  test("a line's delete button sits on the centre line of its fields", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    await page.setViewportSize(LAPTOP_WINDOW);
    const centre = async (part: ReturnType<Page["locator"]>) => {
      const box = (await part.boundingBox())!;
      return box.y + box.height / 2;
    };

    await page.goto(adminURL(`/tech-cards/${DISH}`));
    await measure(page);
    const tc = ru.techCards;
    const card = page.getByRole("listitem", { name: tc.lineLabel(1), exact: true });
    const amount = await centre(card.locator("input.adm-input").last());
    expect(Math.abs((await centre(card.getByRole("button", { name: tc.removeLine(1) }))) - amount), "the tech card's delete button").toBeLessThanOrEqual(2);
    expect(Math.abs((await centre(card.locator("p[aria-live]"))) - amount), "the line's cost").toBeLessThanOrEqual(2);

    await page.goto(adminURL("/purchases"));
    await measure(page);
    const tp = ru.purchases;
    const remove = page.getByRole("button", { name: tp.removeLine(1) });
    const row = remove.locator("xpath=ancestor::li[1]");
    const paid = await centre(row.locator("input.adm-input").last());
    expect(Math.abs((await centre(remove)) - paid), "the receipt's delete button").toBeLessThanOrEqual(2);
  });

  /** A10: every status badge of the settings lists is at the right edge of its row, on the row's first line. */
  test("the settings' status badges line up at the right edge", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    // A narrow panel is where a badge used to drop under its words.
    await page.setViewportSize(SMALL_LAPTOP);
    await page.goto(adminURL("/settings"));
    await measure(page);
    const rows = page.locator(".adm-page li").filter({ has: page.locator("> .adm-status") });
    expect(await rows.count(), "rows with a status").toBeGreaterThanOrEqual(4);
    const read = await rows.evaluateAll((nodes) =>
      nodes.map((row) => {
        const badge = row.querySelector(":scope > .adm-status")!.getBoundingClientRect();
        const words = row.firstElementChild!.getBoundingClientRect();
        return {
          text: (row as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 40),
          fromRight: Math.round(row.getBoundingClientRect().right - badge.right),
          drop: Math.round(badge.top - words.top),
          besideWords: badge.left >= words.right,
        };
      }),
    );
    for (const row of read) {
      expect.soft(row.fromRight, `"${row.text}": the badge ends the row`).toBe(0);
      expect.soft(Math.abs(row.drop), `"${row.text}": the badge is on the first line`).toBeLessThanOrEqual(4);
      expect.soft(row.besideWords, `"${row.text}": the badge is beside the words, not under them`).toBe(true);
    }
  });
});

/** Every role word in the pill: not cut, inside the sidebar's header and clear of the button beside it. */
async function expectWholeRole(page: Page, sidebar: string) {
  const pill = page.locator(`${sidebar} .adm-role`);
  await expect(pill).toHaveText(ru.roles.owner);
  const results = await pill.evaluate((node, words) => {
    const el = node as HTMLElement;
    const header = el.closest("a")!.parentElement!;
    const button = header.querySelector("button")!;
    const shown = el.textContent;
    const out = words.map((word) => {
      el.textContent = word;
      const box = el.getBoundingClientRect();
      const overlapsButton = box.right > button.getBoundingClientRect().left && box.bottom > button.getBoundingClientRect().top;
      return {
        word,
        cut: el.scrollWidth > el.clientWidth || getComputedStyle(el).textOverflow === "ellipsis",
        inside: box.left >= header.getBoundingClientRect().left && box.right <= header.getBoundingClientRect().right,
        overlapsButton,
      };
    });
    el.textContent = shown;
    return out;
  }, ROLE_WORDS);
  for (const result of results) {
    expect(result, `the role "${result.word}"`).toMatchObject({ cut: false, inside: true, overlapsButton: false });
  }
}

test("the role beside the lockup is the whole word on the desktop rail", async ({ page, adminURL, isMobile }, info) => {
  test.skip(isMobile, "the rail is the desktop sidebar");
  await signIn(page, adminURL, info.title, info.project.name);
  await page.setViewportSize(LAPTOP_WINDOW);
  await page.goto(adminURL("/"));
  await expectWholeRole(page, ".adm-rail");

  // The taller header still leaves the owner's rows on screen in a short window with the longest section open.
  await page.setViewportSize({ width: 1440, height: 720 });
  await page.goto(adminURL("/ingredients"));
  const nav = page.locator(".adm-rail nav");
  await expect(nav).toBeVisible();
  expect(await nav.evaluate((node) => node.scrollHeight - node.clientHeight), "the sidebar does not scroll at 720 px").toBeLessThanOrEqual(0);
});

test("the role beside the lockup is the whole word in the phone drawer", async ({ page, adminURL, isMobile }, info) => {
  test.skip(!isMobile, "the drawer is the phone sidebar");
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/"));
  await page.getByRole("button", { name: ru.shell.openMenu }).click();
  await expect(page.locator(".adm-drawer[data-open]")).toBeVisible();
  await expectWholeRole(page, ".adm-drawer");
});
