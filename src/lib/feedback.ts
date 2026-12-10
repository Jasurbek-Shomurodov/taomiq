/**
 * Tap feedback helpers (docs/plans/tap-feedback.md): a short vibration and the invalid-submit shake. Browser only;
 * every function is a no-op on the server, under prefers-reduced-motion: reduce, and where the API is missing.
 * components/TapFeedback.tsx calls them for the whole document (taps, invalid submits); a form calls them itself
 * where the document cannot see what happened (a step check that is not a submit, a saved form).
 */

/** The one switch for every vibration on the site. */
export const HAPTICS_ENABLED = true;

export type HapticKind = "tap" | "success" | "error";

/** Milliseconds: a single pulse, or pulse, pause, pulse. 8 ms is the floor of what Android motors render. */
export const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 8,
  success: [12, 50, 18],
  error: [30, 40, 30],
};

/** A label's tap is followed by a second click on its input: one pulse for the pair. */
const TAP_GAP_MS = 60;
/** Two paths may report the same invalid submit (the form itself and the document observer): one pulse, one shake. */
const INVALID_GAP_MS = 500;

let lastHapticAt = -Infinity;
let lastInvalidAt = -Infinity;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Vibrates on phones that can (Android; iOS has no web vibration). Nothing happens without navigator.vibrate, under
 * reduced motion, on a fine pointer (a mouse or trackpad), or before the person has touched the page (the browser
 * would refuse and log it).
 */
export function haptic(kind: HapticKind): void {
  if (!HAPTICS_ENABLED || typeof window === "undefined") return;
  if (typeof navigator.vibrate !== "function") return;
  if (reducedMotion() || window.matchMedia("(pointer: fine)").matches) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const now = performance.now();
  if (kind === "tap" && now - lastHapticAt < TAP_GAP_MS) return;
  lastHapticAt = now;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    // A browser that refuses (a permissions policy, a background tab): feedback is never worth an error.
  }
}

/**
 * The box that moves for an invalid control: a checkbox or radio moves with its label or row, an input inside a
 * .field frame (the order form's phone) moves the frame, an inline message moves its block (a transform does not
 * apply to an inline box).
 */
function shakeBox(element: Element): HTMLElement | null {
  let box: Element | null = element;
  if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
    box = element.closest("label") ?? element.parentElement;
  } else {
    box = element.closest(".field") ?? element;
  }
  while (box instanceof HTMLElement && getComputedStyle(box).display === "inline") box = box.parentElement;
  return box instanceof HTMLElement ? box : null;
}

/** Boxes whose shake has been asked for and has not ended yet. */
const shaking = new WeakSet<HTMLElement>();

/**
 * One short sideways shake (.shake in globals.css: 5 px, three damped swings, 360 ms, once). Returns whether it
 * will play: not under reduced motion, not for an element that is not on screen, not while it is already shaking.
 * The class goes on in the next frame: a caller inside an event handler is often ahead of the render that marks the
 * field invalid, and React writes the whole class attribute when a class list changes, which would drop it.
 */
export function shake(element: Element | null | undefined): boolean {
  if (!element || typeof window === "undefined" || reducedMotion()) return false;
  const box = shakeBox(element);
  if (!box || box.getClientRects().length === 0 || shaking.has(box)) return false;
  shaking.add(box);

  let timer = 0;
  const done = (event?: AnimationEvent) => {
    // A child's own animation ending bubbles through here: only the box's shake ends it.
    if (event && (event.target !== box || event.animationName !== "shake")) return;
    box.classList.remove("shake");
    box.removeEventListener("animationend", done);
    box.removeEventListener("animationcancel", done);
    window.clearTimeout(timer);
    shaking.delete(box);
  };
  window.requestAnimationFrame(() => {
    box.addEventListener("animationend", done);
    box.addEventListener("animationcancel", done);
    box.classList.add("shake");
    // Without the keyframes (an old stylesheet in a kept tab) no event comes: the class still leaves.
    timer = window.setTimeout(() => done(), 800);
  });
  return true;
}

/**
 * An invalid submit: the element shakes once and the phone gives the error pulse. Safe to call from more than one
 * place for the same submit: the second call within half a second does nothing.
 */
export function invalidFeedback(element: Element | null | undefined): boolean {
  if (typeof window === "undefined") return false;
  const now = performance.now();
  if (now - lastInvalidAt < INVALID_GAP_MS) return false;
  if (!shake(element)) return false;
  lastInvalidAt = now;
  haptic("error");
  return true;
}

/** When invalidFeedback last fired (performance.now()), for the document observer to stand down after a form's own call. */
export function lastInvalidFeedbackAt(): number {
  return lastInvalidAt;
}
