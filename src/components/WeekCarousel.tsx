"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** One day of the carousel, every text already in the page's language. */
export type WeekCard = {
  day: number;
  /** "Kun 12" */
  label: string;
  /** "1 798 kkal" */
  kcal: string;
  /** The mark on the day the kitchen cooks today ("bugun tayyorlanadi"); absent on the other days. */
  today?: string;
  /** That day on /menu. */
  href: string;
  meals: { slot: string; name: string }[];
};

/** Drift speed, px per second, and how long the drift waits after the person's own scroll (finger, trackpad, wheel). */
const SPEED = 28;
const TOUCH_HOLD_MS = 2500;
/** After the person's scroll has been still this long, the view is put back into the middle copies. */
const SETTLE_MS = 180;
/** The cards are repeated until there are at least this many, so the loop never shows its end on a wide screen. */
const MIN_CARDS = 24;
/** At least this many copies of the week, and the one the view starts on: room to scroll far both ways by hand. */
const MIN_COPIES = 6;
const HOME_COPY = 2;

/**
 * The home page's week on a curve (docs/plans/menu-week-carousel.md): day cards drifting slowly along an arch, each
 * naming that day's meals. A native horizontal scroller, so a finger, a trackpad and the keyboard scroll it, and
 * without JavaScript it is a plain scrollable row. One frame loop moves it and tells each card how far it is from the
 * middle (--d signed, --a absolute); globals.css (.week-card) turns that into the drop, tilt, scale and fade.
 *
 * It moves only while it is on screen in a visible tab, and stops under a pointer, a touch, keyboard focus and the
 * pause button. Under reduced motion it never moves by itself (the button is hidden in CSS); the arch stays.
 */
