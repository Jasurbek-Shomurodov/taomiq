import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { inspectFit, type FitReport } from "./admin-fit";
import { expect, test } from "./fixtures";
import { SCREEN, clippedItems, entranceSettled, settle } from "./iphone-checks";

/**
 * The back office on an iPhone (docs/plans/admin-ux-pass.md, slice 2): Safari's engine (WebKit) on the phone's visible
 * area with Safari's bars (393 × 660), signed in as the made-up owner on admin.localhost against the local Supabase
 * mock. Runs only in the `account-iphone` project (playwright.config.ts). Every page of the list is read once it has
 * settled; the panel's frame is pinned and only <main> scrolls, and none of these numbers depends on how far.
 *
 * - No sideways scroll of the page or of <main>.
 * - Nothing in the page column reaches past the right edge of the screen, unless a box that itself fits clips or
 *   scrolls it (the menu's level strip).
 * - The top-bar title shows its whole text, on one line or two, inside the bar (slice 5, A3).
 * - No words are cut with an ellipsis or a line clamp, no field cuts its value or its placeholder, and nothing inside
 *   <main> scrolls sideways unless it is declared (data-scroll-x); the folded page intro is the one fold that stays.
 *   Controls of one row share a centre line, and labelled fields side by side start level (slice 5; ./admin-fit.ts).
 * - A top-bar button of the page shows its icon alone and still has a name.
 * - Buttons, links, selects, fields and tabs are at least 44 px tall, and not under 32 px wide unless they are a
 *   field (the rules of scripts/qa-sweep.mjs). A link inside running text is exempt (WCAG 2.5.8).
 * - A tick or a switch is drawn by the kit, not the browser, and what takes its tap (the box with its label row) is
 *   at least 44 px both ways (slice 3, F1).
 * - No browser file control shows ("Choose File No file chosen"): the picker is there, undrawn, and its button is at
 *   least 44 px tall (slice 3, F2).
 * - A row of stat tiles keeps every tile's content inside the tile.
 * - No doubled full stop in the page's text ("2026 г..").
 * - Rows that scroll sideways keep their items whole from top to bottom.
 *
 * Then one test per finding of the slices (P1–P6, F1, F2, A1–A12), and the pages again in Uzbek and English
 * (the mock's "staff-uz-" and "staff-en-" sessions), Uzbek's words being the longest. Each check was proved once by planting
 * its bug.
 */
const ru = getAdminDictionary("ru");
const PAGES = [
  "/",
  "/requests",
  "/orders",
  "/orders/new",
  "/deliveries",
  "/kitchen",
  "/menu",
  "/dishes",
  "/dishes/new",
  "/tech-cards",
  "/nutrition-check",
  "/ingredients",
  "/programs",
  "/finance",
  "/reports",
  "/settings",
];
/** The smallest side of a control under a finger. */
const TAP = 44;

type PanelReport = {
  coarse: boolean;
  sideways: { page: number; main: number };
  pastEdge: string[];
  barButtons: string[];
  smallTargets: string[];
  tiles: { count: number; rows: number; spilled: string[] }[];
  doubledStops: string[];
  boxes: { count: number; problems: string[] };
  filePickers: { count: number; problems: string[] };
};

