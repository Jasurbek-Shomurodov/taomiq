import ru from "../src/i18n/ru";
import { expect, test, watchPageProblems } from "./fixtures";

/**
 * Layout smoke checks for the public pages, one page load per route in each of the `phone` and `desktop` projects
 * (docs/plans/premium-polish.md, slice 4). No screenshots: each check is a number read from the loaded page.
 *
 * - The page opens at the top. A page that scrolls itself on load (the menu once did, through
 *   `scroll-initial-target` on the active day) hides its h1 under the sticky header.
 * - Nothing is wider than the viewport (no sideways scroll on a phone).
 * - The h1 clears the sticky header at scrollY 0.
 * - No image failed to load, and no console error, page error or failed same-origin request.
 */
const ROUTES = [
  "/ru",
  "/ru/menu",
  // A late day: the day picker has to scroll its own row to show it, never the page.
  "/ru/menu?program=balance&kcal=1800&day=24",
  "/ru/prices",
  "/ru/programs",
  "/ru/programs/balance",
  "/ru/goals/weight-loss",
  "/ru/delivery",
  "/ru/faq",
  "/ru/quiz",
  "/ru/calculator",
  "/uzc/calculator",
  "/uz",
  "/uzc/menu",
];

for (const route of ROUTES) {
  test(`layout: ${route} opens at the top, fits the screen and clears the header`, async ({ page, baseURL }) => {
    const problems = watchPageProblems(page, baseURL!);

    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    // Hydration and any load-time scrolling are done by then; console errors from them are already collected.
    await page.waitForLoadState("networkidle");

    const layout = await page.evaluate(() => {
      const header = document.querySelector("header.site-header");
      const h1 = document.querySelectorAll("h1");
      return {
        scrollY: window.scrollY,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        h1Count: h1.length,
        headerBottom: header ? header.getBoundingClientRect().bottom : null,
        h1Bottom: h1.length ? h1[0].getBoundingClientRect().bottom : null,
        // An image that finished loading with no pixels is broken. Lazy images below the fold that have not
        // started loading are not `complete`, so they are left out rather than reported.
        brokenImages: Array.from(document.images)
          .filter((img) => img.complete && img.naturalWidth === 0)
          .map((img) => img.currentSrc || img.src || img.outerHTML.slice(0, 120)),
      };
    });

    expect(layout.scrollY, "the page scrolled itself on load").toBe(0);
    // Against the configured width too: a phone browser widens its layout viewport to fit content that overflows.
    expect(layout.scrollWidth, "the page is wider than the viewport").toBeLessThanOrEqual(layout.innerWidth);
    expect(layout.scrollWidth, "the page is wider than the screen").toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(layout.headerBottom, "no sticky site header").not.toBeNull();
    expect(layout.h1Count, "one h1 per page").toBe(1);
    expect(layout.h1Bottom!, "the h1 sits under the sticky header").toBeGreaterThan(layout.headerBottom!);
    expect(layout.brokenImages, "images that failed to load").toEqual([]);
    expect(problems).toEqual([]);
  });
}

/**
 * The narrowest phones in use (360 px): long single words in the big serif headings ("Политика конфиденциальности",
 * "Сбалансированное") once pushed the page sideways (scrollWidth 424 at 375 px). Every heading fits its box and the
 * page fits the screen, in each language.
 */
const NARROW_ROUTES = [
  "/ru/privacy",
  "/uz/privacy",
  "/uzc/privacy",
  "/ru/goals/balanced",
  "/ru/goals/high-protein",
  "/uzc/goals/balanced",
  "/ru",
  "/uzc",
  "/ru/programs",
  "/ru/calculator",
  "/ru/quiz",
  "/ru/delivery",
  "/ru/menu",
  "/ru/no-such-page",
];

test.describe("at 360 px", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  for (const route of NARROW_ROUTES) {
    test(`layout: ${route} fits a 360 px screen`, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      const layout = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        // Headings whose text is wider than their own box (a word that did not fit).
        overflowing: Array.from(document.querySelectorAll("h1, h2, h3"))
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => `${el.tagName}: ${el.textContent?.trim().slice(0, 60)}`),
      }));
      expect(layout.scrollWidth, "the page is wider than the screen").toBeLessThanOrEqual(360);
      expect(layout.overflowing, "headings wider than their box").toEqual([]);
    });
  }
});

/**
 * The home page's ration anatomy (docs/plans/ration-anatomy.md): one section with its h2, four chapters and the
 * drawing with all seven layers. With reduced motion it is the plain, finished version: no layer animates and every
 * layer is fully drawn (CSS only, so nothing waits for script).
 */