export function WeekCarousel({
  cards,
  labels,
}: {
  cards: WeekCard[];
  labels: { region: string; pause: string; play: string };
}) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [stopped, setStopped] = useState(false);
  const stoppedRef = useRef(false);

  useEffect(() => {
    const el = scroller.current;
    const box = root.current;
    if (!el || !box) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-week-card]"));
    const copies = Array.from(el.querySelectorAll<HTMLElement>("[data-week-copy]"));
    if (items.length === 0 || copies.length <= HOME_COPY + 1) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Phones and other touch screens get a straight row: no arch, tilt or fade. Writing two properties on every card
    // on every frame makes the browser redraw the whole row each frame, and iPhone Safari, busy with a fast page
    // scroll, then shows the row blank. A flat row is drawn once and only slides.
    const flatQuery = window.matchMedia("(max-width: 47.999rem), (pointer: coarse)");
    let flat = flatQuery.matches;
    let pageScrollUntil = 0;
    let loop = 0; // one copy's width: the loop's period
    let half = 0;
    let reach = 1;
    let centers: number[] = [];
    let pos = 0;
    let written = 0;
    let last = 0;
    let frame = 0;
    let visible = false;
    let hover = false;
    let touchUntil = 0;
    let touching = false;
    let settle = 0;

    const measure = () => {
      loop = copies[1].offsetLeft - copies[0].offsetLeft;
      half = el.clientWidth / 2;
      reach = Math.max(half, 300);
      centers = items.map((item) => item.offsetLeft + item.offsetWidth / 2);
    };
    const paint = (at: number) => {
      if (flat) return;
      for (let i = 0; i < items.length; i++) {
        const d = Math.max(-1.6, Math.min(1.6, (centers[i] - at - half) / reach));
        // At the clamp the card is well outside the screen on either side (reach is at least half the row): mark it,
        // so it is drawn flat and costs no layer (globals.css, [data-week-far]); its --d and --a need no update.
        const far = Math.abs(d) >= 1.6;
        if (far !== items[i].hasAttribute("data-week-far")) items[i].toggleAttribute("data-week-far", far);
        if (far) continue;
        items[i].style.setProperty("--d", d.toFixed(4));
        items[i].style.setProperty("--a", Math.abs(d).toFixed(4));
      }
    };
    // Keep the view inside the middle copies, so there is always more row on both sides. Not while a card has
    // keyboard focus: the browser has just scrolled to it, and a jump would take it away.
    // Keyboard focus only (:focus-visible). A mouse click or a drag also leaves focus on the card it touched, and that
    // focus stays there until the person clicks elsewhere: holding the row for it stopped the drift for good.
    const keyboardFocus = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement && el.contains(active) && active.matches(":focus-visible");
    };
    const wrap = (at: number) => {
      if (loop <= 0 || keyboardFocus()) return at;
      if (at >= loop * (HOME_COPY + 1)) return at - loop;
      if (at < loop * (HOME_COPY - 0.5)) return at + loop;
      return at;
    };
    // Is the mouse really still over the row? A leave event can be missed (the page scrolled the row away from a
    // resting pointer, a drag ended outside the window), and a hold that never ends would stop the row for good.
    const hovering = () => {
      if (hover && !el.matches(":hover")) hover = false;
      return hover;
    };
    const moving = (now: number) =>
      visible && !document.hidden && !reduce.matches && !stoppedRef.current && !hovering() && now >= touchUntil &&
      now >= pageScrollUntil &&
      !keyboardFocus();

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(64, now - (last || now)) / 1000;
      last = now;
      const run = moving(now);
      box.dataset.state = run ? "running" : "paused";
      if (!run) return;
      // The row is somewhere we did not put it: the person is scrolling it (a trackpad, a wheel, the keyboard). Step
      // aside at once; the scroll handler holds the drift until they are done.
      if (Math.abs(el.scrollLeft - written) > 1.5) return;
      pos = wrap(pos + SPEED * dt);
      el.scrollLeft = pos;
      written = el.scrollLeft;
      paint(written);
    };
    const start = () => {
      if (frame) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    // The person's own scroll (finger, trackpad, wheel, keyboard, scrollbar) always wins. While it runs the row is
    // never written to: setting the position in the middle of a scroll stops a trackpad's or a wheel's glide in
    // Chrome and Safari, and on iPhone can leave the row unpainted. The drift waits TOUCH_HOLD_MS after the last
    // movement, and the jump back into the middle copies is made only once the scroll has come to rest.
    const settleNow = () => {
      settle = 0;
      if (touching || drag) {
        settle = window.setTimeout(settleNow, SETTLE_MS);
        return;
      }
      const at = wrap(el.scrollLeft);
      if (at !== el.scrollLeft) el.scrollLeft = at;
      pos = written = el.scrollLeft;
      paint(written);
    };
    const onScroll = () => {
      if (Math.abs(el.scrollLeft - written) <= 1.5) return; // our own step: already painted
      pos = written = el.scrollLeft;
      paint(written);
      if (drag) return; // a mouse pull wraps in its own handler
      touchUntil = Math.max(touchUntil, performance.now() + TOUCH_HOLD_MS);
      window.clearTimeout(settle);
      settle = window.setTimeout(settleNow, SETTLE_MS);
    };
    // A wheel or trackpad gesture over the row holds the drift from its first event, before the row has moved.
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey)
        touchUntil = Math.max(touchUntil, performance.now() + TOUCH_HOLD_MS);
    };
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === "mouse") hover = true;
    };
    const onLeave = () => {
      hover = false;
    };
    // A mouse can take the row and pull it: press, hold and drag (a finger and a trackpad scroll it natively). The row
    // follows the pointer one to one; the drift is already held by the hover. A press that travelled is a drag, not a
    // click: the click that follows it on a card is swallowed, so the card does not open.
    let drag: { id: number; x: number; from: number; moved: boolean } | null = null;
    let swallowClick = false;
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, from: el.scrollLeft, moved: false };
      swallowClick = false;
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 6) return;
        drag.moved = true;
        box.toggleAttribute("data-dragging", true);
        el.setPointerCapture(drag.id);
      }
      event.preventDefault();
      // The pull wraps the loop itself: past the middle copies the row jumps by one loop and the pull goes on from there.
      const to = drag.from - dx;
      const at = wrap(to);
      drag.from += at - to;
      el.scrollLeft = at; // the scroll handler paints the arch
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      swallowClick = drag.moved;
      if (drag.moved && el.hasPointerCapture(drag.id)) el.releasePointerCapture(drag.id);
      drag = null;
      box.removeAttribute("data-dragging");
    };
    const onClickCapture = (event: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    };
    // The browser's own drag of a link (its ghost image) would take the gesture away.
    const onDragStart = (event: DragEvent) => event.preventDefault();
    const onTouch = (event: TouchEvent) => {
      touching = event.touches.length > 0;
      touchUntil = performance.now() + TOUCH_HOLD_MS;
    };
    const applyFlat = () => {
      flat = flatQuery.matches;
      box.toggleAttribute("data-week-flat", flat);
      if (flat) for (const item of items) item.removeAttribute("data-week-far");
    };
    const onResize = () => {
      applyFlat();
      measure();
      pos = written = el.scrollLeft;
      paint(written);
    };
    // The row holds still while the page itself scrolls, and for a moment after: nothing in it changes then, so the
    // browser has nothing to redraw in the middle of the scroll.
    const onPageScroll = () => {
      pageScrollUntil = performance.now() + 250;
    };

    applyFlat();
    measure();
    pos = loop * HOME_COPY;
    el.scrollLeft = pos;
    pos = written = el.scrollLeft;
    paint(written);
    box.dataset.ready = "";

    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClickCapture, true);
    el.addEventListener("dragstart", onDragStart);
    el.addEventListener("touchstart", onTouch, { passive: true });
    el.addEventListener("touchmove", onTouch, { passive: true });
    el.addEventListener("touchend", onTouch, { passive: true });
    el.addEventListener("touchcancel", onTouch, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onPageScroll, { passive: true });
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            visible = Boolean(entry?.isIntersecting);
            if (visible) start();
            else stop();
          });
    if (observer) observer.observe(el);
    else {
      visible = true;
      start();
    }

    return () => {
      stop();
      observer?.disconnect();
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClickCapture, true);
      el.removeEventListener("dragstart", onDragStart);
      box.removeAttribute("data-dragging");
      el.removeEventListener("touchstart", onTouch);
      el.removeEventListener("touchmove", onTouch);
      el.removeEventListener("touchend", onTouch);
      el.removeEventListener("touchcancel", onTouch);
      el.removeEventListener("wheel", onWheel);
      window.clearTimeout(settle);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onPageScroll);
      box.removeAttribute("data-week-flat");
      delete box.dataset.ready;
      delete box.dataset.state;
    };
  }, [cards.length]);

  if (cards.length === 0) return null;
  const copies = Math.max(MIN_COPIES, Math.ceil(MIN_CARDS / cards.length));

  return (
    <div ref={root} className="week" data-week-carousel>
      <div ref={scroller} className="week-scroller" role="region" aria-label={labels.region} tabIndex={0}>
        {Array.from({ length: copies }, (_, copy) => {
          // One copy is the real one (the view starts on it); the others only fill the loop.
          const real = copy === HOME_COPY;
          return (
            <ul key={copy} className="week-track" data-week-copy={copy} aria-hidden={real ? undefined : true} inert={!real}>
              {cards.map((card) => (
                <li key={card.day} className="flex">
                  <Link href={card.href} className="week-card" data-week-card tabIndex={real ? undefined : -1}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="label label-wide tabular text-foreground">{card.label}</span>
                      <span className="tabular text-sm font-semibold text-foreground">{card.kcal}</span>
                    </span>
                    {card.today && (
                      <span className="mt-2 self-start rounded-full bg-warm-tint px-2 py-0.5 text-[11px] font-semibold uppercase tracking-label text-warm-ink">
                        {card.today}
                      </span>
                    )}
                    <span className="mt-4 grid gap-3">
                      {card.meals.map((meal, i) => (
                        <span key={i} className="grid gap-0.5 border-t border-border pt-3 first:border-t-0 first:pt-0">
                          <span className="text-[11px] font-semibold uppercase tracking-label text-muted-foreground">
                            {meal.slot}
                          </span>
                          <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{meal.name}</span>
                        </span>
                      ))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          );
        })}
      </div>
      <button
        type="button"
        className="week-toggle press"
        aria-pressed={stopped}
        onClick={() => {
          stoppedRef.current = !stoppedRef.current;
          setStopped(stoppedRef.current);
        }}
      >
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="currentColor">
          {stopped ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
        </svg>
        {stopped ? labels.play : labels.pause}
      </button>
    </div>
  );
}
