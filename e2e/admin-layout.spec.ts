import type { Locator, Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { inspectFit } from "./admin-fit";
import { expect, test } from "./fixtures";
import { entranceSettled } from "./iphone-checks";

/**
 * The back office on wide windows (docs/plans/admin-ux-pass.md, slice 1; widths since docs/plans/warm-wide-motion.md,
 * slice 2). The owner's own window is 2494 × 1289: there every page is as wide as the main column beside the 17 rem
 * rail, with 48 px gutters (32 at 1440), and a form keeps its content to a readable 72 rem column from the left gutter;
 * nothing scrolls sideways. At 1440 the five tech-card tiles share one row and the dish names have room. The role beside the
 * sidebar's lockup is the whole word for every role in the three languages, on the desktop rail and in the phone
 * drawer. Runs only in the `account` projects, on admin.localhost against the local Supabase mock, whose "staff-"
 * sessions are the owner (scripts/e2e-mock-supabase.mjs).
 *
 * Slice 5 ("alignment, and every element shown in full"): on a laptop with the rail open (1024) and at 1440, in the
 * three languages, no words are cut or clamped, a table's header is aligned like its cells, the controls of a row
 * share a centre line and labelled fields side by side start level (./admin-fit.ts); then one test per finding
 * (A5, A7, A9, A10). Each check was proved once by planting its bug.
 *
 * Slice 6 ("sidebar sections become top-bar tabs"): the sidebar's rows are flat, a section is one row, and on a list
 * page of the section the bar's title is the section and its pages are tabs, for the pages the role may open; a page
 * with its own title has none; purchases keeps its own five tabs at the top of the page; the waiting-requests count
 * is on the Team tab as well as on the Settings row. On a phone the tabs are the strip under the bar.
 *
 * Slice 7 ("language changes in place"): the sidebar's language switch changes the words of the page on screen. The
 * address, the scroll of the page, the open phone drawer and the focus stay, no skeleton is drawn, the pressed
 * language is marked at once, and the choice is saved on the person's staff row.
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
  "/requests",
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
  "/nutrition-check",
  "/ingredients",
  "/ingredients/new",
  "/ingredients/prices",
  "/purchases",
  "/purchases?tab=analytics",
  "/purchases?tab=usage",
  "/equipment",
  "/programs",
  "/promotions",
  "/promotions/new",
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

/**
 * Widths of the page column, of <main> beside the rail, of the room inside the page's gutters and of the widest panel
 * in it; how far the widest child of the page reaches past the left gutter; and how far the page or <main> scrolls
 * sideways.
 */
async function measure(page: Page) {
  // The streamed parts are in: no skeleton is left on the page.
  await expect(page.locator(".adm-page [aria-busy=true], .adm-page .adm-skeleton")).toHaveCount(0);
  // The tiles' entrance (a stagger that rises 8 px) is over: their boxes are where they stay.
  await entranceSettled(page);
  return page.evaluate(() => {
    const column = document.querySelector<HTMLElement>("main .adm-page")!;
    const main = document.querySelector<HTMLElement>("main")!;
    const style = getComputedStyle(column);
    const box = column.getBoundingClientRect();
    const left = box.left + parseFloat(style.paddingLeft);
    const panels = [...column.querySelectorAll<HTMLElement>(".adm-panel")].map((panel) => panel.getBoundingClientRect().width);
    const children = [...column.querySelectorAll<HTMLElement>(":scope > *")].filter((child) => getComputedStyle(child).display !== "contents");
    return {
      column: Math.round(box.width),
      main: main.clientWidth,
      gutter: parseFloat(style.paddingLeft),
      content: Math.round(box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
      widestPanel: Math.round(Math.max(0, ...panels)),
      reach: Math.round(Math.max(0, ...children.map((child) => child.getBoundingClientRect().right - left))),
      sideways: Math.max(main.scrollWidth - main.clientWidth, document.documentElement.scrollWidth - window.innerWidth),
    };
  });
}

/** The rail beside the page: 17 rem. */
const RAIL = 272;
/** A form's readable column: 72 rem. */
const FORM_COLUMN = 1152;

test.describe("wide windows", () => {
  // A phone is never this wide; the phone project checks the drawer below.
  test.skip(({ isMobile }) => isMobile, "desktop windows only");

  // Lists, tables and records: the page is the whole main column, and the content fills it between the gutters.
  for (const path of ["/requests", "/orders", "/ingredients", "/tech-cards", "/customers", "/purchases?tab=history"]) {
    test(`${path} fills the main column on the owner's wide window and at 1440, and does not scroll sideways`, async ({ page, adminURL }, info) => {
      await signIn(page, adminURL, info.title, info.project.name);
      for (const [window, gutter] of [
        [OWNER_WINDOW, 48],
        [LAPTOP_WINDOW, 32],
      ] as const) {
        await page.setViewportSize(window);
        if (window === OWNER_WINDOW) await page.goto(adminURL(path));
        const size = await measure(page);
        expect(size.column, `${window.width}: the page is the main column`).toBe(size.main);
        // The main column is the window less the rail (and a classic scrollbar, where the engine draws one).
        expect(size.main, `${window.width}: the main column is the window beside the rail`).toBeGreaterThanOrEqual(window.width - RAIL - 16);
        expect(size.main).toBeLessThanOrEqual(window.width - RAIL);
        expect(size.gutter, `${window.width}: the gutters`).toBe(gutter);
        expect(size.widestPanel, `${window.width}: the content takes the column`).toBeGreaterThanOrEqual(size.content - 1);
        expect(size.sideways, `${window.width}: no sideways scroll`).toBeLessThanOrEqual(0);
      }
    });
  }

  // Forms: the page is still the main column, but what is in it stays a readable 72 rem from the left gutter.
  for (const path of ["/settings", "/purchases", "/promotions/new"]) {
    test(`${path} keeps its form to a 72 rem column on the owner's wide window and fills the room at 1440`, async ({ page, adminURL }, info) => {
      await signIn(page, adminURL, info.title, info.project.name);
      await page.setViewportSize(OWNER_WINDOW);
      await page.goto(adminURL(path));
      const wide = await measure(page);
      expect(wide.column, "the page is the main column").toBe(wide.main);
      expect(wide.gutter).toBe(48);
      expect(wide.reach, "nothing in the form reaches past 72 rem").toBeLessThanOrEqual(FORM_COLUMN + 1);
      expect(wide.reach, "the form takes its 72 rem").toBeGreaterThanOrEqual(FORM_COLUMN - 1);
      expect(wide.sideways).toBeLessThanOrEqual(0);

      // At 1440 the room inside the gutters (1104 px) is under 72 rem: the form takes all of it.
      await page.setViewportSize(LAPTOP_WINDOW);
      const laptop = await measure(page);
      expect(laptop.content).toBeLessThan(FORM_COLUMN);
      expect(laptop.reach, "the form fills the room").toBeGreaterThanOrEqual(laptop.content - 1);
      expect(laptop.reach).toBeLessThanOrEqual(laptop.content + 1);
      expect(laptop.sideways).toBeLessThanOrEqual(0);
    });
  }

  // Programs and prices (docs/plans/warm-wide-motion.md, slice 9): the programs are cards in a grid that takes the
  // column, side by side where two fit, each still a form's readable 72 rem at most; at 1440 one card takes the room.
  test("/programs lays its program cards side by side on the owner's wide window, each a form's 72 rem at most, and fills the room at 1440", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    await page.setViewportSize(OWNER_WINDOW);
    await page.goto(adminURL("/programs"));
    const wide = await measure(page);
    expect(wide.column, "the page is the main column").toBe(wide.main);
    expect(wide.gutter).toBe(48);
    expect(wide.sideways).toBeLessThanOrEqual(0);
    const cards = page.locator(".adm-program-grid > *");
    const read = () =>
      cards.evaluateAll((nodes) => nodes.map((node) => ({ top: Math.round(node.getBoundingClientRect().top), width: node.getBoundingClientRect().width })));
    const grid = (await page.locator(".adm-program-grid").boundingBox())!;
    expect(grid.width, "the grid takes the column").toBeGreaterThanOrEqual(wide.content - 1);
    const boxes = await read();
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) expect(box.width, "a card is at most 72 rem").toBeLessThanOrEqual(FORM_COLUMN + 1);
    if (boxes.length > 1) expect(boxes[1].top, "two cards share a row").toBe(boxes[0].top);

    await page.setViewportSize(LAPTOP_WINDOW);
    const laptop = await measure(page);
    for (const box of await read()) expect(box.width, "one card takes the room").toBeGreaterThanOrEqual(laptop.content - 1);
    expect(laptop.sideways).toBeLessThanOrEqual(0);
  });

  test("at 1440 the five tech-card tiles share one row, and in a wide window dish names have room", async ({ page, adminURL }, info) => {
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

    // The eight columns no longer fit the 1440 window's panel in the larger Inter text (slices 6 and 8): the dishes
    // are stacked rows there, each name on its own line, and nothing scrolls sideways.
    const table = page.locator("table.adm-stack-xl");
    const panel = page.locator(".adm-panel:has(> table)");
    await expect(table).toHaveCSS("display", "block");
    expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth), "the panel does not scroll sideways").toBeLessThanOrEqual(0);

    // Where the table is drawn (the owner's wide window), the name column takes the slack (it was 134 px, names on
    // three lines) without making the table scroll sideways.
    await page.setViewportSize(OWNER_WINDOW);
    await expect(table).toHaveCSS("display", "table");
    const dishColumn = page.getByRole("columnheader", { name: ru.techCards.columns.dish });
    expect((await dishColumn.boundingBox())!.width).toBeGreaterThanOrEqual(190);
    expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth), "the table does not scroll sideways").toBeLessThanOrEqual(0);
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

  /** A5: in a panel under 76 rem the tech cards' eight columns do not fit, so each dish is a stacked row; a table in a wide window. */
  test("at 1024 the tech cards are stacked rows, not a table that scrolls sideways", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    await page.setViewportSize(SMALL_LAPTOP);
    await page.goto(adminURL("/tech-cards"));
    await measure(page);
    const table = page.locator("table.adm-stack-xl");
    const panel = page.locator(".adm-panel:has(> table)");
    await expect(table).toHaveCSS("display", "block");
    expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth), "the panel does not scroll sideways").toBeLessThanOrEqual(0);
    await expect(page.getByRole("columnheader", { name: ru.techCards.columns.dish })).toBeHidden();
    // The ticks still post once each, and "select all" keeps its words beside its box.
    await expect(page.locator('tbody input[type="checkbox"][name="id"]')).toHaveCount(3);
    await expect(page.locator("thead").getByText(ru.techCards.selectAll)).toBeVisible();
    await page.getByRole("checkbox", { name: ru.techCards.selectAll }).check();
    await expect(page.getByRole("button", { name: ru.techCards.printSelected(3) })).toBeEnabled();

    await page.setViewportSize(OWNER_WINDOW);
    await expect(table).toHaveCSS("display", "table");
    await expect(page.locator("thead").getByText(ru.techCards.selectAll)).toBeHidden();
  });

  /**
   * A7: the year's nine money columns are a table where they fit (a panel of 76 rem: the owner's wide window);
   * narrower panels, the 1440 window's included since the larger Inter text of slices 6 and 8, get the stacked months.
   */
  test("the year table fits its panel in a wide window, and narrower windows get stacked months", async ({ page, adminURL }, info) => {
    for (const locale of ["ru", "uz", "en"] as const) {
      await signIn(page, adminURL, info.title, info.project.name, locale);
      await page.setViewportSize(OWNER_WINDOW);
      await page.goto(adminURL("/finance/year"));
      await measure(page);
      const words = getAdminDictionary(locale).finance.year.columns;
      // The table in its scroller; the chart above has a table of its own for screen readers (.sr-only): not that one.
      const table = page.locator("main div.overflow-x-auto > table").filter({ has: page.getByRole("columnheader", { name: words.month, exact: true }) }).filter({ visible: true });
      await expect(table, `${locale}: the table is drawn`).toHaveCount(1);
      const scroller = table.locator("xpath=..");
      expect(await scroller.evaluate((node) => node.scrollWidth - node.clientWidth), `${locale}: the table does not scroll sideways`).toBeLessThanOrEqual(0);

      for (const window of [LAPTOP_WINDOW, SMALL_LAPTOP]) {
        await page.setViewportSize(window);
        await expect(table, `${locale} at ${window.width}: stacked months in a narrow panel`).toHaveCount(0);
        await expect(page.locator('[data-testid="statement-month"]').first()).toBeVisible();
      }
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

// ---------- warm-wide-motion slice 2: the Zar Kebab sidebar and top bar ----------

test("the sidebar has 44 px rows with 20 px icons under sentence-case headings, and the bar ends in a 44 px theme button", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  if (!isMobile) await page.setViewportSize(LAPTOP_WINDOW);
  await page.goto(adminURL("/orders"));
  const nav = await sidebarNav(page, isMobile);
  if (!isMobile) expect(Math.round((await page.locator(".adm-rail").boundingBox())!.width), "a 17 rem rail").toBe(RAIL);

  const read = await nav.evaluate((node) => {
    const rows = [...node.querySelectorAll<HTMLElement>(".adm-nav-row")].map((row) => {
      const icon = row.querySelector("svg")!.getBoundingClientRect();
      const style = getComputedStyle(row);
      return {
        text: row.innerText.trim(),
        height: Math.round(row.getBoundingClientRect().height),
        icon: [Math.round(icon.width), Math.round(icon.height)],
        current: row.getAttribute("aria-current") === "page",
        background: style.backgroundColor,
        color: style.color,
        fontSize: style.fontSize,
      };
    });
    const headings = [...node.querySelectorAll<HTMLElement>(".adm-nav-heading")].map((heading) => ({
      text: heading.innerText,
      transform: getComputedStyle(heading).textTransform,
    }));
    const probe = document.createElement("span");
    probe.style.cssText = "background: var(--adm-accent-tint); color: var(--adm-accent-ink)";
    node.appendChild(probe);
    const tokens = { tint: getComputedStyle(probe).backgroundColor, ink: getComputedStyle(probe).color };
    probe.remove();
    return { rows, headings, tokens, body: getComputedStyle(document.querySelector(".adm-shell")!).fontSize };
  });
  for (const row of read.rows) {
    expect.soft(row.height, `"${row.text}": 44 px`).toBe(44);
    expect.soft(row.icon, `"${row.text}": a 20 px icon`).toEqual([20, 20]);
    expect.soft(row.fontSize, `"${row.text}": the body size`).toBe(read.body);
  }
  const current = read.rows.filter((row) => row.current);
  expect(current.map((row) => row.text)).toEqual([ru.nav.orders]);
  expect(current[0].background, "the current row is on the warm tint").toBe(read.tokens.tint);
  expect(current[0].color, "in the warm ink").toBe(read.tokens.ink);
  expect(read.headings.map((heading) => heading.text)).toEqual(Object.values(ru.shell.groups));
  for (const heading of read.headings) expect(heading.transform, `"${heading.text}": sentence case, not capitals`).toBe("none");
  if (isMobile) await page.keyboard.press("Escape");

  // The theme button: a 44 px square at the right end of the bar.
  const bar = (await page.locator(".adm-topbar").boundingBox())!;
  const toggle = page.locator(".adm-topbar").getByRole("button", { name: ru.shell.theme.dark });
  const theme = (await toggle.boundingBox())!;
  expect([Math.round(theme.width), Math.round(theme.height)]).toEqual([44, 44]);
  // Its icon is in the middle (both icons share one cell; the hidden one has turned away).
  const icon = (await toggle.locator("svg").first().boundingBox())!;
  expect(Math.abs(icon.x + icon.width / 2 - (theme.x + theme.width / 2)), "the icon is centred").toBeLessThanOrEqual(1);
  expect(bar.x + bar.width - (theme.x + theme.width), "the last thing in the bar").toBeLessThanOrEqual(24);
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

  // The taller header still leaves the owner's rows on screen in a short window.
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

// ---------- slice 6: a section is one sidebar row, and its pages are tabs in the top bar ----------

/** The sidebar's own nav: the rail on a desktop, the drawer (opened first) on a phone. */
async function sidebarNav(page: Page, isMobile: boolean) {
  if (isMobile) {
    await page.getByRole("button", { name: ru.shell.openMenu }).click();
    await expect(page.locator(".adm-drawer[data-open]")).toBeVisible();
  }
  return page.locator(isMobile ? ".adm-drawer" : ".adm-rail").getByRole("navigation", { name: ru.shell.mainNav });
}

test("a section is one sidebar row and its pages are tabs in the top bar", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);

  // The tabs are in the server's HTML: drawn by the frame, not filled in by the page's scripts.
  const html = await (await page.request.get(adminURL("/ingredients"))).text();
  expect(html, "the section's tabs are server-rendered").toMatch(new RegExp(`<nav[^>]*aria-label="${ru.nav.stock}"[^>]*class="adm-tabs"`));

  await page.goto(adminURL("/ingredients"));
  const bar = page.locator(".adm-topbar");
  const heading = bar.getByRole("heading", { level: 1 });
  const tabs = bar.getByRole("navigation", { name: ru.nav.stock });
  await expect(heading).toHaveText(ru.nav.stock);
  await expect(tabs.getByRole("link")).toHaveText([ru.nav.ingredients, ru.nav.purchases, ru.nav.equipment]);
  await expect(tabs.getByRole("link", { name: ru.nav.ingredients })).toHaveAttribute("aria-current", "page");
  await expect(tabs.locator("[aria-current]")).toHaveCount(1);

  // Beside the title on a desktop; the strip under the bar's first row on a phone. Every tab is on the screen.
  const title = (await heading.boundingBox())!;
  const row = (await tabs.boundingBox())!;
  if (isMobile) expect(row.y, "the tabs are under the title's row").toBeGreaterThanOrEqual(title.y + title.height);
  else {
    expect(row.x, "the tabs follow the title").toBeGreaterThanOrEqual(title.x + title.width);
    expect(Math.abs(row.y + row.height / 2 - (title.y + title.height / 2)), "on the title's line").toBeLessThanOrEqual(2);
  }
  const last = (await tabs.getByRole("link").last().boundingBox())!;
  expect(last.x + last.width, "the last tab is on the screen").toBeLessThanOrEqual(page.viewportSize()!.width);

  // The sidebar: one row for the section, the current one; no row per page, nothing nested, nothing to expand.
  let nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: ru.nav.stock, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.locator("[aria-current]")).toHaveCount(1);
  for (const child of [ru.nav.ingredients, ru.nav.purchases, ru.nav.equipment, ru.nav.techCards, ru.nav.team, ru.nav.audit]) {
    await expect(nav.getByRole("link", { name: child, exact: true }), `no "${child}" row`).toHaveCount(0);
  }
  await expect(nav.locator("ul ul, [aria-expanded]")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: ru.nav.stock, exact: true })).toHaveAttribute("href", "/ingredients");
  if (isMobile) await page.keyboard.press("Escape");

  // Another page of the section: the same title, the next tab, and the page's own tabs at the top of the page.
  await tabs.getByRole("link", { name: ru.nav.purchases }).click();
  await expect(page).toHaveURL(/\/purchases$/);
  await expect(heading).toHaveText(ru.nav.stock);
  await expect(tabs.getByRole("link", { name: ru.nav.purchases })).toHaveAttribute("aria-current", "page");
  await expect(tabs.locator("[aria-current]")).toHaveCount(1);
  await expect(bar.getByRole("navigation")).toHaveCount(1);
  const own = page.getByRole("main").getByRole("navigation", { name: ru.purchases.tabsAria });
  await expect(own.getByRole("link")).toHaveText(Object.values(ru.purchases.tabs));
  await expect(own.getByRole("link", { name: ru.purchases.tabs.new })).toHaveAttribute("aria-current", "page");
  expect(await own.evaluate((node) => node.scrollWidth - node.clientWidth), "the page's tabs wrap, they do not scroll").toBeLessThanOrEqual(0);
  await own.getByRole("link", { name: ru.purchases.tabs.history }).click();
  await expect(page).toHaveURL(/\/purchases\?tab=history/);
  await expect(own.getByRole("link", { name: ru.purchases.tabs.history })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: ru.nav.purchases })).toHaveAttribute("aria-current", "page");

  // A page with its own title and back arrow has no section tabs; its section is still the sidebar's current row.
  await page.goto(adminURL("/ingredients/new"));
  await expect(heading).toHaveText(ru.ingredients.newTitle);
  await expect(bar.getByRole("navigation")).toHaveCount(0);
  nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: ru.nav.stock, exact: true })).toHaveAttribute("aria-current", "page");
});

