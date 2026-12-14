import { useEffect, useRef, type RefObject } from "react";

/**
 * The error shake (docs/plans/warm-wide-motion.md, slice 3): .motion-shake in globals.css, 6 px, three damped swings,
 * 320 ms, once, `translate` only. The class goes on in the next frame and leaves on its own animationend (or after
 * 800 ms when no event comes, an old stylesheet in a kept tab). Nothing happens under prefers-reduced-motion: reduce,
 * on the server, for an element that is not on screen, or while the element is already shaking: there the red
 * border and the words say it.
 *
 * src/lib/feedback.ts builds the invalid-submit shake (and the phone's error pulse) on this; a component that has its
 * own moment for it (a toast that reports an error, a notice shown on load) uses `useShake`.
 */

export const SHAKE_CLASS = "motion-shake";
/** The keyframes' name in globals.css. */
const SHAKE_ANIMATION = "motion-shake";

/** Elements whose shake has been asked for and has not ended yet. */
const shaking = new WeakSet<HTMLElement>();

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Shakes `element` once. Returns whether the shake will play. */
export function shakeElement(element: HTMLElement | null | undefined): boolean {
  if (!element || typeof window === "undefined" || reducedMotion()) return false;
  if (element.getClientRects().length === 0 || shaking.has(element)) return false;
  shaking.add(element);

  let timer = 0;
  const done = (event?: AnimationEvent) => {
    // A child's own animation ending bubbles through here: only the element's shake ends it.
    if (event && (event.target !== element || event.animationName !== SHAKE_ANIMATION)) return;
    element.classList.remove(SHAKE_CLASS);
    element.removeEventListener("animationend", done);
    element.removeEventListener("animationcancel", done);
    window.clearTimeout(timer);
    shaking.delete(element);
  };
  // Next frame: a caller in an event handler is often ahead of the render that shows the error, and React writes the
  // whole class attribute when a class list changes, which would drop the class.
  window.requestAnimationFrame(() => {
    element.addEventListener("animationend", done);
    element.addEventListener("animationcancel", done);
    element.classList.add(SHAKE_CLASS);
    timer = window.setTimeout(() => done(), 800);
  });
  return true;
}

/**
 * A ref to put on the element that shakes when `trigger` becomes something new and truthy (an error message, a
 * message id with an error tone). The first value counts: an error that is there on the first render shakes too.
 */
export function useShake<T extends HTMLElement>(trigger: unknown): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (trigger) shakeElement(ref.current);
  }, [trigger]);
  return ref;
}
