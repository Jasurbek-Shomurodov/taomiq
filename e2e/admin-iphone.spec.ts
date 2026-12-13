import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";
import { SCREEN, clippedItems, settle } from "./iphone-checks";

/**
 * The back office on an iPhone (docs/plans/admin-ux-pass.md, slice 2): Safari's engine (WebKit) on the phone's visible
 * area with Safari's bars (393 × 660), signed in as the made-up owner on admin.localhost against the local Supabase
 * mock. Runs only in the `account-iphone` project (playwright.config.ts). Every page of the list is read once it has
 * settled; the panel's frame is pinned and only <main> scrolls, and none of these numbers depends on how far.
 *
 * - No sideways scroll of the page or of <main>.
 * - Nothing in the page column reaches past the right edge of the screen, unless a box that itself fits clips or
 *   scrolls it (a table in its scroller, a scrolling switch, a truncated name).
 * - The top-bar title shows its whole text or at least 12 characters.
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
 * Then one test per finding of the slices (P1–P6, F1, F2). Each check was proved once by planting its bug.
 */
const ru = getAdminDictionary("ru");
const PAGES = [
  "/",
  "/orders",
  "/orders/new",
  "/deliveries",
  "/kitchen",
  "/menu",
  "/dishes",
  "/dishes/new",
  "/tech-cards",
  "/ingredients",
  "/programs",
  "/finance",
  "/reports",
  "/settings",
];
/** The smallest side of a control under a finger. */
const TAP = 44;
/** A cut title must still show this many characters. */
const TITLE_MIN = 12;

type PanelReport = {
  coarse: boolean;
  sideways: { page: number; main: number };
  pastEdge: string[];
  title: { text: string; whole: boolean; shown: number };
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

  // The title: its characters whose box ends inside what the bar shows of it.
  const heading = document.querySelector<HTMLElement>(".adm-topbar-title")!;
  let clipRight = heading.getBoundingClientRect().right;
  let cut = false;
  const rights: number[] = [];
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const holder = node.parentElement!;
    if (!shown(holder)) continue;
    for (let up: HTMLElement | null = holder; up && up !== heading.parentElement; up = up.parentElement) {
      if (getComputedStyle(up).overflowX !== "visible") {
        clipRight = Math.min(clipRight, up.getBoundingClientRect().right);
        if (up.scrollWidth > up.clientWidth + 1) cut = true;
      }
    }
    const text = node.textContent ?? "";
    for (let i = 0; i < text.length; i++) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      rights.push(range.getBoundingClientRect().right);
    }
  }
  // A cut title ends in "…", drawn over the last of the room: a character is shown when it ends before it.
  const pen = document.createElement("canvas").getContext("2d")!;
  const face = getComputedStyle(heading);
  pen.font = `${face.fontWeight} ${face.fontSize} ${face.fontFamily}`;
  const limit = cut ? clipRight - pen.measureText("…").width : clipRight;
  const text = heading.innerText.replace(/\s+/g, " ").trim();
  const fits = rights.filter((right) => right <= limit + 0.5).length;
  const title = { text, whole: !cut && fits >= rights.length, shown: Math.min(fits, text.length) };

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
    title,
    barButtons,
    smallTargets,
    tiles,
    doubledStops,
    boxes,
    filePickers,
  };
}

/** Signs in as the made-up owner and opens a panel page, settled: streamed parts in, the top bar filled. */
async function open(page: Page, adminURL: (path?: string) => string, path: string, tag: string) {
  const session = `staff-iphone-${tag.replace(/\W+/g, "-")}-${Date.now()}`;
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
  // Two frames: the slots' portals are in and the intro has been measured.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 150)))));
}

test.beforeEach(async ({ page }) => {
  expect(page.viewportSize(), "the iPhone's visible area").toEqual(SCREEN);
});