test("a cook sees only the sections and tabs of their role", async ({ page, adminURL, isMobile }, info) => {
  // The mock's "staff-admin-" session is an admin: the kitchen's pages, no stock, no settings.
  const session = `staff-admin-${info.project.name}-sections-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  await page.goto(adminURL("/tech-cards"));
  const bar = page.locator(".adm-topbar");
  const tabs = bar.getByRole("navigation", { name: ru.nav.dishes });
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(ru.nav.dishes);
  await expect(tabs.getByRole("link")).toHaveText([ru.nav.dishes, ru.nav.techCards]);
  await expect(tabs.getByRole("link", { name: ru.nav.techCards })).toHaveAttribute("aria-current", "page");

  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link")).toHaveText([ru.nav.overview, ru.nav.production, ru.nav.menu, ru.nav.dishes]);
  await expect(nav.getByRole("link", { name: ru.nav.dishes, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: ru.nav.dishes, exact: true })).toHaveAttribute("href", "/dishes");
});

test("people waiting for access are counted on the Settings row and on the Team tab", async ({ page, adminURL, isMobile }, info) => {
  // The mock's "staff-requests-" session is the owner with two requests waiting.
  const session = `staff-requests-${info.project.name}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  await page.goto(adminURL("/settings"));
  const tabs = page.locator(".adm-topbar").getByRole("navigation", { name: ru.nav.settings });
  await expect(tabs.getByRole("link")).toHaveCount(3);
  const waiting = ru.team.pendingBadge(2);
  await expect(tabs.getByRole("link", { name: ru.nav.team }).locator(".adm-count")).toHaveAttribute("title", waiting);
  await expect(tabs.locator(".adm-count")).toHaveCount(1);
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: ru.nav.settings }).locator(".adm-count")).toHaveAttribute("title", waiting);
});

