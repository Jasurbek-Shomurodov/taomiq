"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef } from "react";
import { ANSWER_EXPECTED_EVENT, haptic, invalidFeedback, lastInvalidFeedbackAt, type HapticKind } from "@/lib/feedback";

/**
 * Tap feedback for the whole document (docs/plans/tap-feedback.md), mounted once in each root layout. It renders
 * nothing on the server and nothing visible at rest; everything it does is listen:
 *
 *  1. Navigation pending. A tap on an internal link that will change the page marks that link `data-nav-pending` at
 *     once (globals.css and admin.css draw it: a chip takes the selected look, a button or link stays dimmed, a card
 *     stays pressed) and, if the page has not arrived after 120 ms, starts the 2 px progress line at the top. Both
 *     end when the address changes, or after 10 s.
 *  2. Haptics. A tap that changes a choice (chips, radio cards, steppers, toggles) or presses a primary button gives
 *     an 8 ms pulse on phones that can vibrate. `data-haptic="tap|success|error"` on an element or an ancestor
 *     names the pulse; `data-haptic="off"` silences it.
 *  3. Shake on an invalid submit. After a submit, the first field that turns aria-invalid="true" (or, with none,
 *     the first role="alert" message that appears or changes) shakes once and the phone gives the error pulse. Typing or
 *     tapping again stands it down, so live validation never shakes. A confirmed dialog whose action is not a submit
 *     arms it the same way (expectAnswer in src/lib/feedback.ts), so a refusal shakes too.
 *  4. An empty touchstart listener, which is what makes iOS Safari apply :active to links and buttons.
 */

/** A page that arrives sooner than this never shows the line. */
const LINE_DELAY_MS = 120;
/** A navigation that never changes the address (cancelled, a download, a redirect back) is let go after this. */
const PENDING_TIMEOUT_MS = 10_000;
/** How long the finished line takes to fade (the CSS transition), before it is put back at the start. */
const LINE_FADE_MS = 450;
/** After a submit, how long a late answer may still shake. */
const ARMED_MS = 15_000;

/** A choice that changes state, or a primary action. Plain text links, nav links and rows are not here. */
const HAPTIC_TAPS = [
  ".chip",
  ".btn-primary",
  ".btn-accent",
  ".btn-forest",
  ".btn-gold",
  ".adm-btn-primary",
  ".adm-segmented > *",
  ".adm-tabs > *",
  '[role="tab"]',
  '[role="switch"]',
  '[role="radio"]',
  "[aria-pressed]",
  'input[type="checkbox"]',
  'input[type="radio"]',
  'label:has(input[type="checkbox"], input[type="radio"])',
].join(", ");

const DISABLED = ':disabled, [aria-disabled="true"]';

function hapticFor(target: Element): HapticKind | null {
  const marked = target.closest("[data-haptic]");
  if (marked) {
    const kind = marked.getAttribute("data-haptic");
    return kind === "tap" || kind === "success" || kind === "error" ? kind : null;
  }
  const control = target.closest(HAPTIC_TAPS);
  if (!control || control.matches(DISABLED) || control.querySelector(":scope > input:disabled")) return null;
  return "tap";
}

/** The internal link under a click, when following it will change the page in this tab. */
function navigatingLink(event: MouseEvent): HTMLAnchorElement | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement)) return null;
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
  if (link.origin !== window.location.origin) return null;
  // The same page (a hash link, the current chip): nothing will arrive.
  if (link.pathname === window.location.pathname && link.search === window.location.search) return null;
  // Files and API routes answer with a download, not a page.
  if (link.pathname.startsWith("/api/") || /\.[a-z0-9]{2,5}$/i.test(link.pathname)) return null;
  // "own": the group shows its own pending state (the menu's day circles). "off": no pending look at all.
  if (link.closest("[data-nav-feedback]")) return null;
  return link;
}

/** Document order, for "the first invalid field". */
function firstOnScreen(elements: Element[]): Element | null {
  let first: Element | null = null;
  for (const element of elements) {
    if (!element.isConnected || element.getClientRects().length === 0) continue;
    if (!first || first.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) first = element;
  }
  return first;
}

