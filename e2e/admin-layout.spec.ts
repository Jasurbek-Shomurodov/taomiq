import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The back office on wide windows (docs/plans/admin-ux-pass.md, slice 1). The owner's own window is 2494 × 1289: there
 * a list page uses the room, a form keeps its 72 rem column, and nothing scrolls sideways. At 1440 the column is the
 * 72 rem it always was, the five tech-card tiles share one row and the dish names have room. The role beside the
 * sidebar's lockup is the whole word for every role in the three languages, on the desktop rail and in the phone
 * drawer. Runs only in the `account` projects, on admin.localhost against the local Supabase mock, whose "staff-"
 * sessions are the owner (scripts/e2e-mock-supabase.mjs).
 */
const ru = getAdminDictionary("ru");
const ROLE_WORDS = (["ru", "uz", "uzc"] as const).flatMap((locale) => Object.values(getAdminDictionary(locale).roles));

const OWNER_WINDOW = { width: 2494, height: 1289 };
const LAPTOP_WINDOW = { width: 1440, height: 900 };

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string) {
  const session = `staff-${project}-layout-${title.length}-${Date.now()}`;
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

  for (const path of ["/orders", "/ingredients", "/tech-cards"]) {
    test(`${path} uses the owner's wide window and does not scroll sideways`, async ({ page, adminURL }, info) => {
      await signIn(page, adminURL, info.title, info.project.name);
      await page.setViewportSize(OWNER_WINDOW);
      await page.goto(adminURL(path));
      const wide = await measure(page);
      expect(wide.widestPanel, "the content takes the room").toBeGreaterThan(1500);
      expect(wide.sideways, "no sideways scroll").toBeLessThanOrEqual(0);

      // At 1440 the column is the 72 rem it always was.
      await page.setViewportSize(LAPTOP_WINDOW);
      const laptop = await measure(page);
      expect(laptop.column).toBe(1152);
      expect(laptop.sideways).toBeLessThanOrEqual(0);
    });
  }

  test("a form keeps its 72 rem column on the wide window", async ({ page, adminURL }, info) => {
    await signIn(page, adminURL, info.title, info.project.name);
    await page.setViewportSize(OWNER_WINDOW);
    await page.goto(adminURL("/settings"));
    const settings = await measure(page);
    expect(settings.column).toBeLessThanOrEqual(1152);
    expect(settings.widestPanel).toBeGreaterThan(0);
    expect(settings.sideways).toBeLessThanOrEqual(0);
  });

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