test("the sidebar's language switch changes the page in place and saves the choice", async ({ page, adminURL, isMobile, context }, info) => {
  const uz = getAdminDictionary("uz");
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/settings"));
  const heading = page.locator(".adm-topbar").getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(ru.nav.settings);
  // The streamed parts are in: no skeleton is left on the page.
  await expect(page.locator(".adm-page [aria-busy=true], .adm-page .adm-skeleton")).toHaveCount(0);

  // A long page, scrolled. The node is marked: the same one must still be there afterwards.
  const main = page.getByRole("main");
  const scrolled = await main.evaluate((node) => {
    node.scrollTop = 400;
    node.dataset.kept = "";
    return node.scrollTop;
  });
  expect(scrolled, "the settings page is long enough to scroll").toBeGreaterThan(200);
  // Any skeleton, or the frame's own loading state, drawn from now on is counted (the switch's own busy mark is not).
  await page.evaluate(() => {
    const seen = { skeletons: 0 };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const look = () => {
      if (document.querySelector(".adm-skeleton, [aria-busy=true]:not(.adm-language)")) seen.skeletons += 1;
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy", "class"] });
  });

  const side = page.locator(isMobile ? ".adm-drawer" : ".adm-rail");
  if (isMobile) {
    await page.getByRole("button", { name: ru.shell.openMenu }).click();
    await expect(page.locator(".adm-drawer[data-open]")).toBeVisible();
  }
  const switcher = side.getByRole("group", { name: ru.switcher.label });
  await expect(switcher.getByRole("button", { pressed: true })).toHaveAccessibleName("Русский");

  // The server answers a second late: until then the page is as it was, and the pressed language already says so.
  await page.route(adminURL("/settings"), async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await switcher.getByRole("button", { name: "Oʻzbekcha" }).click();
  await expect(switcher.getByRole("button", { pressed: true })).toHaveAccessibleName("Oʻzbekcha");
  await expect(switcher).toHaveAttribute("aria-busy", "true");
  await expect(heading, "the page stays drawn while the answer is on its way").toHaveText(ru.nav.settings);

  // The answer: the same page in Uzbek.
  await expect(heading).toHaveText(uz.nav.settings);
  const after = side.getByRole("group", { name: uz.switcher.label });
  await expect(after).not.toHaveAttribute("aria-busy", "true");
  await expect(after.getByRole("button", { pressed: true })).toHaveAccessibleName("Oʻzbekcha");
  await expect(after.getByRole("button", { name: "Oʻzbekcha" }), "the focus stays on the switch").toBeFocused();
  await expect(page).toHaveURL(adminURL("/settings"));
  await expect(page.locator(".adm-shell")).toHaveAttribute("lang", "uz-Latn");
  expect(await main.evaluate((node) => "kept" in node.dataset), "the page was not drawn anew").toBe(true);
  expect(await main.evaluate((node) => node.scrollTop), "the page stays where it was scrolled to").toBe(scrolled);
  expect(await page.evaluate(() => (window as unknown as { __seen: { skeletons: number } }).__seen.skeletons), "no skeleton was drawn").toBe(0);
  if (isMobile) await expect(page.locator(".adm-drawer[data-open]"), "the drawer stays open").toBeVisible();
  await expect(side.getByRole("navigation", { name: uz.shell.mainNav }).getByRole("link").first()).toHaveText(uz.nav.overview);

  // Saved on the staff row, not only in this browser's cookie: without the cookie the panel still opens in Uzbek.
  await page.unroute(adminURL("/settings"));
  const cookies = await context.cookies(adminURL("/"));
  expect(cookies.find((cookie) => cookie.name === "admin_locale")?.value).toBe("uz");
  await context.clearCookies({ name: "admin_locale" });
  await page.reload();
  await expect(heading).toHaveText(uz.nav.settings);
});

// ---------- docs/plans/warm-wide-motion.md, slice 4: the overview laid out as Zar Kebab's dashboard ----------

/** The tops and lefts of a set of boxes, rounded, once their entrance is over. */
async function boxes(page: Page, selector: string) {
  await entranceSettled(page);
  return page.locator(selector).evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width) };
    }),
  );
}