export function TapFeedback() {
  const pending = useRef<HTMLAnchorElement | null>(null);
  const line = useRef<HTMLDivElement | null>(null);
  const timers = useRef({ line: 0, safety: 0, fade: 0 });

  /** The page arrived (or the wait was given up): the link lets go and the line finishes. */
  const arrive = useCallback(() => {
    const t = timers.current;
    window.clearTimeout(t.line);
    window.clearTimeout(t.safety);
    pending.current?.removeAttribute("data-nav-pending");
    pending.current = null;
    const bar = line.current;
    if (bar?.dataset.state === "loading") {
      bar.dataset.state = "done";
      window.clearTimeout(t.fade);
      t.fade = window.setTimeout(() => {
        bar.dataset.state = "idle";
      }, LINE_FADE_MS);
    }
  }, []);

  useEffect(() => {
    const t = timers.current;
    // The progress line: one fixed element, made here so the server HTML never carries it.
    const bar = document.createElement("div");
    bar.className = "nav-progress";
    bar.dataset.state = "idle";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
    line.current = bar;

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const kind = hapticFor(target);
      if (kind) haptic(kind);

      const link = navigatingLink(event);
      if (!link) return;
      arrive();
      pending.current = link;
      link.setAttribute("data-nav-pending", "");
      t.line = window.setTimeout(() => {
        window.clearTimeout(t.fade);
        bar.dataset.state = "loading";
      }, LINE_DELAY_MS);
      t.safety = window.setTimeout(arrive, PENDING_TIMEOUT_MS);
    };

    // Shake on an invalid submit: armed by a submit, stood down by the next keystroke or tap.
    let armedAt = -Infinity;
    const armed = () => performance.now() - armedAt < ARMED_MS;
    const arm = () => {
      armedAt = performance.now();
    };
    const disarm = () => {
      armedAt = -Infinity;
    };
    // The browser's own validation (a form without noValidate) reports each invalid field; the first one shakes.
    const onInvalid = (event: Event) => {
      arm();
      if (event.target instanceof Element && invalidFeedback(event.target)) disarm();
    };

    const observer = new MutationObserver((records) => {
      if (!armed()) return;
      // The form reported this submit itself (src/lib/feedback.ts, invalidFeedback): nothing to add.
      if (lastInvalidFeedbackAt() >= armedAt) return disarm();
      const fields: Element[] = [];
      const alerts: Element[] = [];
      const isAlert = (element: Element | null | undefined): element is Element =>
        Boolean(element?.matches('[role="alert"]') && element.textContent?.trim());
      for (const record of records) {
        const target = record.target;
        if (record.type === "attributes") {
          if (!(target instanceof Element)) continue;
          if (record.attributeName === "role") {
            // A status line that became an error (role="status" → "alert").
            if (isAlert(target)) alerts.push(target);
          } else if (target.getAttribute("aria-invalid") === "true") fields.push(target);
          continue;
        }
        if (record.type === "characterData") {
          // An alert that is always in the page, with new words.
          const owner = target.parentElement?.closest('[role="alert"]');
          if (isAlert(owner)) alerts.push(owner);
          continue;
        }
        for (const node of record.addedNodes) {
          if (node instanceof Element) {
            if (node.matches('[aria-invalid="true"]')) fields.push(node);
            fields.push(...node.querySelectorAll('[aria-invalid="true"]'));
            if (isAlert(node)) alerts.push(node);
            for (const inner of node.querySelectorAll('[role="alert"]')) if (isAlert(inner)) alerts.push(inner);
          }
          const owner = node.parentElement?.closest('[role="alert"]');
          if (isAlert(owner)) alerts.push(owner);
        }
      }
      const culprit = firstOnScreen(fields) ?? firstOnScreen(alerts);
      if (culprit && invalidFeedback(culprit)) disarm();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["aria-invalid", "role"],
    });

    // Back and forward, and a page restored from the back/forward cache: no link is waiting any more.
    const onReturn = () => arrive();
    const noop = () => {};

    document.addEventListener("click", onClick);
    document.addEventListener("submit", arm, true);
    document.addEventListener(ANSWER_EXPECTED_EVENT, arm);
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", disarm, true);
    document.addEventListener("keydown", disarm, true);
    document.addEventListener("pointerdown", disarm, true);
    document.addEventListener("touchstart", noop, { passive: true });
    window.addEventListener("pageshow", onReturn);
    window.addEventListener("popstate", onReturn);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", arm, true);
      document.removeEventListener(ANSWER_EXPECTED_EVENT, arm);
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", disarm, true);
      document.removeEventListener("keydown", disarm, true);
      document.removeEventListener("pointerdown", disarm, true);
      document.removeEventListener("touchstart", noop);
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("popstate", onReturn);
      observer.disconnect();
      arrive();
      window.clearTimeout(t.fade);
      bar.remove();
      line.current = null;
    };
  }, [arrive]);

  // useSearchParams needs a Suspense boundary on prerendered pages (node_modules/next/dist/docs/01-app/
  // 03-api-reference/04-functions/use-search-params.md); the watcher renders nothing, so neither does the fallback.
  return (
    <Suspense fallback={null}>
      <Arrival onArrive={arrive} />
    </Suspense>
  );
}

/** Tells the component when the address has changed: the navigation that was pending is on screen. */
function Arrival({ onArrive }: { onArrive: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    onArrive();
  }, [pathname, search, onArrive]);
  return null;
}
