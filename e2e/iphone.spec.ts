import type { Locator, Page } from "@playwright/test";
import ru from "../src/i18n/ru";
import uz from "../src/i18n/uz";
import { expect, test } from "./fixtures";

/**
 * The iPhone pass: Safari's engine (WebKit) on an iPhone's visible area with Safari's bars (393 × 660), motion on.
 * Runs only in the `iphone` project (playwright.config.ts). Every layout bug the owner found on his phone was one of
 * these: a pinned drawing eating half the screen, a scrolling row going blank, chips clipped at the top and bottom,
 * big empty bands. Each page is scrolled from top to bottom in half-screen steps first, so scroll-driven and
 * reveal-on-scroll parts have played, and the checks read numbers from the page at every step.
 *
 * - No sideways page scroll at any scroll position.
 * - Nothing pinned (sticky or fixed, and at its pinned place) covers more than 40 % of the screen.
 * - No band taller than 60 % of the screen inside <main> without any visible text, image, svg, form control or
 *   bordered or filled box.
 * - Horizontal scrolling rows keep every item whole from top to bottom (no clipped chips).
 * - Primary buttons and the bottom bars' buttons are at least 44 px tall.
 *
 * Then the home week carousel, the order and menu chip rows, the quiz steps, and a first-screen screenshot of four
 * pages in uz (e2e/iphone.spec.ts-snapshots; update with `npx playwright test --project=iphone --update-snapshots`).
 */
const LOCALES = { ru, uz } as const;
type LocaleKey = keyof typeof LOCALES;
const PAGES = ["", "/menu", "/programs", "/programs/balance", "/prices", "/order", "/calculator", "/quiz", "/delivery"];

const SCREEN = { width: 393, height: 660 };
/** A pinned element may cover at most this share of the screen. */
const PINNED_MAX = 0.4;
/** An empty band inside <main> may be at most this share of the screen. */
const EMPTY_MAX = 0.6;
/** Pinned elements allowed past PINNED_MAX (CSS selectors). None today: the header and the bottom bars are each under
 * 15 % of the screen, so they are checked like everything else. */
const PINNED_ALLOWED: string[] = [];
/** On a quiz screen (header to pinned button) an empty band may be at most this share of the screen. */
const QUIZ_GAP_MAX = 0.25;

type StepReport = {
  scrollY: number;
  scrollWidth: number;
  innerWidth: number;
  /** Pinned elements over the limit: "selector-ish name: visible px". */
  pinned: string[];
  /** Visible content in document coordinates, merged: [top, bottom][]. */
  content: [number, number][];
  main: [number, number];
};

/**
 * One scan step, run in the page at the current scroll position. Self-contained (serialised into the page).
 * Content: text (its line boxes), img/svg/video/canvas/iframe/form controls, and boxes with a visible border or a
 * fill other than the page's own background, each cut to its clipping ancestors and to the screen. Hidden things
 * (display none, visibility hidden, opacity 0) and anything inside a pinned element (it moves with the screen, not
 * the page) do not count.
 */