test("the overview's KPI row is four across from an 80 rem window and two below it, and the chart has its side panel beside it", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  if (!isMobile) await page.setViewportSize(LAPTOP_WINDOW);
  await page.goto(adminURL("/"));
  await expect(page.locator(".adm-page [aria-busy=true], .adm-page .adm-skeleton")).toHaveCount(0);

  const kpis = ".adm-kpi-grid:not(.adm-stat-grid-fill) > *";
  await expect(page.locator(kpis)).toHaveCount(4);
  const split = page.locator(".adm-overview-split");
  await expect(split.locator("> *"), "the chart panel and the payment methods").toHaveCount(2);
  await expect(split.locator("> *").nth(1).getByRole("heading", { level: 2 })).toHaveText(ru.home.paymentsTitle);

  if (isMobile) {
    // A phone: two tiles to a row, and the side panel under the chart.
    const tiles = await boxes(page, kpis);
    expect(new Set(tiles.map((tile) => tile.top)).size, "two rows of two").toBe(2);
    const panels = await boxes(page, ".adm-overview-split > *");
    expect(panels[1].top, "the side panel is under the chart").toBeGreaterThan(panels[0].top);
    return;
  }

  const wide = await boxes(page, kpis);
  expect(new Set(wide.map((tile) => tile.top)).size, "1440: the four tiles share one row").toBe(1);
  const side = await boxes(page, ".adm-overview-split > *");
  expect(side[1].top, "1440: the side panel is beside the chart").toBe(side[0].top);
  expect(side[0].width, "1440: the chart takes two thirds").toBeGreaterThan(side[1].width * 1.5);
  // The days ahead sit on the KPI row's tracks: the first under the first tile.
  const days = await boxes(page, ".adm-stat-grid-fill > *");
  expect(days[0].left).toBe(wide[0].left);
  expect(days[0].width).toBe(wide[0].width);

  await page.setViewportSize(SMALL_LAPTOP);
  const narrow = await boxes(page, kpis);
  expect(new Set(narrow.map((tile) => tile.top)).size, "1024: two rows of two, never three over one").toBe(2);
  const stacked = await boxes(page, ".adm-overview-split > *");
  expect(stacked[1].top, "1024: the side panel is under the chart").toBeGreaterThan(stacked[0].top);
});