for (const route of ["/ru", "/uz", "/uzc"]) {
  test(`anatomy: ${route} renders the section with four chapters`, async ({ page }) => {
    await page.goto(route);
    const section = page.locator("section.anatomy");
    await expect(section).toHaveCount(1);
    await expect(section.locator("h2")).toHaveCount(1);
    await expect(section.locator("h2")).not.toBeEmpty();
    await expect(section.locator("ol.anatomy-chapters > li")).toHaveCount(4);
    await expect(section.locator("h3")).toHaveCount(4);
    for (const layer of ["ra-base", "ra-grain", "ra-protein", "ra-veg", "ra-sauce", "ra-lid", "ra-label"]) {
      await expect(section.locator(`svg g.${layer}`)).toHaveCount(1);
    }
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, "the page is wider than the screen").toBeLessThanOrEqual(page.viewportSize()!.width);
  });
}

/**
 * Product first (docs/plans/landing-conversion.md, slice 2): on the home page the programs come right after the hero,
 * then today's menu, the week, how it works, and only then the ration story, what is included and the FAQ. The hero
 * no longer points down to the story (no scroll cue); its tracked outline button keeps a 44 px tap target.
 */
test("home: the programs follow the hero and the ration story follows how it works", async ({ page }) => {
  await page.goto("/ru");
  const hero = page.getByRole("main").locator("section").first();
  expect(await hero.evaluate((el) => el.nextElementSibling?.id), "the section after the hero").toBe("programs");
  const tops = await page.evaluate(() =>
    ["#programs", "[data-week-section]", "#how", "section.anatomy", "#faq"].map((selector) => {
      const el = document.querySelector(selector);
      return el ? el.getBoundingClientRect().top + window.scrollY : null;
    }),
  );
  expect(tops.every((top) => top !== null), "every section is on the page").toBe(true);
  expect([...tops].sort((a, b) => a! - b!), "programs, week, how it works, the ration story, the FAQ").toEqual(tops);

  await expect(page.locator("a.scroll-cue, a[href='#anatomy']")).toHaveCount(0);
  const box = await hero.locator(".hero-cta .btn-tracked").boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
});

test("program page: the prices, then the sample day, then what the dishes are cooked from", async ({ page }) => {
  await page.goto("/ru/programs/balance");
  const main = page.getByRole("main");
  const top = async (name: string) => (await main.getByRole("heading", { level: 2, name, exact: true }).boundingBox())!.y;
  const menu = await top(ru.menu.title);
  const prices = await top(ru.durations.title);
  const ingredients = await top(ru.ingredients.title);
  expect(prices, "the prices before the sample day").toBeLessThan(menu);
  expect(menu, "the sample day before the ingredients").toBeLessThan(ingredients);
  // The in-page anchor the menu's product strip links to is still there.
  await expect(page.locator("section#ingredients")).toHaveCount(1);
});

/**
 * The phone pass (docs/plans/landing-conversion.md, slice 3) on an iPhone's visible area with Safari's bars, with
 * motion on (the first review used reduced motion and saw only the static fallback): nothing in the ration story is
 * pinned, no page scrolls sideways, the main content of each page is within its first two screens, the page intros
 * show three lines with a 44 px "read on" button, the menu's allergen chips wait in a closed row, and the
 * calculator's pinned figures leave more than half of the screen to the controls.
 */
