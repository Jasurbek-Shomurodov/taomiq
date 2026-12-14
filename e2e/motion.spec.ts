import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The motion primitives (docs/plans/warm-wide-motion.md, slice 3), on the back office against the local Supabase mock
 * (the `account` projects; the mock's "staff-" sessions are the owner):
 *
 * - Rolling figures (components/motion/RollingNumber.tsx) never misalign, the bug of Zar Kebab's roll: every digit mask
 *   of a figure has the figure's top and one height, before, during and after the roll; when the roll is over each strip
 *   stands an exact whole number of lines up, and the digits it shows are the figure's real text. A new value given
 *   mid-roll carries on and still stops on a whole line.
 * - Under reduced motion the figure is final at once: nothing rolls.
 * - An error shakes (.motion-shake): a panel form whose submit fails its checks, and a refused sign-in.
 */
const ru = getAdminDictionary("ru");

async function signIn(page: Page, adminURL: (path?: string) => string, tag: string) {
  const session = `staff-motion-${tag.replace(/\W+/g, "-").slice(0, 50)}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

type Figure = {
  text: string;
  shown: string;
  root: { top: number };
  masks: { top: number; height: number; offset: number }[];
  /** Static characters and the unit: their content box and, for the baseline, the line's height (a mask's). */
  chars: { char: string; top: number; height: number }[];
};

/** Every rolling figure on the page: its real text, the text its strips show now, and each mask's box and strip offset. */
function readFigures(page: Page): Promise<Figure[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-rolling-number]"))
      .filter((root) => root.getClientRects().length > 0)
      .map((root) => {
        const rootBox = root.getBoundingClientRect();
        const masks = Array.from(root.querySelectorAll<HTMLElement>(".rn-mask")).map((mask) => {
          const box = mask.getBoundingClientRect();
          const strip = mask.querySelector<HTMLElement>(".rn-strip")!.getBoundingClientRect();
          return { top: box.top, height: box.height, offset: strip.top - box.top };
        });
        const chars = Array.from(root.querySelectorAll<HTMLElement>(".rn-char")).map((part) => {
          const box = part.getBoundingClientRect();
          return { char: part.dataset.ch ?? "", top: box.top, height: box.height };
        });
        // What is drawn: line n of a strip is blank (0) or the digit n − 1; then the unit after a space.
        let shown = "";
        let next = 0;
        for (const part of Array.from(root.querySelectorAll<HTMLElement>(".rn-mask, .rn-char, .rn-unit"))) {
          if (part.classList.contains("rn-char")) shown += part.dataset.ch ?? "";
          else if (part.classList.contains("rn-unit")) shown += ` ${part.dataset.ch ?? ""}`;
          else {
            const { height, offset } = masks[next++];
            const line = Math.round(-offset / height);
            shown += line === 0 ? "" : String(line - 1);
          }
        }
        return { text: root.querySelector(".sr-only")!.textContent ?? "", shown, root: { top: rootBox.top }, masks, chars };
      }),
  );
}

/** Resolves when every roll on the page has ended (the CSS animations and transitions of the strips). */
function rollsEnded(page: Page) {
  return page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.classList.contains("rn-strip");
        })
        .map((animation) => animation.finished.catch(() => undefined)),
    ).then(() => undefined),
  );
}

/**
 * Every mask of a figure has the figure's top and one height, and the static characters sit on the digits' baseline:
 * a character's glyph box is centred in the one-em line exactly as each strip line's is (the same font, the same
 * line-height), so its top is the mask's top plus half the difference of the two heights.
 */
function expectAligned(figures: Figure[], when: string) {
  for (const figure of figures) {
    for (const mask of figure.masks) {
      expect(Math.abs(mask.top - figure.root.top), `${when}: "${figure.text}" mask top = figure top`).toBeLessThan(0.5);
      expect(Math.abs(mask.height - figure.masks[0].height), `${when}: "${figure.text}" masks are one height`).toBeLessThan(0.1);
    }
    const line = figure.masks[0];
    if (!line) continue;
    for (const char of figure.chars) {
      const expected = line.top + (line.height - char.height) / 2;
      expect(Math.abs(char.top - expected), `${when}: "${figure.text}" "${char.char}" sits on the digits' baseline`).toBeLessThan(0.5);
    }
  }
}

function expectWholeLines(figures: Figure[]) {
  for (const figure of figures) {
    for (const mask of figure.masks) {
      const lines = -mask.offset / mask.height;
      expect(Math.abs(lines - Math.round(lines)), `"${figure.text}": the strip stops on a whole line (${lines})`).toBeLessThan(0.01);
    }
    expect(figure.shown, "what is drawn is the figure").toBe(figure.text);
  }
}