for (const path of PAGES) {
  test(`admin iphone: ${path} fits the screen, keeps its title and its tap targets`, async ({ page, adminURL }, info) => {
    await open(page, adminURL, path, info.title);
    const report = await page.evaluate(inspectPanel, TAP);
    expect(report.coarse, "a finger, not a mouse").toBe(true);

    // Soft: one run names every finding of the page, not only the first.
    expect.soft(report.sideways.page, "the page scrolls sideways").toBeLessThanOrEqual(0);
    expect.soft(report.sideways.main, "<main> scrolls sideways").toBeLessThanOrEqual(0);
    expect.soft(report.pastEdge, "elements past the right edge of the screen").toEqual([]);
    expect.soft(report.title.text.length, "the bar has a title").toBeGreaterThan(0);
    expect
      .soft(report.title.whole || report.title.shown >= TITLE_MIN, `the title "${report.title.text}" shows ${report.title.shown} characters`)
      .toBe(true);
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
  await expect(orders.locator(".adm-stat").first()).toHaveCSS("font-size", "20px");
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

/** P3: the period switch scrolls inside its own strip with a fading edge; From and To share a row. */
test("admin iphone: the reports' period filter stays on the screen", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/reports", info.title);
  const picker = page.getByRole("group", { name: ru.reports.period.aria });
  const presets = picker.getByRole("navigation", { name: ru.reports.period.presetsAria });
  const frame = presets.locator("xpath=..");
  expect(await presets.evaluate((row) => row.scrollWidth - row.clientWidth), "the presets scroll in their strip").toBeGreaterThan(0);
  expect((await frame.boundingBox())!.width, "the strip fits the screen").toBeLessThanOrEqual(SCREEN.width);
  await expect(frame).toHaveAttribute("data-fade-end", "");
  await expect(frame).not.toHaveAttribute("data-fade-start", "");
  expect(await frame.evaluate((node) => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage), "the edge fades").toContain("gradient");
  await presets.evaluate((row) => row.scrollTo({ left: row.scrollWidth, behavior: "instant" }));
  await expect(frame).toHaveAttribute("data-fade-start", "");
  await expect(frame).not.toHaveAttribute("data-fade-end", "");

  const from = (await picker.locator(".adm-date:has(input[name=from]) > input[type=text]").boundingBox())!;
  const to = (await picker.locator(".adm-date:has(input[name=to]) > input[type=text]").boundingBox())!;
  expect(Math.abs(from.y - to.y), "From and To share a row").toBeLessThan(2);
  expect(to.x + to.width, "To ends on the screen").toBeLessThanOrEqual(SCREEN.width);
  for (const field of [from, to]) expect(field.height).toBeGreaterThanOrEqual(TAP);

  // The note under the filter wraps inside the screen (it was laid out 600 px wide and cut).
  const note = (await page.locator(".adm-page .adm-intro-text").first().boundingBox())!;
  expect(note.x + note.width).toBeLessThanOrEqual(SCREEN.width);

  // The page tabs in the strip under the bar fade at the edge they run past, too.
  await expect(page.locator(".adm-topbar-tabs .adm-scroll-fade")).toHaveAttribute("data-fade-end", "");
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

/** P6: the short tab and the menu's level chip are 44 px under a finger; C1: one full stop after the year. */
test("admin iphone: the Year tab and the menu's level chip are 44 px, and the month note has one full stop", async ({ page, adminURL }, info) => {
  await open(page, adminURL, "/finance", info.title);
  const year = (await page.locator(".adm-topbar-tabs").getByRole("link", { name: ru.finance.tabs.year, exact: true }).boundingBox())!;
  expect(year.width, "the Year tab").toBeGreaterThanOrEqual(TAP);
  expect(year.height).toBeGreaterThanOrEqual(TAP);
  const note = await page.locator(".adm-page .adm-intro-text").first().innerText();
  // The year's "г." (after a no-break space) ends the sentence: one full stop, then the next sentence.
  expect(note).toMatch(/\d{4}\sг\.\s\S/);
  expect(note).not.toContain("..");

  await open(page, adminURL, "/menu", info.title);
  const chip = (await page.locator('.adm-page a[aria-current="true"]').first().boundingBox())!;
  expect(chip.height, "the level chip").toBeGreaterThanOrEqual(TAP);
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
  // The trial deal's switch and the eight kinds of Telegram message.
  { path: "/settings", boxes: 9, pickers: 0 },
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
  await expect(verified, "on is the accent: ink").toHaveCSS("background-color", "rgb(10, 10, 10)");
  expect(off, "off is a grey, not the accent").not.toBe("rgb(10, 10, 10)");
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