/** Runs in the page: everything the per-page test asserts, read in one pass. Self-contained (serialised into the page). */
function inspectPanel(tap: number): PanelReport {
  const screen = window.innerWidth;
  const main = document.querySelector<HTMLElement>("main")!;
  const column = main.querySelector<HTMLElement>(".adm-page")!;
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  };
  const name = (el: Element) => {
    const text = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || el.getAttribute("name") || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    const classes = String(el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
    return `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ""} "${text}"`;
  };

  // Past the right edge: the outermost elements only, and not what a box that fits clips or scrolls.
  const heldByFittingBox = (el: Element) => {
    for (let up = el.parentElement; up && up !== main; up = up.parentElement) {
      if (getComputedStyle(up).overflowX !== "visible" && up.getBoundingClientRect().right <= screen + 0.5) return true;
    }
    return false;
  };
  const past = new Set<Element>();
  for (const el of Array.from(column.querySelectorAll("*"))) {
    if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
    const box = el.getBoundingClientRect();
    // Visually hidden text (sr-only, a bar label) is a 1 px box.
    if (box.width <= 1 || box.height <= 1 || box.right <= screen + 0.5) continue;
    if (!shown(el) || heldByFittingBox(el)) continue;
    if (el.parentElement && past.has(el.parentElement)) {
      past.add(el);
      continue;
    }
    past.add(el);
  }
  const pastEdge = Array.from(past)
    .filter((el) => !el.parentElement || !past.has(el.parentElement))
    .map((el) => `${name(el)}: right edge at ${Math.round(el.getBoundingClientRect().right)} px`);

  // The page's buttons in the bar: the icon alone, and a name.
  const barButtons: string[] = [];
  for (const el of Array.from(document.querySelectorAll(".adm-topbar-trail .adm-btn"))) {
    if (!shown(el)) continue;
    const box = el.getBoundingClientRect();
    const label = (el.getAttribute("aria-label") || el.textContent || "").trim();
    if (!el.querySelector("svg")) barButtons.push(`${name(el)}: no icon`);
    else if (box.width > 48) barButtons.push(`${name(el)}: ${Math.round(box.width)} px wide, its label is showing`);
    if (!label) barButtons.push(`${name(el)}: no accessible name`);
  }

  // Tap targets (the rules of scripts/qa-sweep.mjs). Ticks, switches and file pickers have their own checks below;
  // a radio is a visually hidden input inside its card.
  const smallTargets: string[] = [];
  const controls = Array.from(
    document.querySelectorAll<HTMLElement>(
      'a[href], button, summary, select, [role="button"], [role="tab"], [role="link"], input:not([type="hidden"]), textarea',
    ),
  ).filter((el) => shown(el) && !el.closest('[aria-hidden="true"], [inert]') && !(el as HTMLButtonElement).disabled);
  for (const el of controls) {
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute("type") ?? "";
    if (tag === "input" && (type === "checkbox" || type === "radio" || type === "file" || el.classList.contains("sr-only"))) continue;
    // Safari on a Mac draws a list box at its own height whatever the page asks (its computed min-height is the
    // theme's, not the sheet's); an iPhone does not. The list boxes are measured in Chromium (admin-layout.spec.ts).
    if (tag === "select" && getComputedStyle(el).appearance !== "none") continue;
    const inline =
      tag === "a" &&
      getComputedStyle(el).display.startsWith("inline") &&
      el.parentElement !== null &&
      Array.from(el.parentElement.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 1);
    if (inline) continue;
    const box = el.getBoundingClientRect();
    const field = tag === "input" || tag === "textarea" || tag === "select";
    // Height is what a thumb misses; a short word may be narrower than it is tall, down to 32 px.
    if (box.height < tap - 0.5 || (!field && box.width < 32)) {
      smallTargets.push(`${name(el)} ${Math.round(box.width)}×${Math.round(box.height)}`);
    }
  }

  // Stat tile rows: how many rows the tiles take, and anything that runs out of its tile.
  const tiles = Array.from(document.querySelectorAll(".adm-page .adm-stat-grid"))
    .filter(shown)
    .map((grid) => {
      const items = Array.from(grid.children).filter(shown);
      const spilled: string[] = [];
      for (const item of items) {
        const outer = item.getBoundingClientRect();
        for (const inner of Array.from(item.querySelectorAll("*"))) {
          if (inner.closest("svg") && inner.tagName.toLowerCase() !== "svg") continue;
          const box = inner.getBoundingClientRect();
          if (box.width <= 1 || !shown(inner)) continue;
          if (box.right > outer.right + 0.5 || box.left < outer.left - 0.5) spilled.push(name(inner));
        }
      }
      return { count: items.length, rows: new Set(items.map((item) => Math.round(item.getBoundingClientRect().top))).size, spilled };
    });

  // Ticks and switches: the kit draws them (appearance: none), and the box together with its label is a 44 px target.
  const boxes = { count: 0, problems: [] as string[] };
  for (const el of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))) {
    if (!shown(el) || el.closest('[aria-hidden="true"], [inert]')) continue;
    boxes.count += 1;
    const labels = Array.from(el.labels ?? []).filter(shown);
    const words = (el.getAttribute("aria-label") || labels[0]?.innerText || el.name).replace(/\s+/g, " ").trim().slice(0, 40);
    if (getComputedStyle(el).appearance !== "none") boxes.problems.push(`"${words}": the browser's own box`);
    const areas = [el, ...labels].map((part) => part.getBoundingClientRect());
    const width = Math.max(...areas.map((area) => area.width));
    const height = Math.max(...areas.map((area) => area.height));
    if (width < tap - 0.5 || height < tap - 0.5) boxes.problems.push(`"${words}": ${Math.round(width)}×${Math.round(height)} under a finger`);
  }

  // File pickers: the browser's control is not drawn (a 1 px box), and a button that is its label opens it.
  const filePickers = { count: 0, problems: [] as string[] };
  for (const el of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))) {
    if (!el.checkVisibility() || el.closest('[aria-hidden="true"], [inert]')) continue;
    filePickers.count += 1;
    const box = el.getBoundingClientRect();
    const buttons = Array.from(el.labels ?? []).filter((label) => shown(label) && label.classList.contains("adm-btn"));
    const words = (buttons[0]?.innerText || el.getAttribute("aria-label") || el.id).replace(/\s+/g, " ").trim().slice(0, 40);
    if (box.width > 1.5 || box.height > 1.5) {
      filePickers.problems.push(`"${words}": the browser's file control shows, ${Math.round(box.width)}×${Math.round(box.height)}`);
    }
    if (buttons.length === 0) filePickers.problems.push(`"${words}": no button opens the picker`);
    for (const button of buttons) {
      const area = button.getBoundingClientRect();
      if (area.height < tap - 0.5) filePickers.problems.push(`"${words}": the button is ${Math.round(area.height)} px tall`);
    }
  }

  const doubledStops = (column.innerText.match(/[^\n.…]{0,24}(?<![.…])\.\.(?![.…])[^\n]{0,12}/g) ?? []).map((found) => found.trim());

  return {
    coarse: matchMedia("(pointer: coarse)").matches,
    sideways: { page: document.documentElement.scrollWidth - screen, main: main.scrollWidth - main.clientWidth },
    pastEdge,
    barButtons,
    smallTargets,
    tiles,
    doubledStops,
    boxes,
    filePickers,
  };
}

/**
 * Signs in as the made-up owner and opens a panel page, settled: streamed parts in, the top bar filled. `locale` is
 * the owner's language: the mock's "staff-uz-" and "staff-en-" sessions read in Uzbek and English.
 */
