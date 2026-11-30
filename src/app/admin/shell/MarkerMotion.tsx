"use client";

import { useEffect } from "react";

/** The switches whose marker slides: segmented controls (a white ::before) and underlined tabs (an ink ::after). */
const GROUPS = ".adm-segmented, .adm-tabs";
const ATTRIBUTES = ["aria-pressed", "aria-current"];

/** Whether an option is the pressed or current one, by the attribute a record names and its old value. */
function wasOn(attribute: string, oldValue: string | null): boolean {
  return attribute === "aria-pressed" ? oldValue === "true" : oldValue !== null && oldValue !== "false";
}

function isOn(option: Element): boolean {
  const current = option.getAttribute("aria-current");
  return option.getAttribute("aria-pressed") === "true" || (current !== null && current !== "false");
}

/** A CSS time token ("250ms", "0.25s") in milliseconds. */
function milliseconds(value: string, fallback: number): number {
  const number = parseFloat(value);
  if (Number.isNaN(number)) return fallback;
  return value.trim().endsWith("ms") ? number : number * 1000;
}

/**
 * Slides the marker of every segmented switch and tab row in the panel (the design language: "the ink line slides
 * from the tab pressed before to the new one; segmented switches slide a white marker the same way"). One observer for
 * the whole document, so every .adm-segmented and .adm-tabs gets it without a change at its call site, whether its
 * options are buttons (aria-pressed) or links (aria-current, after the server renders the new view). When an option
 * turns on and a sibling turns off in the same update, the new option's marker starts where the old one was and
 * settles into place: transform only, --motion-base on the --ease-out curve, read from the tokens. Nothing moves
 * under reduced motion, and a browser without the Web Animations API on pseudo-elements simply shows the new marker.
 */
export function MarkerMotion() {
  useEffect(() => {
    if (typeof Element.prototype.animate !== "function") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    const observer = new MutationObserver((records) => {
      if (reduce.matches) return;
      // The first old value per option in this batch: what it was before the update.
      const before = new Map<Element, boolean>();
      for (const record of records) {
        const option = record.target;
        if (!(option instanceof Element) || before.has(option) || !record.attributeName) continue;
        if (!option.parentElement?.matches(GROUPS)) continue;
        before.set(option, wasOn(record.attributeName, record.oldValue));
      }
      const moves = new Map<Element, { from?: Element; to?: Element }>();
      for (const [option, was] of before) {
        const now = isOn(option);
        if (was === now) continue;
        const group = option.parentElement!;
        const move = moves.get(group) ?? {};
        if (now) move.to = option;
        else move.from = option;
        moves.set(group, move);
      }
      if (moves.size === 0) return;

      const tokens = getComputedStyle(document.documentElement);
      const duration = milliseconds(tokens.getPropertyValue("--motion-base"), 250);
      const easing = tokens.getPropertyValue("--ease-out").trim() || "cubic-bezier(0.22, 1, 0.36, 1)";
      for (const [group, { from, to }] of moves) {
        if (!from || !to || !from.isConnected || !to.isConnected) continue;
        const a = from.getBoundingClientRect();
        const b = to.getBoundingClientRect();
        if (!b.width || !b.height) continue;
        const tabs = group.matches(".adm-tabs");
        // The tab line keeps its height; the segment marker takes the old option's whole box.
        const transform = tabs
          ? `translate(${a.left - b.left}px, ${a.bottom - b.bottom}px) scale(${a.width / b.width}, 1)`
          : `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`;
        try {
          to.animate([{ transform }, { transform: "none" }], {
            duration,
            easing,
            pseudoElement: tabs ? "::after" : "::before",
          });
        } catch {
          // An older engine without pseudo-element animations: the marker just appears in place.
        }
      }
    });

    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ATTRIBUTES,
    });
    return () => observer.disconnect();
  }, []);

  return null;
}