// ---------- slice 5: dishes and tech cards as photo cards, with chip filters and a remembered view ----------

test("the dishes' and the tech cards' cards / table choice is remembered for each page on its own", async ({ page, adminURL, context }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  const views = (name: string) => page.getByRole("group", { name: ru.dishes.viewLabel }).getByRole("button", { name, exact: true });

  // Dishes: photo cards by default, each a link to its dish with its tech card in the foot.
  await page.goto(adminURL("/dishes"));
  const cards = page.locator("main .adm-card-grid > li");
  await expect(cards).toHaveCount(3);
  await expect(views(ru.dishes.viewCards)).toHaveAttribute("aria-pressed", "true");
  await expect(cards.first().getByRole("link", { name: ru.nav.techCards })).toHaveAttribute("href", /^\/tech-cards\/e2e/);
  // No photo in the mock: the warm placeholder with the plate.
  await expect(cards.first().locator(".adm-photo-empty svg")).toBeVisible();
  // "Add dish" is at the right end of the toolbar.
  await expect(page.locator(".adm-list-toolbar").getByRole("link", { name: ru.dishes.add })).toHaveAttribute("href", "/dishes/new");

  await views(ru.dishes.viewList).click();
  await expect(page.locator("main table")).toBeVisible();
  await expect(cards).toHaveCount(0);
  await page.reload();
  await expect(views(ru.dishes.viewList), "the table again after a reload").toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main table")).toBeVisible();

  // Tech cards: their own choice, the table by default, whatever the dishes show.
  await page.goto(adminURL("/tech-cards"));
  await expect(views(ru.dishes.viewList)).toHaveAttribute("aria-pressed", "true");
  await views(ru.dishes.viewCards).click();
  const techCards = page.locator("main .adm-card-grid > li");
  await expect(techCards).toHaveCount(3);
  // A card's tick still picks it for printing.
  await techCards.first().getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: ru.techCards.printSelected(1) })).toBeEnabled();
  await page.reload();
  await expect(views(ru.dishes.viewCards), "the cards again after a reload").toHaveAttribute("aria-pressed", "true");
  await expect(techCards).toHaveCount(3);

  // Back on the dishes: still their table.
  await page.goto(adminURL("/dishes"));
  await expect(views(ru.dishes.viewList)).toHaveAttribute("aria-pressed", "true");
  const saved = Object.fromEntries((await context.cookies(adminURL("/"))).map((cookie) => [cookie.name, cookie.value]));
  expect(saved.admin_dishes_view).toBe("list");
  expect(saved.admin_tech_cards_view).toBe("cards");
});

