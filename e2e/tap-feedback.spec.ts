import type { Page } from "@playwright/test";
import ru from "../src/i18n/ru";
import { demoPrograms } from "../src/lib/data/demo";
import { HAPTIC_PATTERNS } from "../src/lib/feedback";
import { expect, test } from "./fixtures";

/**
 * Tap feedback (docs/plans/tap-feedback.md, slice 1), in the `phone` and `desktop` projects against the demo build:
 * a tapped menu chip takes the selected look before the server answers, a held button gives by 4 %, an invalid order
 * submit shakes its first field and vibrates (phones), a chip tap vibrates (phones), and nothing tappable on the three
 * busiest pages is under 44 px. Reduced motion: no scale, no shake, no vibration.
 */

declare global {
  interface Window {
    __vibrations: (number | number[])[];
    __shaken: string[];
    __chipWatch?: { at: number; selectedAfter: number | null; oldStillSelected: boolean | null; searchThen: string };
  }
}

/** navigator.vibrate replaced by a recorder, and every element that gets the .motion-shake class noted by its id. */
async function record(page: Page) {
  await page.addInitScript(() => {
    window.__vibrations = [];
    window.__shaken = [];
    Object.defineProperty(Navigator.prototype, "vibrate", {
      configurable: true,
      value(pattern: number | number[]) {
        window.__vibrations.push(pattern);
        return true;
      },
    });
    new MutationObserver((records) => {
      for (const record of records) {
        const element = record.target as HTMLElement;
        if (element.classList.contains("motion-shake") && !window.__shaken.includes(element.id)) window.__shaken.push(element.id);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
  });
}

const vibrations = (page: Page) => page.evaluate(() => window.__vibrations);

test("menu: a tapped program chip is selected at once, the old one lets go, and the progress line comes and goes", async ({
  page,
}) => {
  const [first, other] = demoPrograms;
  await page.goto(`/ru/menu?program=${first.slug}&day=1`);
  await page.waitForLoadState("networkidle");

  const group = page.locator('[data-chip-group="single"]').first();
  const oldChip = group.getByRole("link", { name: first.name, exact: true });
  const chip = group.getByRole("link", { name: other.name, exact: true });
  await expect(oldChip).toHaveAttribute("data-selected");
  await expect(chip).not.toHaveAttribute("data-selected");

  // The server takes 800 ms to answer anything about the menu from here on (the measured production case).
  await page.route(
    (url) => url.pathname === "/ru/menu",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    },
  );

  // In the page: from the click, sample every frame until the tapped chip is drawn selected.
  await page.evaluate(
    ([newName, oldName]) => {
      const chips = Array.from(document.querySelectorAll<HTMLElement>('[data-chip-group="single"] a.chip'));
      const tapped = chips.find((c) => c.textContent?.trim() === newName)!;
      const old = chips.find((c) => c.textContent?.trim() === oldName)!;
      const selected = getComputedStyle(old).backgroundColor;
      document.addEventListener(
        "click",
        () => {
          const watch = { at: performance.now(), selectedAfter: null as number | null, oldStillSelected: null as boolean | null, searchThen: "" };
          window.__chipWatch = watch;
          const sample = () => {
            if (getComputedStyle(tapped).backgroundColor === selected) {
              watch.selectedAfter = performance.now() - watch.at;
              watch.oldStillSelected = getComputedStyle(old).backgroundColor === selected;
              watch.searchThen = window.location.search;
              return;
            }
            if (performance.now() - watch.at < 2000) requestAnimationFrame(sample);
          };
          sample();
        },
        { capture: true, once: true },
      );
    },
    [other.name, first.name],
  );

  await chip.click();

  // While the answer is still on its way: the marker, the selected look, the line.
  await expect(chip).toHaveAttribute("data-nav-pending", "");
  await expect(page.locator(".nav-progress")).toHaveAttribute("data-state", "loading");
  const watch = await page.waitForFunction(() => (window.__chipWatch?.selectedAfter != null ? window.__chipWatch : null));
  const seen = (await watch.jsonValue())!;
  expect(seen.selectedAfter!, "the tapped chip took the selected look late").toBeLessThan(100);
  expect(seen.oldStillSelected, "the old chip kept the selected look").toBe(false);
  expect(seen.searchThen, "the look came with the page, not before it").toContain(`program=${first.slug}`);

  // Arrival: the address and the real selection change, the marker goes, the line finishes and hides.
  await expect(page).toHaveURL(new RegExp(`[?&]program=${other.slug}(&|$)`));
  await expect(chip).toHaveAttribute("data-selected");
  await expect(oldChip).not.toHaveAttribute("data-selected");
  await expect(chip).not.toHaveAttribute("data-nav-pending");
  await expect(page.locator("[data-nav-pending]")).toHaveCount(0);
  await expect(page.locator(".nav-progress")).toHaveAttribute("data-state", "idle");
});

test("menu: an allergen chip flips at once and the others stay; the day circles keep their own ring", async ({ page }) => {
  await page.goto("/ru/menu?allergens=milk&day=1");
  await page.waitForLoadState("networkidle");
  // Phones: the allergen chips are in a closed row first.
  const row = page.locator("[data-allergen-filter] > summary");
  if (await row.isVisible()) await row.click();
  const group = page.locator('[data-chip-group="multi"]');
  const on = group.locator("a.chip[data-selected]").first();
  const off = group.locator("a.chip:not([data-selected])").first();
  const selected = await on.evaluate((chip) => getComputedStyle(chip).getPropertyValue("--chip-fill"));
  const plain = await off.evaluate((chip) => getComputedStyle(chip).getPropertyValue("--chip-fill"));
  expect(selected).not.toBe(plain);

  await page.route(
    (url) => url.pathname === "/ru/menu",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.continue();
    },
  );
  await off.click();
  await expect(off).toHaveAttribute("data-nav-pending", "");
  // The tapped chip reads as chosen, the chip that was on is untouched (a filter of several, not a choice of one).
  expect(await off.evaluate((chip) => getComputedStyle(chip).getPropertyValue("--chip-fill"))).toBe(selected);
  expect(await on.evaluate((chip) => getComputedStyle(chip).getPropertyValue("--chip-fill"))).toBe(selected);
  await expect(page).toHaveURL(/allergens=[a-z]+,[a-z]+/);
  await expect(page.locator("[data-nav-pending]")).toHaveCount(0);

  // A day circle has its own pending ring: the document-wide marker and line stay out.
  await page.getByRole("navigation", { name: ru.menu.cycleDay, exact: true }).getByRole("link", { name: "2", exact: true }).click();
  await expect(page.locator("[data-nav-pending]")).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]day=2(&|$)/);
  await expect(page.locator(".nav-progress")).toHaveAttribute("data-state", "idle");
});