async function open(page: Page, adminURL: (path?: string) => string, path: string, tag: string, locale: "ru" | "uz" | "en" = "ru") {
  const session = `staff-${locale === "ru" ? "" : `${locale}-`}iphone-${tag.replace(/\W+/g, "-").slice(0, 60)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL(path));
  expect(response?.status()).toBe(200);
  await settle(page);
  await expect(page.locator(".adm-page [aria-busy=true], .adm-page .adm-skeleton")).toHaveCount(0);
  // The bar's slots fill when the page's scripts have run: React has taken over the bar.
  await page.waitForFunction(() => {
    const bar = document.querySelector(".adm-topbar");
    return bar !== null && Object.keys(bar).some((key) => key.startsWith("__reactFiber"));
  });
  // Two frames: the slots' portals are in, and the intro and the title have been measured.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 150)))));
}

test.beforeEach(async ({ page }) => {
  expect(page.viewportSize(), "the iPhone's visible area").toEqual(SCREEN);
});

/** Slice 5 on one settled page: the title and every word whole, no undeclared sideways scroller, rows lined up. */
function expectWhole(fit: FitReport, where: string) {
  expect.soft(fit.title.text.length, `${where}: the bar has a title`).toBeGreaterThan(0);
  expect.soft(fit.title.whole, `${where}: the title "${fit.title.text}" is cut`).toBe(true);
  expect.soft(fit.title.lines, `${where}: the title "${fit.title.text}" takes one line or two`).toBeLessThanOrEqual(2);
  expect.soft(fit.title.insideBar, `${where}: the title "${fit.title.text}" stays inside the bar`).toBe(true);
  expect.soft(fit.cut, `${where}: words cut sideways`).toEqual([]);
  expect.soft(fit.clamped, `${where}: words cut by a clamp or a fixed height`).toEqual([]);
  expect.soft(fit.scrollers, `${where}: undeclared sideways scrollers inside <main>`).toEqual([]);
  expect.soft(fit.offCentre, `${where}: controls of one row off its centre line`).toEqual([]);
  expect.soft(fit.fieldRows, `${where}: fields of one row that do not start level`).toEqual([]);
  expect.soft(fit.headings, `${where}: a table header aligned unlike its cells`).toEqual([]);
  expect.soft(fit.insets, `${where}: a panel's head, rows and table start at different insets`).toEqual([]);
}

for (const path of PAGES) {
  test(`admin iphone: ${path} fits the screen, keeps its title and its tap targets`, async ({ page, adminURL }, info) => {
    await open(page, adminURL, path, info.title);
    const report = await page.evaluate(inspectPanel, TAP);
    expect(report.coarse, "a finger, not a mouse").toBe(true);

    // Soft: one run names every finding of the page, not only the first.
    expect.soft(report.sideways.page, "the page scrolls sideways").toBeLessThanOrEqual(0);
    expect.soft(report.sideways.main, "<main> scrolls sideways").toBeLessThanOrEqual(0);
    expect.soft(report.pastEdge, "elements past the right edge of the screen").toEqual([]);
    const fit = await page.evaluate(inspectFit);
    expectWhole(fit, path);
    expect.soft(report.barButtons, "top-bar buttons that are not an icon with a name").toEqual([]);
    expect.soft(report.smallTargets, `controls under ${TAP} px`).toEqual([]);
    expect.soft(report.tiles.flatMap((row) => row.spilled), "content running out of a stat tile").toEqual([]);
    expect.soft(report.doubledStops, "doubled full stops").toEqual([]);
    expect.soft(report.boxes.problems, "ticks and switches the kit does not draw, or under 44 px").toEqual([]);
    expect.soft(report.filePickers.problems, "file pickers showing the browser's control").toEqual([]);
    expect.soft(await clippedItems(page), "row items clipped at the top or bottom").toEqual([]);
  });
}

/** P1: two tiles share a row, and an odd last tile takes the whole row. */
test("admin iphone: stat tiles sit two to a row", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/", info.title);
  const orders = page.locator(".adm-stat-grid").first();
  const tiles = orders.locator("> *");
  await expect(tiles).toHaveCount(4);
  const boxes = await tiles.evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { top: Math.round(box.top), width: Math.round(box.width), padding: getComputedStyle(node).paddingLeft };
    }),
  );
  expect(new Set(boxes.map((box) => box.top)).size, "four tiles in two rows").toBe(2);
  for (const box of boxes) {
    expect(box.width, "half a row each").toBeLessThan(SCREEN.width / 2);
    expect(box.padding).toBe("12px");
  }
  await expect(orders.locator(".adm-stat").first()).toHaveCSS("font-size", "21px");
  await expect(orders.locator(".adm-stat-chip").first()).toHaveCSS("width", "28px");

  // Three tiles: the third is alone on its row and as wide as the row.
  await open(page, adminURL, "/deliveries", info.title);
  const sheet = page.locator(".adm-stat-grid").first();
  await expect(sheet.locator("> *")).toHaveCount(3);
  const row = (await sheet.boundingBox())!;
  const last = (await sheet.locator("> *").last().boundingBox())!;
  const first = (await sheet.locator("> *").first().boundingBox())!;
  expect(first.width, "the first tile is half the row").toBeLessThan(row.width / 2);
  expect(last.width, "the odd last tile spans the row").toBeGreaterThan(row.width - 1);
});

/**
 * docs/plans/warm-wide-motion.md, slice 6: on the iPhone the orders' search and "New order" (its icon) share the
 * toolbar's row, and the customers' four counts sit two to a row above the search.
 */