function scanStep({ pinnedMax, allowed }: { pinnedMax: number; allowed: string[] }): StepReport {
  const ih = window.innerHeight;
  const sy = window.scrollY;
  const main = document.querySelector("main")!;
  const mainBox = main.getBoundingClientRect();

  const describe = (el: Element) =>
    `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${String(el.getAttribute("class") ?? "")
      .split(/\s+/)
      .slice(0, 3)
      .join(".")}`;
  const px = (value: string) => (value.endsWith("px") ? parseFloat(value) : NaN);

  // Pinned: fixed, or sticky and sitting at its sticky offset.
  const pinned: string[] = [];
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    const cs = getComputedStyle(el);
    if (cs.position !== "fixed" && cs.position !== "sticky") continue;
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    if (allowed.some((selector) => el.matches(selector))) continue;
    const box = el.getBoundingClientRect();
    if (box.height === 0 || box.width === 0) continue;
    if (cs.position === "sticky") {
      const top = px(cs.top);
      const bottom = px(cs.bottom);
      const atTop = !Number.isNaN(top) && Math.abs(box.top - top) < 1.5;
      const atBottom = !Number.isNaN(bottom) && Math.abs(ih - box.bottom - bottom) < 1.5;
      if (!atTop && !atBottom) continue;
    }
    const visible = Math.min(box.bottom, ih) - Math.max(box.top, 0);
    if (visible > pinnedMax * ih) pinned.push(`${cs.position} ${describe(el)}: ${Math.round(visible)} px`);
  }

  // Clipping (vertical) and pinned ancestry, memoised per element.
  const clips = new Map<Element, [number, number]>();
  const clipOf = (el: Element | null): [number, number] => {
    if (!el || el === document.body || el === document.documentElement) return [-Infinity, Infinity];
    const known = clips.get(el);
    if (known) return known;
    const parent = clipOf(el.parentElement);
    let clip = parent;
    const cs = getComputedStyle(el);
    if (cs.overflowY !== "visible") {
      const box = el.getBoundingClientRect();
      clip = [Math.max(parent[0], box.top), Math.min(parent[1], box.bottom)];
    }
    clips.set(el, clip);
    return clip;
  };
  const pinnedInside = new Map<Element, boolean>();
  const inPinned = (el: Element | null): boolean => {
    if (!el || el === main) return false;
    const known = pinnedInside.get(el);
    if (known !== undefined) return known;
    const position = getComputedStyle(el).position;
    const result = position === "fixed" || position === "sticky" || inPinned(el.parentElement);
    pinnedInside.set(el, result);
    return result;
  };

  const alpha = (color: string) => {
    if (!color || color === "transparent") return 0;
    const match = /rgba?\(([^)]+)\)/.exec(color) ?? /color\([^ ]+ ([^)]+)\)/.exec(color);
    if (!match) return 1;
    const parts = match[1].split(/[\s,/]+/).filter(Boolean);
    return parts.length >= 4 ? parseFloat(parts[3]) : 1;
  };
  const pageBackground = getComputedStyle(document.body).backgroundColor;
  const htmlBackground = getComputedStyle(document.documentElement).backgroundColor;
  const MEDIA = new Set(["img", "svg", "video", "canvas", "iframe", "input", "textarea", "select", "picture"]);
  const SIDES = ["Top", "Right", "Bottom", "Left"] as const;

  const spans: [number, number][] = [];
  const add = (top: number, bottom: number, clip: [number, number]) => {
    const t = Math.max(top, clip[0], 0);
    const b = Math.min(bottom, clip[1], ih);
    if (b - t >= 1) spans.push([t + sy, b + sy]);
  };

  for (const el of Array.from(main.querySelectorAll("*"))) {
    const tag = el.tagName.toLowerCase();
    // Inside an svg the svg itself counts.
    if (tag !== "svg" && el.closest("svg")) continue;
    const box = el.getBoundingClientRect();
    if (box.bottom < 0 || box.top > ih || (box.width === 0 && box.height === 0)) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
    if (inPinned(el)) continue;
    const cs = getComputedStyle(el);
    const parentClip = clipOf(el.parentElement);

    let isContent = MEDIA.has(tag);
    if (!isContent) {
      isContent = SIDES.some(
        (side) =>
          parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
          cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none" &&
          alpha(cs.getPropertyValue(`border-${side.toLowerCase()}-color`)) > 0.05,
      );
    }
    if (!isContent) {
      const bg = cs.backgroundColor;
      isContent =
        (alpha(bg) > 0.05 && bg !== pageBackground && bg !== htmlBackground) || cs.backgroundImage !== "none";
    }
    if (isContent) add(box.top, box.bottom, parentClip);

    // Its own text: the line boxes, cut to this element's clip (line-clamp, sr-only and scrollers clip).
    const ownClip = clipOf(el);
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width > 0 && rect.height > 0) add(rect.top, rect.bottom, ownClip);
      }
    }
  }

  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [t, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && t <= last[1] + 1) last[1] = Math.max(last[1], b);
    else merged.push([t, b]);
  }

  return {
    scrollY: sy,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    pinned,
    content: merged.map(([t, b]) => [Math.round(t), Math.round(b)]),
    main: [Math.round(mainBox.top + sy), Math.round(mainBox.bottom + sy)],
  };
}

