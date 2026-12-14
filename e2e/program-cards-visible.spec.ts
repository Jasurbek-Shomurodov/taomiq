import { expect, test } from "./fixtures";

/**
 * The home page's program cards are never washed out. Sections rise into view on a scroll-driven animation
 * (globals.css, .reveal); it used to fade too, and a browser that left it part-way showed the cards at a fraction of
 * their opacity on a still page. Whatever part of the row is on screen, the row and every card in it are fully opaque,
 * in the light and the dark theme, on a phone and on a desktop (the phone and desktop projects).
 */
for (const scheme of ["light", "dark"] as const) {
  test(`program cards are fully opaque wherever they sit on screen (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "no-preference" });
    await page.goto("/ru");
    const row = page.locator(".program-row").first();
    await expect(row).toBeAttached();
    expect(await row.locator("> li").count()).toBeGreaterThan(0);
    // From just peeking in at the bottom of the screen to well inside it.
    for (const inView of [0.04, 0.15, 0.3, 0.6, 0.9]) {
      await row.evaluate((el, part) => {
        const top = el.getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, top - window.innerHeight * (1 - part));
      }, inView);
      await page.waitForTimeout(120);
      const faded = await row.evaluate((el) =>
        [el, ...el.querySelectorAll(":scope > li")]
          .map((node) => getComputedStyle(node).opacity)
          .filter((opacity) => opacity !== "1"),
      );
      expect(faded, `row ${Math.round(inView * 100)}% into the screen`).toEqual([]);
    }
  });
}