for (const reduced of [false, true]) {
  test(`press: a held button ${reduced ? "keeps its size under reduced motion" : "gives by 4 %"}`, async ({ page }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/ru");
    // The first button on screen: the bar's on a phone, the header's or the hero's on a wide screen.
    const button = page.locator("a.btn").filter({ visible: true }).first();
    await expect(button).toBeVisible();
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    expect(await button.evaluate((b) => getComputedStyle(b).scale)).toBe("none");

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Past the 60 ms press-in.
    await expect.poll(() => button.evaluate((b) => getComputedStyle(b).scale)).toBe(reduced ? "1" : "0.96");
    // Let go off the button: no click, no navigation.
    await page.mouse.move(2, 2);
    await page.mouse.up();
    await expect(page).toHaveURL(/\/ru$/);
  });
}

/** Phones: step 1 is valid as it opens; the empty address is on step 2. Wider screens submit the whole form. */
async function submitEmptyOrder(page: Page, isMobile: boolean) {
  const t = ru.order;
  await page.goto("/ru/order");
  if (isMobile) {
    const next = page.getByRole("button", { name: t.next, exact: true });
    await next.click();
    await expect(page.locator("#order-step-2")).toBeFocused();
    await expect(page.locator("div.sticky.bottom-0 button").last()).toBeEnabled();
    await next.click();
  } else {
    await page.getByRole("button", { name: t.submit }).filter({ visible: true }).click();
  }
  await expect(page.getByText(t.errors.address)).toBeVisible();
}