test("admin iphone: the orders' toolbar is one row, the customers' counts two to a row", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/orders", info.title);
  const toolbar = page.locator("main .adm-list-toolbar");
  const search = (await toolbar.getByRole("searchbox", { name: ru.orders.searchLabel }).boundingBox())!;
  const add = (await toolbar.getByRole("link", { name: ru.orders.add }).boundingBox())!;
  expect(Math.round(search.y + search.height / 2), "one row").toBe(Math.round(add.y + add.height / 2));
  expect(add.width, "the icon alone, its words hidden").toBeLessThan(64);
  expect(add.height).toBeGreaterThanOrEqual(TAP);
  expect(search.width, "the search takes the rest").toBeGreaterThan(SCREEN.width - 32 - add.width - 16);

  await open(page, adminURL, "/customers", info.title);
  const tiles = page.locator("main .adm-stat-grid").first().locator("> *");
  await expect(tiles.locator("[data-rolling-number]")).toHaveCount(4);
  await expect(tiles).toHaveCount(4);
  // The tiles rise in one after another: measure them once they have.
  await entranceSettled(page);
  const boxes = await tiles.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  expect(new Set(boxes).size, "four counts in two rows").toBe(2);
});

/** P2: the day switcher has the strip under the bar to itself, and the page's button is its icon. */
test("admin iphone: the kitchen's day switcher takes the row under the bar", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/kitchen", info.title);
  const bar = (await page.locator(".adm-topbar").boundingBox())!;
  const heading = (await page.locator(".adm-topbar-title").boundingBox())!;
  const switcher = page.getByRole("group", { name: ru.kitchen.switcher });
  const group = (await switcher.boundingBox())!;
  expect(group.y, "under the title's row").toBeGreaterThanOrEqual(heading.y + heading.height);
  expect(group.width, "the whole row").toBeGreaterThan(bar.width - 40);
  const field = (await switcher.getByLabel(ru.kitchen.date).boundingBox())!;
  expect(field.height, "the date field under a finger").toBeGreaterThanOrEqual(TAP);
  expect(field.width, "the date field takes the room between the arrows").toBeGreaterThan(200);

  const print = page.locator(".adm-topbar-trail").getByRole("button", { name: ru.kitchen.print });
  await expect(print).toBeVisible();
  expect((await print.boundingBox())!.width, "the print button is its icon").toBeLessThanOrEqual(48);
});

/**
 * P3 and A8: the period's presets wrap onto rows of their own instead of scrolling (every choice on the screen, each
 * 44 px), From and To share a row and show their whole date, in the three languages.
 */
test("admin iphone: the reports' period filter stays on the screen", async ({ page, adminURL }, info) => {
  for (const locale of ["ru", "uz", "en"] as const) {
    const words = getAdminDictionary(locale).reports.period;
    await open(page, adminURL, "/reports", info.title, locale);
    const picker = page.getByRole("group", { name: words.aria });
    const presets = picker.getByRole("navigation", { name: words.presetsAria });
    expect(await presets.evaluate((row) => row.scrollWidth - row.clientWidth), `${locale}: the presets do not scroll sideways`).toBeLessThanOrEqual(0);
    const options = await presets.locator("a").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { top: Math.round(box.top), right: box.right, height: box.height, cut: node.scrollWidth > node.clientWidth + 1 };
      }),
    );
    expect(new Set(options.map((option) => option.top)).size, `${locale}: the presets take more than one row`).toBeGreaterThan(1);
    for (const option of options) {
      expect(option.height, `${locale}: a preset under a finger`).toBeGreaterThanOrEqual(TAP);
      expect(option.right, `${locale}: a preset ends on the screen`).toBeLessThanOrEqual(SCREEN.width);
      expect(option.cut, `${locale}: a preset shows its whole word`).toBe(false);
    }

    const fields = [
      picker.locator(".adm-date:has(input[name=from]) > input[type=text]"),
      picker.locator(".adm-date:has(input[name=to]) > input[type=text]"),
    ];
    const [from, to] = [(await fields[0].boundingBox())!, (await fields[1].boundingBox())!];
    expect(Math.abs(from.y - to.y), `${locale}: From and To share a row`).toBeLessThan(2);
    expect(to.x + to.width, `${locale}: To ends on the screen`).toBeLessThanOrEqual(SCREEN.width);
    for (const field of fields) {
      expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(TAP);
      // The whole date, calendar button aside (in Uzbek the label beside the field left 71 px for 87 px of date).
      expect(await field.evaluate((node) => node.scrollWidth - node.clientWidth), `${locale}: the field shows its whole date`).toBeLessThanOrEqual(1);
    }
  }

  // The note under the filter wraps inside the screen (it was laid out 600 px wide and cut).
  const note = (await page.locator(".adm-page .adm-intro-text").first().boundingBox())!;
  expect(note.x + note.width).toBeLessThanOrEqual(SCREEN.width);

  // The page tabs in the strip under the bar are the one row that scrolls: its edge fades where it has more.
  const tabs = page.locator(".adm-topbar-tabs .adm-scroll-fade");
  await expect(tabs).toHaveAttribute("data-fade-end", "");
  await expect(tabs).not.toHaveAttribute("data-fade-start", "");
  expect(await tabs.evaluate((node) => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage), "the edge fades").toContain("gradient");
  await tabs.locator("> *").first().evaluate((row) => row.scrollTo({ left: row.scrollWidth, behavior: "instant" }));
  await expect(tabs).toHaveAttribute("data-fade-start", "");
  await expect(tabs).not.toHaveAttribute("data-fade-end", "");
});

/** P4: the category list has its own row under the search. */
test("admin iphone: the ingredients' category list takes a row of its own", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/ingredients", info.title);
  const search = (await page.getByRole("searchbox", { name: ru.ingredients.searchLabel }).boundingBox())!;
  const category = (await page.getByLabel(ru.ingredients.categoryLabel).boundingBox())!;
  expect(category.y, "under the search").toBeGreaterThanOrEqual(search.y + search.height);
  expect(category.width, "most of the row, not a 30 px box").toBeGreaterThan(search.width * 0.8);
});