test("the status chips filter the dishes and the tech cards, with their counts for the search as typed", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/dishes"));
  const chips = page.getByRole("group", { name: ru.dishes.statusLabel });
  const chip = (words: string) => chips.getByRole("button", { name: new RegExp(`^${words}`) });
  const cards = page.locator("main .adm-card-grid > li");

  // The mock's three dishes: none hidden, two without a verified card, none with a photo.
  await expect(chip(ru.dishes.allStatuses)).toHaveAttribute("aria-pressed", "true");
  await expect(chip(ru.dishes.allStatuses).locator(".adm-chip-count")).toHaveText("3");
  await expect(chip(ru.dishes.filters["no-card"]).locator(".adm-chip-count")).toHaveText("2");
  await expect(chip(ru.dishes.filters.hidden).locator(".adm-chip-count")).toHaveText("0");

  await chip(ru.dishes.filters["no-card"]).click();
  await expect(chip(ru.dishes.filters["no-card"])).toHaveAttribute("aria-pressed", "true");
  await expect(chip(ru.dishes.allStatuses)).toHaveAttribute("aria-pressed", "false");
  await expect(cards).toHaveCount(2);
  await expect(page).toHaveURL(/\?status=no-card$/);
  await expect(page.getByText(ru.dishes.countOf(2, 3))).toBeVisible();

  // The search narrows the counts too.
  await page.getByRole("searchbox", { name: ru.dishes.searchLabel }).fill("омлет");
  await expect(chip(ru.dishes.allStatuses).locator(".adm-chip-count")).toHaveText("1");
  await expect(chip(ru.dishes.filters["no-card"]).locator(".adm-chip-count")).toHaveText("1");
  await expect(cards).toHaveCount(1);

  // A reload keeps the chip (the address carries it).
  await page.reload();
  await expect(chip(ru.dishes.filters["no-card"])).toHaveAttribute("aria-pressed", "true");

  // The chosen chip is the filled control (forest): its background is the accent's.
  const filled = await chip(ru.dishes.filters["no-card"]).evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--adm-accent)";
    node.closest(".admin, body")!.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return { background: getComputedStyle(node).backgroundColor, accent };
  });
  expect(filled.background).toBe(filled.accent);

  // On a phone the chips are one row that scrolls sideways in its fading frame, declared as a scroller.
  if (isMobile) {
    const row = page.locator(".adm-chips");
    await expect(row).toHaveAttribute("data-scroll-x", "");
    expect(await row.evaluate((node) => getComputedStyle(node).overflowX)).toBe("auto");
    const tops = await row.locator("> button").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
    expect(new Set(tops).size, "one row of chips").toBe(1);
  }

  // Tech cards: All / Ready / Not ready chips; the shown rows follow the chosen one.
  await page.goto(adminURL("/tech-cards"));
  const tc = ru.techCards;
  const cardChips = page.getByRole("group", { name: tc.filterLabel });
  const count = async (words: string) =>
    Number(await cardChips.getByRole("button", { name: new RegExp(`^${words}`) }).locator(".adm-chip-count").textContent());
  expect(await count(tc.filters.all)).toBe(3);
  const ready = await count(tc.filters.ready);
  expect(ready + (await count(tc.filters.incomplete))).toBe(3);
  await cardChips.getByRole("button", { name: new RegExp(`^${tc.filters.ready}`) }).click();
  await expect(page).toHaveURL(/\?status=ready$/);
  await expect(page.locator('tbody input[type="checkbox"][name="id"]')).toHaveCount(ready);
});