test("order: an empty submit shakes the first invalid field, and a phone gives the error pulse", async ({ page, isMobile }) => {
  await record(page);
  await submitEmptyOrder(page, isMobile);

  await expect.poll(() => page.evaluate(() => window.__shaken)).toEqual(["order-address"]);
  // The class leaves when the 320 ms are over.
  await expect(page.locator("#order-address")).not.toHaveClass(/shake/);
  if (isMobile) expect(await vibrations(page)).toContainEqual(HAPTIC_PATTERNS.error);
  // A mouse or trackpad: nothing vibrates.
  else expect(await vibrations(page)).toEqual([]);
});

test("order: under reduced motion an empty submit neither shakes nor vibrates", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await record(page);
  await submitEmptyOrder(page, isMobile);

  await expect(page.locator("#order-address")).toHaveAttribute("aria-invalid", "true");
  // Longer than the shake would have taken to start and end.
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__shaken)).toEqual([]);
  expect(await vibrations(page)).toEqual([]);
});

test("haptics: a chip tap is one 8 ms pulse on a phone and nothing with a mouse", async ({ page, isMobile }) => {
  await record(page);
  const program = demoPrograms[0];
  await page.goto(`/ru/menu?program=${program.slug}&day=1`);
  await page.waitForLoadState("networkidle");
  const chip = page.locator('[data-chip-group="single"]').nth(1).locator("a.chip:not([data-selected])").first();
  await chip.click();
  await expect(page).toHaveURL(/[?&]kcal=\d+/);
  expect(HAPTIC_PATTERNS.tap).toBe(8);
  expect(await vibrations(page)).toEqual(isMobile ? [8] : []);

  // A plain text link is not a choice: nothing more.
  await page.getByRole("contentinfo").getByRole("link", { name: ru.nav.faq, exact: true }).click();
  await expect(page).toHaveURL(/\/ru\/faq$/);
  expect(await vibrations(page)).toEqual(isMobile ? [8] : []);
});

/**
 * Everything tappable on a 390 px screen is at least 44 px in its tap dimension: the height for a control with a text
 * label (its width is the word's: a footer link "Цены" is 36 px wide and 44 px tall, stacked in a column), both sides
 * for a control with an icon only. Measured: links, buttons, FAQ rows, selects and text fields by their own box; a
 * choice card (hidden radio or checkbox) by its label; a link that covers its card by the card. The exceptions are
 * listed with their reasons.
 */
const TAP_EXCEPTIONS: { match: string; why: string }[] = [
  // WCAG 2.5.8 exempts links in a sentence: making them 44 px tall would open the line spacing of the paragraph.
  { match: "p a, li > a:not([class]), label a, dd a", why: "a link inside running text" },
  // The tap target is the 44 px row it sits in with its label (the label toggles it).
  { match: 'input[type="checkbox"], input[type="radio"]', why: "a native box, tapped through its label row" },
];

for (const route of ["/ru", "/ru/menu", "/ru/order"]) {
  test(`tap targets: nothing tappable on ${route} at 390 px is under 44 px`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route);
    await page.waitForLoadState("networkidle");

    const small = await page.evaluate((exceptions) => {
      const MIN = 44;
      const found: string[] = [];
      const tappables = document.querySelectorAll<HTMLElement>(
        'a[href], button, summary, select, textarea, input:not([type="hidden"]), [role="button"], [role="tab"], label:has(> input.sr-only)',
      );
      for (const element of tappables) {
        if (element.matches(".sr-only, .sr-only *") || element.closest("[aria-hidden='true'], [inert]")) continue;
        // Inside a closed dialog or a hidden step: not on screen.
        if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: false })) continue;
        if (exceptions.some((exception) => element.matches(exception))) continue;
        // A link or button that covers its card (::after): the card is the target.
        const target = element.matches(".card-action") ? (element.closest<HTMLElement>(".lift") ?? element) : element;
        const box = target.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        const text = (element.textContent ?? "").trim() || (element instanceof HTMLInputElement ? "field" : "");
        // Half a pixel of slack for fractional layout.
        if (box.height < MIN - 0.5 || (text === "" && box.width < MIN - 0.5)) {
          const name = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
          found.push(`${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""} "${name}" ${Math.round(box.width)}×${Math.round(box.height)}`);
        }
      }
      return found;
    }, TAP_EXCEPTIONS.map((exception) => exception.match));

    expect(small, "tappable elements under 44 px").toEqual([]);
  });
}