/** P5: a page's intro is two lines with a toggle that opens the rest. */
test("admin iphone: a page intro is two lines until it is opened", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/ingredients", info.title);
  const intro = page.locator(".adm-page .adm-intro").first();
  const text = intro.locator(".adm-intro-text");
  const toggle = intro.getByRole("button", { name: ru.shell.intro.more });
  await expect(text).toHaveText(ru.ingredients.lead);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const lines = (box: { height: number }, lineHeight: number) => Math.round(box.height / lineHeight);
  const lineHeight = await text.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
  expect(lines((await text.boundingBox())!, lineHeight), "two lines while closed").toBe(2);
  expect((await toggle.boundingBox())!.height, "the toggle under a finger").toBeGreaterThanOrEqual(TAP);

  await toggle.tap();
  const less = intro.getByRole("button", { name: ru.shell.intro.less });
  await expect(less).toHaveAttribute("aria-expanded", "true");
  expect(lines((await text.boundingBox())!, lineHeight), "the whole text once opened").toBeGreaterThan(2);
  expect(await text.evaluate((node) => node.scrollHeight - node.clientHeight), "nothing is cut once opened").toBeLessThanOrEqual(1);
  await less.tap();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(lines((await text.boundingBox())!, lineHeight)).toBe(2);
});

/** P6: the short tab is 44 px under a finger; C1: one full stop after the year. */
test("admin iphone: the Year tab is 44 px, and the month note has one full stop", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/finance", info.title);
  const year = (await page.locator(".adm-topbar-tabs").getByRole("link", { name: ru.finance.tabs.year, exact: true }).boundingBox())!;
  expect(year.width, "the Year tab").toBeGreaterThanOrEqual(TAP);
  expect(year.height).toBeGreaterThanOrEqual(TAP);
  const note = await page.locator(".adm-page .adm-intro-text").first().innerText();
  // The date's year ends the sentence (lib/dates.ts: "14 дек. 2026"): one full stop, then the next sentence.
  expect(note).toMatch(/\d{4}\.\s\S/);
  expect(note).not.toContain("..");
});

/**
 * F1 and F2 on every form that has a tick, a switch or a photo: the pages of the list above, and the editors that are
 * not on it. Each row says how many it must find, so a page that lost its controls does not pass by having none.
 */
const CONTROL_PAGES: { path: string; boxes: number; pickers: number; open?: (page: Page) => Promise<void> }[] = [
  // "From the tech card", ten allergens, "active" and "verified"; the photo.
  { path: "/dishes/new", boxes: 13, pickers: 1 },
  // Per program: "show on the site" and one switch per calorie level; its photo.
  { path: "/programs", boxes: 2, pickers: 1 },
  // The eight kinds of Telegram message.
  { path: "/settings", boxes: 8, pickers: 0 },
  // A switch per promotion (the mock's seven).
  { path: "/promotions", boxes: 7, pickers: 0 },
  // Four lengths, one program and "on".
  { path: "/promotions/new", boxes: 6, pickers: 0 },
  // "Print with cost", "select all" and three dishes.
  { path: "/tech-cards", boxes: 5, pickers: 0 },
  { path: "/ingredients/new", boxes: 1, pickers: 0 },
  {
    path: "/ingredients",
    boxes: 1,
    pickers: 0,
    open: async (page) => {
      const tc = ru.ingredients.categories;
      await page.getByRole("button", { name: tc.editAria("Упаковка") }).filter({ visible: true }).first().tap();
      await expect(page.getByRole("checkbox", { name: tc.isFood })).toBeVisible();
    },
  },
  { path: "/equipment/new", boxes: 0, pickers: 1 },
];

for (const form of CONTROL_PAGES) {
  test(`admin iphone: ${form.path} draws its ticks, switches and photo button, 44 px under a finger`, async ({ page, adminURL }, info) => {
    await open(page, adminURL, form.path, info.title);
    await form.open?.(page);
    const report = await page.evaluate(inspectPanel, TAP);
    expect.soft(report.boxes.count, "ticks and switches on the page").toBeGreaterThanOrEqual(form.boxes);
    expect.soft(report.boxes.problems, "ticks and switches the kit does not draw, or under 44 px").toEqual([]);
    expect.soft(report.filePickers.count, "photo pickers on the page").toBeGreaterThanOrEqual(form.pickers);
    expect.soft(report.filePickers.problems, "file pickers showing the browser's control").toEqual([]);
    expect.soft(report.sideways.main, "<main> scrolls sideways").toBeLessThanOrEqual(0);
    expect.soft(report.pastEdge, "elements past the right edge of the screen").toEqual([]);
  });
}

