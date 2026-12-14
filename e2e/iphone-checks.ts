import type { Locator, Page } from "@playwright/test";

/**
 * What the two iPhone passes share: the public site's (e2e/iphone.spec.ts, the `iphone` project) and the back
 * office's (e2e/admin-iphone.spec.ts, the `account-iphone` project). Both run Safari's engine (WebKit) with an
 * iPhone profile on the phone's visible area with Safari's bars.
 */

/** An iPhone's visible area with Safari's bars, the size the owner tests at. */
export const SCREEN = { width: 393, height: 660 };

/** The page has loaded what it asked for and its fonts are in, so widths are final. */
export async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await entranceSettled(page);
}

/**
 * The entrances are over (docs/plans/warm-wide-motion.md, slice 3): the stagger that fades a row of tiles or cards up
 * 8 px (.motion-stagger, .adm-stat-grid) and the rolling figures' strips. Positions read during them are off by the
 * travel, so tops of one row would differ.
 */
export async function entranceSettled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return (
            target instanceof Element &&
            (target.classList.contains("rn-strip") || target.parentElement?.matches(".motion-stagger, .adm-stat-grid") === true)
          );
        })
        .map((animation) => animation.finished.catch(() => undefined)),
    ).then(() => undefined),
  );
}

/**
 * Items of horizontal scrollers (or of `root`'s chips when given) that stick out of their clipping box at the top or
 * the bottom. An item is a link, button, label or list item that is not inside another item of the same row.
 */
export async function clippedItems(page: Page, root?: Locator) {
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
