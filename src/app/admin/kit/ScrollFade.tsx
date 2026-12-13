"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The fixed frame around a row that scrolls sideways (its first child: the page tabs in the top bar, .adm-tabs): the
 * edge the row has more behind fades out, at every width, so a cut label reads as "there is more" (admin.css,
 * .adm-scroll-fade). The frame only marks which sides have more (data-fade-start, data-fade-end), written straight to
 * the element on scroll and resize, so scrolling never re-renders the page. A child that does not scroll (a day
 * switcher in the tab strip, tabs that fit) gets no fade. A .adm-segmented switch never needs the frame: it wraps.
 */
export function ScrollFade({ children, className = "" }: { children: ReactNode; className?: string }) {
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let scroller: Element | null = null;
    const update = () => {
      const row = element.firstElementChild;
      const more = row ? row.scrollWidth - row.clientWidth : 0;
      element.toggleAttribute("data-fade-start", row !== null && more > 1 && row.scrollLeft > 1);
      element.toggleAttribute("data-fade-end", row !== null && more > 1 && row.scrollLeft < more - 1);
    };
    const sizes = new ResizeObserver(update);
    /** The row can be replaced (another page's tabs in the same slot), and its options change: watch what is there. */
    const watch = () => {
      const row = element.firstElementChild;
      if (row !== scroller) {
        scroller?.removeEventListener("scroll", update);
        scroller = row;
        scroller?.addEventListener("scroll", update, { passive: true });
      }
      sizes.disconnect();
      sizes.observe(element);
      if (row) {
        sizes.observe(row);
        for (const option of Array.from(row.children)) sizes.observe(option);
      }
      update();
    };
    const changes = new MutationObserver(watch);
    changes.observe(element, { childList: true, subtree: true });
    watch();
    return () => {
      changes.disconnect();
      sizes.disconnect();
      scroller?.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <div ref={frame} className={`adm-scroll-fade ${className}`}>
      {children}
    </div>
  );
}