/** F1: the whole row is the switch's label, the switch is 44 × 26 at its end, and it still posts as a checkbox. */
test("admin iphone: a switch flips from anywhere on its row", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/dishes/new", info.title);
  const verified = page.getByRole("checkbox", { name: ru.dish.verified });
  const row = page.locator("label.adm-switch-row").filter({ has: verified });
  await expect(verified).toHaveAttribute("name", "verified");
  await expect(verified).not.toBeChecked();
  const track = (await verified.boundingBox())!;
  const area = (await row.boundingBox())!;
  expect([track.width, track.height], "the switch").toEqual([44, 26]);
  expect(area.height, "the row under a finger").toBeGreaterThanOrEqual(TAP);
  expect(track.x + track.width, "the switch ends the row").toBeGreaterThan(area.x + area.width - 1);
  const off = await verified.evaluate((node) => getComputedStyle(node).backgroundColor);

  // The words, at the far end from the switch.
  await row.tap({ position: { x: 12, y: area.height / 2 } });
  await expect(verified).toBeChecked();
  await expect(verified, "on is the accent: forest").toHaveCSS("background-color", "rgb(24, 60, 52)");
  expect(off, "off is a grey, not the accent").not.toBe("rgb(24, 60, 52)");
  await verified.tap();
  await expect(verified).not.toBeChecked();

  // The keyboard: focus shows a ring, Space flips it.
  await verified.focus();
  await page.keyboard.press("Space");
  await expect(verified).toBeChecked();
  expect(await verified.evaluate((node) => node.matches(":focus-visible") && getComputedStyle(node).outlineStyle), "a focus ring").toBe("solid");

  // A tick: the 18 px box, and its row takes the tap.
  const milk = page.getByRole("checkbox", { name: "Молоко", exact: true });
  const box = (await milk.boundingBox())!;
  expect([box.width, box.height], "the tick").toEqual([18, 18]);
  const tickRow = page.locator("label.adm-check-row").filter({ has: milk });
  const tickArea = (await tickRow.boundingBox())!;
  expect(tickArea.height, "the tick's row under a finger").toBeGreaterThanOrEqual(TAP);
  // The far top corner of the row, well off the box.
  await tickRow.tap({ position: { x: tickArea.width - 4, y: 4 } });
  await expect(milk).toBeChecked();
  await expect(milk).toHaveAttribute("name", "allergens");
  await expect(milk).toHaveAttribute("value", "milk");
});

/** F1: a tick with no words (a table's row) is tapped through the 44 px square around it. */
test("admin iphone: a tech card is ticked through the square around its box", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/tech-cards", info.title);
  const tc = ru.techCards;
  const all = page.getByRole("checkbox", { name: tc.selectAll });
  const square = page.locator("label.adm-check-hit").filter({ has: all });
  const area = (await square.boundingBox())!;
  expect([area.width, area.height], "the square").toEqual([44, 44]);
  // A corner of the square, well off the 18 px box.
  await square.tap({ position: { x: 4, y: 4 } });
  await expect(all).toBeChecked();
  const rows = page.locator('tbody input[type="checkbox"][name="id"]');
  await expect(rows).toHaveCount(3);
  for (const tick of await rows.all()) await expect(tick).toBeChecked();
  await expect(page.getByRole("button", { name: tc.printSelected(3) })).toBeEnabled();
});

/** F2: the photo is picked with the kit's button, in the panel's language; the browser's control is not drawn. */
test("admin iphone: the dish photo is picked with a button", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/dishes/new", info.title);
  const panel = page.locator(".adm-panel").filter({ has: page.getByRole("heading", { name: ru.dish.photo }) });
  const picker = panel.locator('input[type="file"]');
  await expect(picker).toHaveCount(1);
  await expect(picker).toHaveAccessibleName(ru.dish.choosePhoto);
  await expect(picker).toHaveAttribute("accept", "image/*");
  const control = (await picker.boundingBox())!;
  expect(Math.max(control.width, control.height), "the browser's control is not drawn").toBeLessThanOrEqual(1.5);
  const button = panel.locator("label.adm-btn", { hasText: ru.dish.choosePhoto });
  await expect(button).toBeVisible();
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(TAP);
  await expect(panel).toContainText(ru.dish.noPhoto);
  await expect(panel).toContainText(ru.dish.photoHint);
  // The form still posts the photo's address as photo_url (empty: no photo).
  await expect(page.locator('#dish-form input[type="hidden"][name="photo_url"]')).toHaveValue("");
  // The button is the picker's label: a tap on it opens the file chooser.
  const chooser = page.waitForEvent("filechooser");
  await button.tap();
  expect((await chooser).isMultiple()).toBe(false);
});

// ---------- slice 5: every element shown in full, and lined up ----------

const DISH = "e2e00000-0000-4000-8000-0000000000d1";
const INGREDIENT = "e2e00000-0000-4000-8000-000000000001";
/** The pages read again in Uzbek, whose words are longer than the Russian ones: lists, forms, tabs and reports. */
const WORDY_PAGES = [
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
  `/ingredients/${INGREDIENT}`,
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
  "/reports?tab=programs",
  "/settings",
  "/team",
  "/audit",
];

for (const locale of ["uz", "en"] as const) {
  test(`admin iphone: in ${locale === "uz" ? "Uzbek" : "English"} every page shows its words whole and scrolls only down`, async ({ page, adminURL }, info) => {
    test.slow();
    for (const path of WORDY_PAGES) {
      await open(page, adminURL, path, info.title, locale);
      const sideways = await page.evaluate(() => {
        const main = document.querySelector("main")!;
        return Math.max(document.documentElement.scrollWidth - window.innerWidth, main.scrollWidth - main.clientWidth);
      });
      expect.soft(sideways, `${path}: the page scrolls sideways`).toBeLessThanOrEqual(0);
      expectWhole(await page.evaluate(inspectFit), path);
    }
  });
}

/** Pages off the first list, in Russian: detail pages and the other tabs. */
test("admin iphone: detail pages and the other tabs show their words whole", async ({ page, adminURL }, info) => {
  test.slow();
  const listed = new Set(PAGES);
  for (const path of WORDY_PAGES.filter((page) => !listed.has(page))) {
    await open(page, adminURL, path, info.title);
    expectWhole(await page.evaluate(inspectFit), path);
  }
});