/** Scrolls the whole page in half-screen steps (and back to the top), scanning at each step. */
async function scrollAndScan(page: Page) {
  const steps: StepReport[] = [];
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const stride = Math.round(SCREEN.height / 2);
  for (let y = 0; ; y += stride) {
    const at = await page.evaluate((top) => {
      window.scrollTo({ top, behavior: "instant" });
      return window.scrollY;
    }, y);
    // Two frames and a short wait: scroll handlers, observers and the first frames of reveals have run.
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 120)))),
    );
    steps.push(await page.evaluate(scanStep, { pinnedMax: PINNED_MAX, allowed: PINNED_ALLOWED }));
    if (at + SCREEN.height >= height - 1 || y > height) break;
  }
  return steps;
}

/** Bands inside <main> taller than the limit with no content seen at any step. */
function emptyBands(steps: StepReport[]) {
  const [mainTop, mainBottom] = steps[steps.length - 1].main;
  const spans = steps.flatMap((step) => step.content).sort((a, b) => a[0] - b[0]);
  const gaps: string[] = [];
  let reached = mainTop;
  for (const [top, bottom] of spans) {
    if (top - reached > EMPTY_MAX * SCREEN.height) gaps.push(`${reached}–${top} (${top - reached} px)`);
    reached = Math.max(reached, bottom);
  }
  if (mainBottom - reached > EMPTY_MAX * SCREEN.height) {
    gaps.push(`${reached}–${mainBottom} (${mainBottom - reached} px, at the end of main)`);
  }
  return gaps;
}

/**
 * `selector` scrolled to the top of the screen (its own scroll margin clears the header): the largest band between the
 * header's bottom and the top of the pinned bottom bar (or the screen's foot) with no content in it.
 */
async function screenGap(page: Page, selector: string) {
  await page.locator(selector).evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 400)))),
  );
  const step = await page.evaluate(scanStep, { pinnedMax: PINNED_MAX, allowed: PINNED_ALLOWED });
  const frame = await page.evaluate(() => {
    const header = document.querySelector("header.site-header")!.getBoundingClientRect().bottom;
    const bars = Array.from(document.querySelectorAll("body *"))
      .filter((el) => {
        const cs = getComputedStyle(el);
        return (cs.position === "fixed" || cs.position === "sticky") && cs.bottom === "0px" && cs.display !== "none";
      })
      .map((el) => el.getBoundingClientRect().top)
      .filter((top) => top > 0 && top < window.innerHeight);
    return { top: header + window.scrollY, bottom: Math.min(window.innerHeight, ...bars) + window.scrollY };
  });
  let largest = 0;
  let at = "";
  let reached = frame.top;
  for (const [top, bottom] of step.content) {
    if (bottom <= reached) continue;
    if (top >= frame.bottom) break;
    if (top - reached > largest) [largest, at] = [top - reached, `${Math.round(reached - step.scrollY)}–${Math.round(top - step.scrollY)} on screen`];
    reached = Math.max(reached, bottom);
  }
  if (frame.bottom - reached > largest) {
    [largest, at] = [frame.bottom - reached, `${Math.round(reached - step.scrollY)}–${Math.round(frame.bottom - step.scrollY)} on screen, above the bar`];
  }
  return { largest: Math.round(largest), at };
}

