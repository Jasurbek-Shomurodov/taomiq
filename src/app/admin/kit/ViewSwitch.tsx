"use client";

import { LayoutGrid, List } from "lucide-react";

export type ListView = "cards" | "list";

/** A year: the view is a convenience, nothing breaks when it expires. */
const VIEW_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Remembers a list page's view in its own cookie (one per page: the dishes' and the tech cards' are separate), so the
 * server renders the view the person chose last time and the page never paints the other one first.
 */
export function rememberView(cookie: string, view: ListView) {
  document.cookie = `${cookie}=${view}; Path=/; Max-Age=${VIEW_COOKIE_MAX_AGE}; SameSite=Lax`;
}

/**
 * The photo cards / table switch of a list page (docs/plans/warm-wide-motion.md, slice 5): a two-option .adm-segmented
 * with the grid and list icons; the words show from a tablet up and stay the buttons' names on a phone.
 */
export function ViewSwitch({
  value,
  onChange,
  label,
  cards,
  list,
}: {
  value: ListView;
  onChange: (next: ListView) => void;
  /** The group's accessible name, and the two options' words. */
  label: string;
  cards: string;
  list: string;
}) {
  return (
    <div role="group" aria-label={label} className="adm-segmented">
      <button type="button" aria-pressed={value === "cards"} onClick={() => onChange("cards")} title={cards}>
        <LayoutGrid aria-hidden="true" className="size-4" />
        <span className="max-sm:sr-only">{cards}</span>
      </button>
      <button type="button" aria-pressed={value === "list"} onClick={() => onChange("list")} title={list}>
        <List aria-hidden="true" className="size-4" />
        <span className="max-sm:sr-only">{list}</span>
      </button>
    </div>
  );
}