/** A1: a name on the price sheet is whole; the price field sits under it, from its left edge, to the row's end. */
test("admin iphone: the price sheet shows whole names over their price fields", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/ingredients/prices", info.title, "uz");
  const rows = page.locator(".adm-page li.adm-row").filter({ has: page.locator("input.adm-input") });
  expect(await rows.count(), "priced ingredients").toBeGreaterThanOrEqual(5);
  const read = await rows.evaluateAll((nodes) =>
    nodes.map((row) => {
      const lines = Array.from(row.querySelectorAll("p"));
      const field = row.querySelector("input")!.getBoundingClientRect();
      const last = lines[lines.length - 1].getBoundingClientRect();
      return {
        name: lines[0].innerText,
        cut: lines.some((line) => line.scrollWidth > line.clientWidth + 1 || getComputedStyle(line).textOverflow === "ellipsis"),
        under: field.top - last.bottom,
        left: Math.abs(field.left - lines[0].getBoundingClientRect().left),
        width: field.width,
        height: field.height,
      };
    }),
  );
  for (const row of read) {
    expect.soft(row.cut, `"${row.name}" is cut`).toBe(false);
    expect.soft(row.under, `"${row.name}": the field is under the names`).toBeGreaterThanOrEqual(0);
    expect.soft(row.left, `"${row.name}": the field starts at the name's left edge`).toBeLessThanOrEqual(1);
    expect.soft(row.height, `"${row.name}": the field under a finger`).toBeGreaterThanOrEqual(TAP);
  }
  expect(new Set(read.map((row) => Math.round(row.width))).size, "the fields of the sheet are one width").toBe(1);
});

/**
 * A3: a title too long for one line wraps onto a second at a smaller size, and the bar's first row grows with it; a
 * title that fits stays as it was. A day page leaves the date to the switcher right under its title.
 */
test("admin iphone: a long title wraps onto a second line, and a day page's title leaves the date to its switcher", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/orders/new", info.title);
  const heading = page.locator(".adm-topbar-title");
  const text = heading.locator(".adm-truncate").filter({ visible: true });
  await expect(text).toHaveText(ru.orderForm.newTitle);
  await expect(heading).not.toHaveAttribute("data-long", "");
  await expect(heading).toHaveCSS("font-size", "19px");
  const bar = page.locator(".adm-topbar");
  const short = (await bar.boundingBox())!.height;
  expect(short, "the bar is its 60 px row and a hairline").toBeLessThanOrEqual(61);

  // The longest name a dish may have: the title is re-measured when its words change.
  const long = "Куриное филе на пару с булгуром, запечёнными овощами и соусом";
  await text.evaluate((node, words) => (node.textContent = words), long);
  await expect(heading).toHaveAttribute("data-long", "");
  await expect(heading).toHaveCSS("font-size", "17px");
  const fit = await page.evaluate(inspectFit);
  expect(fit.title, "the long title").toMatchObject({ text: long, whole: true, insideBar: true });
  expect(fit.title.lines, "two lines or three for the longest name").toBeGreaterThanOrEqual(2);
  expect((await bar.boundingBox())!.height, "the bar grows with its title").toBeGreaterThan(short);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "the page still fits").toBeLessThanOrEqual(0);

  await text.evaluate((node, words) => (node.textContent = words), ru.orderForm.newTitle);
  await expect(heading).not.toHaveAttribute("data-long", "");
  expect((await bar.boundingBox())!.height).toBe(short);

  for (const path of ["/kitchen", "/deliveries", "/kitchen/shopping"]) {
    await open(page, adminURL, path, info.title);
    const title = (await page.evaluate(inspectFit)).title;
    expect(title.whole, `${path}: the title "${title.text}" is whole`).toBe(true);
    // One line, or two beside a back arrow and a print button ("Список закупки · пн").
    expect(title.lines, `${path}: on one line or two`).toBeGreaterThanOrEqual(1);
    expect(title.lines, `${path}: on one line or two`).toBeLessThanOrEqual(2);
    expect(title.text, `${path}: no date in the title`).not.toMatch(/\d{4}/);
    // The date is in the switcher's field, right under the title.
    await expect(page.locator(".adm-topbar-tabs input[type=text]").first()).toHaveValue(/^\d{1,2} [а-яё]+\.? \d{4}$/);
  }
});

/** A4: a tile's footer is shown whole (it was held to two lines), and the tiles of a row are equally tall. */
test("admin iphone: a stat tile shows its whole footer", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/deliveries", info.title, "uz");
  const tiles = page.locator(".adm-stat-grid").first().locator("> *");
  await expect(tiles).toHaveCount(3);
  const read = await tiles.evaluateAll((nodes) =>
    nodes.map((node) => ({
      top: Math.round(node.getBoundingClientRect().top),
      height: Math.round(node.getBoundingClientRect().height),
      clamped: Array.from(node.querySelectorAll<HTMLElement>(".adm-stat-foot, .adm-stat-foot *")).filter(
        (part) => part.scrollHeight > part.clientHeight + 2 && getComputedStyle(part).overflowY !== "visible",
      ).length,
    })),
  );
  for (const tile of read) expect(tile.clamped, "a footer cut by a clamp").toBe(0);
  expect(read[0].top, "the first two tiles share a row").toBe(read[1].top);
  expect(read[0].height, "and are equally tall").toBe(read[1].height);
});

/**
 * A5, A6: a table that does not fit the phone is drawn as stacked rows from the same markup: no header row, the name
 * first, then each figure after its label, one pair per line, and nothing scrolls sideways.
 */