/**
 * Items of horizontal scrollers (or of `root`'s chips when given) that stick out of their clipping box at the top or
 * the bottom. An item is a link, button, label or list item that is not inside another item of the same row.
 */
async function clippedItems(page: Page, root?: Locator) {
  const check = (scope: Element | null) => {
    const ITEM = "li, a, button, label";
    const rows: Element[] = scope
      ? [scope]
      : Array.from(document.querySelectorAll("main *")).filter((el) => {
          const cs = getComputedStyle(el);
          return (cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1;
        });
    const out: string[] = [];
    for (const row of rows) {
      const items = Array.from(row.querySelectorAll(ITEM)).filter(
        (item) => !item.parentElement?.closest(ITEM) || !row.contains(item.parentElement.closest(ITEM)),
      );
      for (const item of items) {
        if (!item.checkVisibility()) continue;
        const box = item.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        // The nearest ancestor that clips vertically (a scroller or overflow hidden).
        let clipper: Element | null = item.parentElement;
        while (clipper && clipper !== document.body && getComputedStyle(clipper).overflowY === "visible") {
          clipper = clipper.parentElement;
        }
        if (!clipper || clipper === document.body) continue;
        const outer = clipper.getBoundingClientRect();
        const top = outer.top + clipper.clientTop;
        const bottom = top + clipper.clientHeight;
        if (box.top < top - 0.5 || box.bottom > bottom + 0.5) {
          out.push(
            `${(item.textContent ?? "").trim().slice(0, 30)}: ${box.top.toFixed(1)}–${box.bottom.toFixed(1)} in ${top.toFixed(1)}–${bottom.toFixed(1)} (${String(clipper.getAttribute("class") ?? clipper.tagName).slice(0, 50)})`,
          );
        }
      }
    }
    return out;
  };
  return root ? root.evaluate(check) : page.evaluate(check, null);
}

/** Primary buttons in <main> and every button in a bottom bar that are visible and under 44 px tall. */
async function smallTapTargets(page: Page) {
  return page.evaluate(() => {
    const bars = Array.from(document.querySelectorAll("body *")).filter((el) => {
      const cs = getComputedStyle(el);
      return (cs.position === "fixed" || cs.position === "sticky") && cs.bottom === "0px" && cs.display !== "none";
    });
    const targets = new Set<Element>([
      ...Array.from(document.querySelectorAll("main :is(.btn-primary, .btn-accent, .btn-forest)")),
      ...bars.flatMap((bar) => Array.from(bar.querySelectorAll("a, button"))),
    ]);
    return Array.from(targets)
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1 && box.height < 44)
      .map(({ el, box }) => `${(el.textContent ?? "").trim().slice(0, 30) || el.outerHTML.slice(0, 60)}: ${box.height.toFixed(1)} px`);
  });
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

test.beforeEach(async ({ page }) => {
  expect(page.viewportSize(), "the iPhone's visible area").toEqual(SCREEN);
});

for (const locale of Object.keys(LOCALES) as LocaleKey[]) {
  for (const path of PAGES) {
    const route = `/${locale}${path}`;

    test(`iphone: ${route} fits, pins nothing large, has no empty band and keeps tap targets`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status()).toBe(200);
      await settle(page);
      expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: no-preference)").matches), "motion is on").toBe(
        true,
      );

      const steps = await scrollAndScan(page);
      expect(steps.length, "the page was scrolled").toBeGreaterThan(1);
      const wide = steps.filter((step) => step.scrollWidth > step.innerWidth || step.scrollWidth > SCREEN.width);
      expect(
        wide.map((step) => `at ${step.scrollY}: ${step.scrollWidth} px`),
        "the page scrolls sideways",
      ).toEqual([]);
      const pinned = [...new Set(steps.flatMap((step) => step.pinned.map((item) => `${item} (at ${step.scrollY})`)))];
      expect(pinned, `pinned elements over ${PINNED_MAX * 100} % of the screen`).toEqual([]);
      expect(emptyBands(steps), `bands in <main> over ${EMPTY_MAX * 100} % of the screen with nothing in them`).toEqual([]);
      expect(await clippedItems(page), "row items clipped at the top or bottom").toEqual([]);
      expect(await smallTapTargets(page), "primary and bottom bar buttons under 44 px").toEqual([]);
    });
  }

  /**
   * The quiz, step by step. The page-wide check above sees only the first step, and its 60 % limit is more than the
   * free height of a quiz screen, so each step is also seen as a visitor sees it: the quiz scrolled to the top, under
   * the header, with its pinned button at the bottom. Between the header and the button no band is empty for more
   * than QUIZ_GAP_MAX of the screen (the choices share the free height; the empty space above the button was a bug).
   */
  test(`iphone: /${locale}/quiz has no empty band on any step`, async ({ page }) => {
    await page.goto(`/${locale}/quiz`);
    await settle(page);
    const next = page.locator("form button[type='submit']");
    const choose = (index: number) => page.locator("label").filter({ has: page.getByRole("radio") }).nth(index).click();
    const check = async (step: string, limit: number) => {
      const steps = await scrollAndScan(page);
      expect(emptyBands(steps), `${step}: empty bands`).toEqual([]);
      expect(await smallTapTargets(page), `${step}: small tap targets`).toEqual([]);
      const gap = await screenGap(page, `main section[aria-label="${LOCALES[locale].quiz.short}"]`);
      expect(gap.largest, `${step}: the largest empty band on the quiz's screen (${gap.at})`).toBeLessThanOrEqual(
        limit * SCREEN.height,
      );
    };

    await check("goal", QUIZ_GAP_MAX);
    await choose(0);
    await next.click();
    await expect(page.locator("#quiz-q-activity")).toBeVisible();
    await check("activity", QUIZ_GAP_MAX);

    await choose(1);
    await next.click();
    await expect(page.locator("#quiz-age")).toBeVisible();
    await check("body", QUIZ_GAP_MAX);

    await choose(0);
    await page.locator("#quiz-age").fill("30");
    await page.locator("#quiz-height").fill("170");
    await page.locator("#quiz-weight").fill("70");
    await next.click();
    await expect(page.locator("#quiz-age")).toHaveCount(0);
    await check("result", QUIZ_GAP_MAX);
  });

  /** The week carousel keeps cards painted in the row: after it settles, and after a finger swipes it far and back. */
  test(`iphone: /${locale} week carousel shows its cards, also after a swipe`, async ({ page }) => {
    const dictionary = LOCALES[locale];
    await page.goto(`/${locale}`);
    await settle(page);
    await page.locator("[data-week-section]").scrollIntoViewIfNeeded();
    await expect(page.locator("[data-week-carousel][data-ready]")).toBeVisible();
    const row = page.getByRole("region", { name: dictionary.menu.week.region });
    await page.waitForTimeout(2000);

    const cardsInRow = () =>
      row.evaluate((scroller) => {
        const frame = scroller.getBoundingClientRect();
        return Array.from(scroller.querySelectorAll<HTMLElement>("[data-week-card]")).filter((card) => {
          const box = card.getBoundingClientRect();
          const inside = box.right > frame.left + 1 && box.left < frame.right - 1 && box.bottom > frame.top && box.top < frame.bottom;
          return inside && parseFloat(getComputedStyle(card).opacity) >= 0.5 && card.innerText.trim().length > 0;
        }).length;
      });
    expect(await cardsInRow(), "day cards painted in the row after 2 s").toBeGreaterThanOrEqual(2);

    // A finger: touchstart, the row follows in small steps with touchmove, touchend. Then the same way back.
    const swipe = (distance: number) =>
      row.evaluate(async (scroller, by) => {
        const fire = (type: string) => {
          let event: Event;
          try {
            event = new TouchEvent(type, { bubbles: true, cancelable: false });
          } catch {
            event = new Event(type, { bubbles: true });
          }
          scroller.dispatchEvent(event);
        };
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        fire("touchstart");
        const steps = 40;
        for (let i = 0; i < steps; i++) {
          scroller.scrollLeft += by / steps;
          fire("touchmove");
          await frame();
        }
        fire("touchend");
        // The glide after the finger lifts.
        for (let i = 0; i < 10; i++) {
          scroller.scrollLeft += by / steps / (i + 2);
          await frame();
        }
      }, distance);

    const start = await row.evaluate((el) => el.scrollLeft);
    await swipe(2400);
    expect(await row.evaluate((el) => el.scrollLeft), "the swipe moved the row").toBeGreaterThan(start + 1500);
    expect(await cardsInRow(), "day cards painted far to the right").toBeGreaterThanOrEqual(2);
    await swipe(-2400);
    expect(await cardsInRow(), "day cards painted after swiping back").toBeGreaterThanOrEqual(2);
    // The touch hold is over and the drift picks up again.
    await page.waitForTimeout(3000);
    expect(await cardsInRow(), "day cards painted once the drift resumes").toBeGreaterThanOrEqual(2);
  });

  test(`iphone: /${locale}/order ingredient chips are whole from top to bottom`, async ({ page }) => {
    await page.goto(`/${locale}/order?program=light&kcal=1500`);
    await settle(page);
    const strip = page.locator("[data-ingredient-strip]").filter({ visible: true });
    await strip.scrollIntoViewIfNeeded();
    await expect(strip.getByRole("listitem")).toHaveCount(12);
    expect(await clippedItems(page, strip.getByRole("region")), "clipped ingredient chips").toEqual([]);
    // Scrolled along, the last chips too.
    await strip.getByRole("region").evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: "instant" }));
    expect(await clippedItems(page, strip.getByRole("region")), "clipped ingredient chips at the end").toEqual([]);
  });

  test(`iphone: /${locale}/menu allergen chips are whole once opened`, async ({ page }) => {
    const dictionary = LOCALES[locale];
    await page.goto(`/${locale}/menu?day=1`);
    await settle(page);
    const row = page.locator("[data-allergen-filter] > summary");
    await row.scrollIntoViewIfNeeded();
    await row.click();
    const chips = page.getByRole("group", { name: dictionary.allergens.filter });
    await expect(chips).toBeVisible();
    await expect(chips.getByRole("link")).toHaveCount(10);
    expect(await clippedItems(page, chips), "clipped allergen chips").toEqual([]);
    for (const chip of await chips.getByRole("link").all()) {
      expect((await chip.boundingBox())!.height, "an allergen chip's tap height").toBeGreaterThanOrEqual(44);
    }
    // The menu's own scrolling rows (the strip, the day picker) once the filter is open.
    expect(await clippedItems(page), "row items clipped at the top or bottom").toEqual([]);
  });
}

/**
 * The first screen of four pages in uz, against the baselines in e2e/iphone.spec.ts-snapshots. Animations are
 * stopped for the shot (finite ones end at their last frame, so the home page's scroll-linked call-to-action bar is
 * shown), and anything that moves or follows the date is masked.
 */
test.describe("first screen", () => {
  for (const [name, route] of [
    ["home", "/uz"],
    ["menu", "/uz/menu"],
    ["order", "/uz/order"],
    ["quiz", "/uz/quiz"],
  ] as const) {
    test(`iphone: ${route} first screen matches the baseline`, async ({ page }) => {
      await page.goto(route);
      await settle(page);
      await expect(page).toHaveScreenshot(`${name}-uz.png`, {
        animations: "disabled",
        caret: "hide",
        mask: [page.locator("[data-week-carousel], .day-scroller, [data-today]")],
      });
    });
  }
});