// ---------- slice 6: orders, deliveries and customers ----------

/** The middle of an element's box, rounded: two controls on one row share it. */
async function middle(element: Locator) {
  const box = (await element.boundingBox())!;
  return Math.round(box.y + box.height / 2);
}

test("orders: the search takes the toolbar's row and New order sits at its right end, on a phone and on wide windows", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  const windows = isMobile ? [null] : [OWNER_WINDOW, LAPTOP_WINDOW];
  for (const window of windows) {
    if (window) await page.setViewportSize(window);
    await page.goto(adminURL("/orders"));
    const toolbar = page.locator("main .adm-list-toolbar");
    const search = toolbar.getByRole("searchbox", { name: ru.orders.searchLabel });
    const add = toolbar.getByRole("link", { name: ru.orders.add });
    await expect(search).toBeVisible();
    await expect(add).toHaveAttribute("href", "/orders/new");
    // The button is the list's own now, not the bar's; the statuses are still the bar's tabs with their counts.
    await expect(page.locator(".adm-topbar").getByRole("link", { name: ru.orders.add })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: ru.orders.statusesAria }).locator(".adm-count").first()).toBeVisible();

    await entranceSettled(page);
    const bar = (await toolbar.boundingBox())!;
    const field = (await search.boundingBox())!;
    const button = (await add.boundingBox())!;
    const label = `${window ? window.width : "phone"}`;
    expect(await middle(search), `${label}: one row`).toBe(await middle(add));
    expect(button.x + button.width, `${label}: the button at the right end`).toBeCloseTo(bar.x + bar.width, 0);
    expect(field.width, `${label}: the search takes the rest of the row`).toBeGreaterThan(bar.width - button.width - 24);
    // On a phone: a 44 px target, its words hidden (the link's name), so the icon alone shows.
    if (isMobile) {
      expect(button.height, "under a finger").toBeGreaterThanOrEqual(44);
      expect(button.width, "the icon alone").toBeLessThan(64);
    } else {
      await expect(add).toContainText(ru.orders.add);
    }
  }
});