test("admin iphone: wide tables are stacked rows, each figure after its label", async ({ page, adminURL }, info) => {
  const tc = ru.techCards;
  const tables = [
    { path: "/tech-cards", labels: [tc.nutrition.column, tc.columns.lines, tc.columns.batch, tc.columns.cost100, tc.columns.costPortion] },
    { path: "/purchases?tab=usage", labels: [ru.usage.columns.bought, ru.usage.columns.used, ru.usage.columns.diff] },
    { path: "/finance", labels: [ru.rationCost.columns.price, ru.rationCost.columns.cost, ru.rationCost.columns.margin, ru.rationCost.columns.days] },
  ];
  for (const { path, labels } of tables) {
    await open(page, adminURL, path, info.title);
    const table = page.locator("table.adm-stack-sm, table.adm-stack-lg, table.adm-stack-xl").first();
    await expect(table, `${path}: the table`).toBeVisible();
    const read = await table.evaluate((node) => {
      const row = node.querySelector("tbody > tr")!;
      const cells = Array.from(row.children) as HTMLElement[];
      const labelled = cells.filter((cell) => cell.hasAttribute("data-label"));
      const lead = cells.find((cell) => cell.dataset.cell === "lead")!;
      const holder = node.parentElement!;
      return {
        display: getComputedStyle(node).display,
        headings: Array.from(node.querySelectorAll("thead th")).filter((th) => !th.hasAttribute("data-cell") && th.checkVisibility()).length,
        labels: labelled.map((cell) => getComputedStyle(cell, "::before").content.replace(/^"|"$/g, "")),
        tops: labelled.map((cell) => Math.round(cell.getBoundingClientRect().top)),
        leadTop: lead.getBoundingClientRect().top,
        rights: cells.map((cell) => cell.getBoundingClientRect().right),
        sideways: holder.scrollWidth - holder.clientWidth,
      };
    });
    expect(read.display, `${path}: not drawn as a table`).toBe("block");
    expect(read.headings, `${path}: no header row`).toBe(0);
    expect(read.labels, `${path}: each figure says what it is`).toEqual(labels);
    expect(new Set(read.tops).size, `${path}: one figure per line`).toBe(labels.length);
    expect(Math.min(...read.tops), `${path}: the name comes first`).toBeGreaterThan(read.leadTop);
    for (const right of read.rights) expect(right, `${path}: a cell ends on the screen`).toBeLessThanOrEqual(SCREEN.width);
    expect(read.sideways, `${path}: the panel does not scroll sideways`).toBeLessThanOrEqual(0);
  }
});

/** A8: a filter with more options than fit a row wraps onto more rows; every option is on the screen, 44 px tall. */
test("admin iphone: a long filter wraps instead of scrolling", async ({ page, adminURL }, info) => {
  for (const path of ["/audit", "/finance/records"]) {
    await open(page, adminURL, path, info.title, "uz");
    // The audit log's areas are chips that wrap (kit/ChipLinks.tsx, wrap); the records' filters are switches.
    const switches = page.locator(".adm-page :is(.adm-segmented, .adm-chips)").filter({ visible: true });
    expect(await switches.count(), `${path}: its filters`).toBeGreaterThan(0);
    const read = await switches.evaluateAll((nodes) =>
      nodes.map((node) => {
        const options = Array.from(node.children).map((option) => option.getBoundingClientRect());
        return {
          sideways: node.scrollWidth - node.clientWidth,
          rows: new Set(options.map((box) => Math.round(box.top))).size,
          right: Math.max(...options.map((box) => box.right)),
          shortest: Math.min(...options.map((box) => box.height)),
          fade: node.parentElement!.hasAttribute("data-fade-end"),
        };
      }),
    );
    for (const filter of read) {
      expect(filter.sideways, `${path}: a filter scrolls sideways`).toBeLessThanOrEqual(0);
      expect(filter.right, `${path}: every option is on the screen`).toBeLessThanOrEqual(SCREEN.width);
      expect(filter.shortest, `${path}: an option under a finger`).toBeGreaterThanOrEqual(TAP);
      expect(filter.fade, `${path}: nothing is faded out`).toBe(false);
    }
    expect(Math.max(...read.map((filter) => filter.rows)), `${path}: a filter that takes more than one row`).toBeGreaterThan(1);
  }
});

/** A9: on a line of a tech card the amount, its cost and the delete button share one row and one centre line. */
test("admin iphone: a tech card line keeps its amount, cost and delete button on one centre line", async ({ page, adminURL }, info) => {
  await open(page, adminURL, `/tech-cards/${DISH}`, info.title);
  const tc = ru.techCards;
  const line = page.getByRole("listitem", { name: tc.lineLabel(1), exact: true });
  await expect(line).toBeVisible();
  const centre = async (part: ReturnType<Page["locator"]>) => {
    const box = (await part.boundingBox())!;
    return box.y + box.height / 2;
  };
  const amount = await centre(line.locator("input.adm-input").last());
  const remove = await centre(line.getByRole("button", { name: tc.removeLine(1) }));
  expect(Math.abs(amount - remove), "the delete button is on the amount's centre line").toBeLessThanOrEqual(2);
  expect((await page.evaluate(inspectFit)).offCentre).toEqual([]);
});

/** A12: the ingredients' hidden table header is out of the layout (as a 1 px box its row was 479 px wide). */
test("admin iphone: the ingredients' table header takes no room", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/ingredients", info.title);
  const heads = page.locator(".adm-page table thead");
  expect(await heads.count()).toBeGreaterThan(0);
  for (const head of await heads.all()) await expect(head).toBeHidden();
  const widest = await page.locator(".adm-page table").evaluateAll((nodes) => Math.max(...nodes.map((node) => node.scrollWidth - node.parentElement!.clientWidth)));
  expect(widest, "no table is wider than its panel").toBeLessThanOrEqual(0);
});