test.describe("phone at 393 × 660 with motion on", () => {
  test.use({ viewport: { width: 393, height: 660 } });
  const screen = 660;

  test("home: the hero shows no standalone ration label on a phone; the program cards follow", async ({ page }) => {
    await page.goto("/ru");
    const hero = page.getByRole("main").locator("section").first();
    // With a cover photo the photo stays; without one the label card is left out under md (the program cards say it).
    const photo = await hero.locator(".hero-visual img").count();
    if (photo === 0) await expect(hero.locator(".hero-visual")).toBeHidden();
    const cards = await page.evaluate(() => document.querySelector("#programs .card")!.getBoundingClientRect().top + scrollY);
    const heroBottom = (await hero.boundingBox())!;
    expect(cards - (heroBottom.y + heroBottom.height), "the program cards right under the hero").toBeLessThan(300);
  });

  test("home: no part of the ration story is pinned and the page fits the screen", async ({ page }) => {
    await page.goto("/ru");
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: no-preference)").matches), "motion is on").toBe(
      true,
    );
    await page.locator("section.anatomy").scrollIntoViewIfNeeded();
    const state = await page.evaluate(() => ({
      sticky: Array.from(document.querySelectorAll(".anatomy, .anatomy *"))
        .filter((el) => getComputedStyle(el).position === "sticky")
        .map((el) => el.className.toString()),
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(state.sticky, "pinned elements in the ration story").toEqual([]);
    expect(state.scrollWidth, "the page is wider than the screen").toBeLessThanOrEqual(393);
  });

  test("menu: the first dish starts within two screens and the allergen chips wait in a closed row", async ({ page }) => {
    // Day 1: the demo menu has dishes on it (today's day may be empty there).
    await page.goto("/ru/menu?day=1");
    await page.waitForLoadState("networkidle");
    const firstDish = page.getByRole("heading", { level: 2, name: /^TAOMIQ / }).locator("xpath=..").locator("li").first();
    const box = (await firstDish.boundingBox())!;
    expect(box.y, "the first dish card's top").toBeLessThan(2 * screen);

    const row = page.locator("[data-allergen-filter] > summary");
    await expect(row).toBeVisible();
    await expect(row).toHaveText(ru.allergens.toggle);
    const chips = page.getByRole("group", { name: ru.allergens.filter });
    await expect(chips).toBeHidden();
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await row.click();
    await expect(chips).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  });

  for (const route of ["/ru/menu", "/ru/programs", "/ru/programs/balance", "/ru/prices", "/ru/calculator", "/ru/delivery"]) {
    test(`intro: ${route} shows three lines of its direct answer and opens the rest`, async ({ page, request }) => {
      await page.goto(route);
      // Hydrated (the menu streams its browser in after the head), so the button answers.
      await page.waitForLoadState("networkidle");
      const intro = page.locator("p.intro-answer");
      await expect(intro).toHaveCount(1);
      const text = (await intro.textContent())!;
      // The whole answer is in the server's HTML, not only after a tap.
      expect(await (await request.get(route)).text()).toContain(text);

      const lineHeight = await intro.evaluate((p) => parseFloat(getComputedStyle(p).lineHeight));
      const closed = await intro.evaluate((p) => ({ shown: p.clientHeight, full: p.scrollHeight }));
      expect(closed.shown, "three lines").toBeLessThanOrEqual(Math.ceil(3 * lineHeight) + 1);
      expect(closed.full, "the rest is cut").toBeGreaterThan(closed.shown);

      const toggle = page.getByRole("button", { name: ru.answer.more });
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      // A keyboard opens it too.
      await toggle.focus();
      await page.keyboard.press("Enter");
      const less = page.getByRole("button", { name: ru.answer.less });
      await expect(less).toHaveAttribute("aria-expanded", "true");
      await expect.poll(() => intro.evaluate((p) => p.scrollHeight - p.clientHeight)).toBeLessThanOrEqual(1);
      await less.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    });
  }

  test("calculator: the pinned figures leave more than half of the screen to the controls", async ({ page }) => {
    await page.goto("/ru/calculator");
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(page.locator(".calc-bar[data-shown]")).toBeVisible();
    const layout = await page.evaluate(() => {
      const panel = document.querySelector(".body-figures")!.getBoundingClientRect();
      const bar = document.querySelector(".calc-bar")!.getBoundingClientRect();
      return { panelHeight: panel.height, panelTop: panel.top, between: bar.top - panel.bottom };
    });
    expect(layout.panelHeight, "the pinned panel").toBeLessThanOrEqual(140);
    expect(layout.panelTop, "pinned under the header").toBeLessThan(100);
    expect(layout.between, "room for the controls").toBeGreaterThan(screen / 2);
  });

  test("footer: the logo lockup is 144 px wide", async ({ page }) => {
    await page.goto("/ru/faq");
    const lockup = page.locator("footer svg[role='img']").filter({ visible: true });
    await expect(lockup).toHaveCount(1);
    expect(Math.round((await lockup.boundingBox())!.width)).toBe(144);
  });
});

/**
 * From md the hero's ration label, the page intros and the allergen chips are as they were: the label beside the
 * headline, the whole paragraph, every chip, no toggles.
 */
test.describe("from md", () => {
  test.use({ viewport: { width: 1024, height: 800 } });

  test("home: the hero keeps its ration label", async ({ page }) => {
    await page.goto("/ru");
    await expect(page.getByRole("main").locator("section").first().locator(".hero-visual")).toBeVisible();
  });

  test("menu: the whole intro and every allergen chip, without the phone toggles", async ({ page }) => {
    await page.goto("/ru/menu");
    const intro = page.locator("p.intro-answer");
    expect(await intro.evaluate((p) => p.scrollHeight - p.clientHeight)).toBeLessThanOrEqual(1);
    await expect(page.locator("[data-intro-toggle]")).toBeHidden();
    await expect(page.locator("[data-allergen-filter] > summary")).toBeHidden();
    await expect(page.getByRole("group", { name: ru.allergens.filter }).getByRole("link")).toHaveCount(10);
    for (const chip of await page.getByRole("group", { name: ru.allergens.filter }).getByRole("link").all()) {
      await expect(chip).toBeVisible();
    }
  });
});

test.describe("anatomy with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the drawing is finished and the chapters are stacked", async ({ page }) => {
    await page.goto("/ru");
    const state = await page.evaluate(() => {
      const stage = document.querySelector(".anatomy-stage")!;
      const layers = Array.from(stage.querySelectorAll("svg > g"));
      return {
        stagePosition: getComputedStyle(stage).position,
        layers: layers.length,
        hidden: layers.filter((g) => getComputedStyle(g).opacity !== "1").map((g) => g.getAttribute("class")),
        animated: layers.filter((g) => g.getAnimations().length > 0).map((g) => g.getAttribute("class")),
      };
    });
    expect(state.stagePosition, "no sticky stage").toBe("static");
    expect(state.layers).toBe(7);
    expect(state.hidden, "layers not fully drawn").toEqual([]);
    expect(state.animated, "layers still animated").toEqual([]);
  });
});