test("customers: four headline counts roll into place over the search, which takes the toolbar's row", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  if (!isMobile) await page.setViewportSize(OWNER_WINDOW);
  await page.goto(adminURL("/customers"));
  const tiles = page.locator("main .adm-stat-grid").first().locator("> *");
  // Each figure is a rolling number whose real text is the count (the mock has no customers: 0), read once. Wait for
  // them before the entrance: the loading skeleton (customers/loading.tsx) is a row of four tiles too, and it does not
  // rise, so settling on it would leave the real tiles mid-rise when they are measured below.
  await expect(tiles.locator(".adm-stat [data-rolling-number]")).toHaveCount(4);
  await expect(tiles).toHaveCount(4);
  await entranceSettled(page);
  await expect(tiles.first()).toContainText(ru.nav.customers);
  for (const [i, words] of [ru.customers.filters.active, ru.customers.filters.ending, ru.customers.filters.new].entries()) {
    await expect(tiles.nth(i + 1)).toContainText(words);
  }
  for (const text of await tiles.locator(".adm-stat").allInnerTexts()) expect(text.trim()).toBe("0");
  // Plain figures, not a second filter: the bar's tabs are the filter.
  await expect(tiles.locator("a")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: ru.customers.filtersAria }).getByRole("link")).toHaveCount(5);

  const toolbar = page.locator("main .adm-list-toolbar");
  const search = toolbar.getByRole("searchbox", { name: ru.customers.searchLabel });
  const bar = (await toolbar.boundingBox())!;
  expect((await search.boundingBox())!.width, "the search is the whole row").toBeGreaterThan(bar.width - 1);
  const grid = (await page.locator("main .adm-stat-grid").first().boundingBox())!;
  expect(bar.y, "under the figures").toBeGreaterThan(grid.y + grid.height);
  if (!isMobile) {
    const tops = await tiles.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
    expect(new Set(tops).size, "four across a wide window").toBe(1);
  }
});

test("deliveries: the day's three figures are rolling numbers", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/deliveries"));
  const figures = page.locator("main .adm-stat-grid").first().locator(".adm-stat");
  await expect(figures).toHaveCount(3);
  await expect(figures.locator("[data-rolling-number]")).toHaveCount(3);
  for (const text of await figures.allInnerTexts()) expect(text.trim()).toBe("0");
});