test("a rolling figure's digits share one top and height, and every strip stops on a whole line", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title);
  await page.goto(adminURL("/"));
  const figures = page.locator(".adm-stat-grid [data-rolling-number]").filter({ visible: true });
  // The overview's KPI tiles roll: at least one figure has digits.
  await expect(page.locator(".adm-stat-grid .rn-mask").filter({ visible: true }).first()).toBeVisible();

  // Mid-roll (the first paint's roll lasts 700 ms): the masks stand still, only the strips move.
  expectAligned(await readFigures(page), "mid-roll");
  await rollsEnded(page);
  const settled = await readFigures(page);
  expect(settled.length).toBeGreaterThan(0);
  expectAligned(settled, "settled");
  expectWholeLines(settled);
  // The figure is read once: what is drawn is hidden from assistive technology and has no text of its own.
  const money = figures.filter({ has: page.locator(".rn-unit") }).first();
  await expect(money.locator(".rn-figure")).toHaveAttribute("aria-hidden", "true");
  expect(await money.evaluate((node) => node.textContent)).toBe(await money.locator(".sr-only").textContent());
  expect(await money.locator(".sr-only").textContent()).toMatch(/^\d[\d ]* \S+$/);

  // The made-up owner of the mock has no orders, so the overview's figures are short. A long grouped sum in the money
  // tile's place, drawn as the component draws it, rolls in just as aligned: eight digits, two grouping spaces, a unit.
  await money.evaluate((root) => {
    const text = "72 000 905";
    const unit = root.querySelector<HTMLElement>(".rn-unit")!;
    const parts = Array.from(text).map((char) =>
      /\d/.test(char)
        ? `<span class="rn-mask"><span class="rn-strip" style="--rn-p: ${Number(char) + 1}"></span></span>`
        : `<span class="rn-char" data-ch="${char}"></span>`,
    );
    root.innerHTML =
      `<span class="sr-only">${text} ${unit.dataset.ch}</span>` +
      `<span class="rn-figure" aria-hidden="true">${parts.join("")}</span>` +
      unit.outerHTML;
  });
  const long = await readFigures(page);
  expect(long.some((figure) => figure.masks.length === 8)).toBe(true);
  expectAligned(long, "a long sum, mid-roll");
  await rollsEnded(page);
  expectAligned(await readFigures(page), "a long sum, settled");
  expectWholeLines(await readFigures(page));

  // A new value mid-roll: the strip carries on from where it is and still stops on a whole line.
  await page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>(".adm-stat-grid .rn-strip")!;
    strip.style.setProperty("--rn-p", "9");
    return new Promise<void>((done) =>
      setTimeout(() => {
        strip.style.setProperty("--rn-p", "4");
        done();
      }, 150),
    );
  });
  expectAligned(await readFigures(page), "re-rolling");
  await rollsEnded(page);
  const offset = await page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>(".adm-stat-grid .rn-strip")!;
    const mask = strip.parentElement!.getBoundingClientRect();
    return (strip.getBoundingClientRect().top - mask.top) / mask.height;
  });
  expect(Math.abs(offset + 4), `the strip stops on line 4 (${offset})`).toBeLessThan(0.01);
});

test("under reduced motion a rolling figure is final at once", async ({ page, adminURL }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, adminURL, info.title);
  await page.goto(adminURL("/"));
  await expect(page.locator(".adm-stat-grid .rn-mask").filter({ visible: true }).first()).toBeVisible();
  // No wait: what is on screen the moment the figures are there is the final text.
  const figures = await readFigures(page);
  expect(figures.length).toBeGreaterThan(0);
  expectAligned(figures, "reduced motion");
  expectWholeLines(figures);
  const running = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.classList.contains("rn-strip") && animation.playState === "running";
        }).length,
  );
  expect(running, "no strip is rolling").toBe(0);
});

/** Notes every element that gets the .motion-shake class (its tag, id and first words). */
async function recordShakes(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __shaken: string[] }).__shaken = seen;
    new MutationObserver((records) => {
      for (const record of records) {
        const element = record.target as HTMLElement;
        if (!element.classList.contains("motion-shake")) continue;
        const name = `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${element.getAttribute("name") ? `[name=${element.getAttribute("name")}]` : ""}`;
        if (!seen.includes(name)) seen.push(name);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
  });
}

const shaken = (page: Page) => page.evaluate(() => (window as unknown as { __shaken: string[] }).__shaken);

test("a panel form whose submit fails its checks shakes the first invalid field", async ({ page, adminURL }, info) => {
  await recordShakes(page);
  await signIn(page, adminURL, info.title);
  await page.goto(adminURL("/equipment/new"));
  const name = page.locator("form#equipment-form input[name=name]");
  await expect(name).toBeVisible();
  // The page's scripts have taken over the form (its own check runs, not the browser's).
  await page.waitForFunction(() => {
    const form = document.querySelector("form#equipment-form");
    return form !== null && Object.keys(form).some((key) => key.startsWith("__react"));
  });
  await page.getByRole("button", { name: ru.common.save }).filter({ visible: true }).first().click();

  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect.poll(() => shaken(page)).toContain("input[name=name]");
  // The class leaves when the shake is over.
  await expect(name).not.toHaveClass(/motion-shake/);
});

test("a refused sign-in shakes its message", async ({ page, adminURL }) => {
  await recordShakes(page);
  await page.goto(adminURL("/login"));
  const email = page.locator("input[name=email]");
  await expect(email).toBeVisible();
  await page.waitForFunction(() => {
    const form = document.querySelector("input[name=email]")?.closest("form");
    return form != null && Object.keys(form).some((key) => key.startsWith("__react"));
  });
  await email.fill("nobody@example.com");
  await page.locator("input[name=password]").fill("not-the-password");
  await page.locator("input[name=password]").press("Enter");

  // Next.js keeps an empty role="alert" route announcer on the page; the message is the one with words.
  const alert = page.getByRole("alert").filter({ visible: true, hasText: /\S/ });
  await expect(alert).toBeVisible();
  await expect.poll(() => shaken(page)).toContain("p");
});

test("the site's sign-in, sent back refused, shakes its message once on arrival", async ({ page }) => {
  // The customer site (docs/plans/warm-wide-motion.md, slice 8): the provider's refusal is on the page when it loads,
  // with no submit before it, so the form shakes it itself (LoginForm, useShake).
  await recordShakes(page);
  await page.goto("/ru/login?error=failed");
  const alert = page.locator('p[role="alert"]');
  await expect(alert).toBeVisible();
  await expect.poll(() => shaken(page)).toEqual(["p"]);
  await expect(alert).not.toHaveClass(/motion-shake/);
});
