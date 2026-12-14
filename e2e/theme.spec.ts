import type { Page } from "@playwright/test";
import { expect, test, watchPageProblems } from "./fixtures";

/**
 * The public site's light and dark theme (docs/plans/color-palette-theming.md, slice 2), in the `phone` and `desktop`
 * projects: the device's theme is followed until the person presses the toggle (in the header from lg, in the section
 * sheet on phones and tablets); the choice is kept in localStorage and survives a reload and a navigation; the theme
 * is on <html> before the page is painted.
 */

/** The page colours (--background): warm charcoal #13110f and cream #f7f3ec (docs/plans/warm-wide-motion.md, slice 1). */
const DARK_BODY = "rgb(19, 17, 15)";
const LIGHT_BODY = "rgb(247, 243, 236)";

/** Records data-theme on <html> when <body> is first parsed: before the first paint, before any app script ran. */
async function recordThemeAtFirstBody(page: Page) {
  await page.addInitScript(() => {
    const record = () => {
      (window as unknown as { __themeAtBody?: string | null }).__themeAtBody =
        document.documentElement.getAttribute("data-theme");
    };
    if (document.body) return record();
    const observer = new MutationObserver(() => {
      if (!document.body) return;
      observer.disconnect();
      record();
    });
    observer.observe(document, { childList: true, subtree: true });
  });
}

async function themeState(page: Page) {
  return page.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-theme"),
    atBody: (window as unknown as { __themeAtBody?: string | null }).__themeAtBody,
    body: getComputedStyle(document.body).backgroundColor,
    bar: Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')).map((m) => m.content),
  }));
}

/** The toggle: the header icon from lg; on phones the row in the section sheet, which opens first. */
async function themeToggle(page: Page, isMobile: boolean, name: string, sections: string) {
  if (isMobile) await page.getByRole("button", { name: sections }).click();
  const toggle = page.getByRole("button", { name, exact: true });
  await expect(toggle).toBeVisible();
  return toggle;
}

test.describe("with a dark device theme", () => {
  test.use({ colorScheme: "dark" });

  test("dark from the first paint, and a press switches to light for good", async ({ page, baseURL, isMobile }) => {
    const problems = watchPageProblems(page, baseURL!);
    await recordThemeAtFirstBody(page);

    await page.goto("/ru");
    let state = await themeState(page);
    expect(state.atBody, "data-theme was not set before <body>").toBe("dark");
    expect(state.theme).toBe("dark");
    expect(state.body).toBe(DARK_BODY);
    // One tag, owned by the theme script (a second copy would mean React re-added one the script had changed).
    expect(state.bar).toEqual(["#13110f"]);
    // The canvas under the body is the page colour too, so the first frame and an overscroll are never another grey.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(DARK_BODY);

    const toggle = await themeToggle(page, isMobile, "Тёмная тема", "Разделы");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(LIGHT_BODY);
    expect(await page.evaluate(() => localStorage.getItem("taomiq-theme"))).toBe("light");

    // A reload: light before the first paint, despite the dark device.
    await page.reload();
    state = await themeState(page);
    expect(state.atBody).toBe("light");
    expect(state.body).toBe(LIGHT_BODY);
    expect(state.bar).toEqual(["#f7f3ec"]);

    // Another page, loaded fresh, and one reached by a link inside the site.
    await page.goto("/ru/menu");
    expect((await themeState(page)).atBody).toBe("light");
    await page.getByRole("contentinfo").getByRole("link", { name: "Цены", exact: true }).click();
    await expect(page).toHaveURL(/\/ru\/prices$/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    expect(problems).toEqual([]);
  });
});

test.describe("with a light device theme", () => {
  test.use({ colorScheme: "light" });

  test("light by default, and a stored dark choice wins over the device", async ({ page, baseURL, isMobile }) => {
    const problems = watchPageProblems(page, baseURL!);
    await recordThemeAtFirstBody(page);

    await page.goto("/uz");
    let state = await themeState(page);
    expect(state.atBody).toBe("light");
    expect(state.body).toBe(LIGHT_BODY);

    // The accessible name in Uzbek; pressing it chooses dark.
    const toggle = await themeToggle(page, isMobile, "Tungi rejim", "Boʻlimlar");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.goto("/uz/faq");
    state = await themeState(page);
    expect(state.atBody).toBe("dark");
    expect(state.body).toBe(DARK_BODY);

    expect(problems).toEqual([]);
  });

  test("the forest hero keeps its colours in the dark theme", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("taomiq-theme", "dark"));
    await page.goto("/ru");
    const hero = await page.evaluate(() => {
      const ground = document.querySelector(".hero-ground")!;
      const order = ground.querySelector(".btn-accent");
      return {
        theme: document.documentElement.getAttribute("data-theme"),
        order: order ? getComputedStyle(order).backgroundColor : null,
        label: order ? getComputedStyle(order).color : null,
      };
    });
    expect(hero.theme).toBe("dark");
    // The hero's order button is the apricot accent under its dark label, as on the page surfaces (slice 3).
    expect(hero.order).toBe("rgb(240, 138, 75)");
    expect(hero.label).toBe("rgb(26, 13, 5)");
  });
});
