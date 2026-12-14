"use client";

import { usePathname } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { languageFollowed } from "./locale-transition";

/**
 * The Suspense boundary of a page's per-request part (the menu's day, the order form, the account), with one
 * difference: a change of language does not fall back to the skeleton. The new language's page is a new page for
 * React, so a plain boundary would swap the content on screen for its skeleton until the data is back, and a skeleton
 * shorter than the content moves the visitor up the page. Without the boundary the navigation waits for the whole
 * page, and the page on screen stays as it is until then: the words change in place
 * (docs/plans/admin-ux-pass.md, slice 7; locale-transition.ts).
 *
 * The choice is made once, when the page is first drawn, and kept: the tree keeps its shape for the page's life. Every
 * other way of opening the page (a link, an address, the back button, the server's HTML) gets the boundary.
 */
export function SuspenseInPlace({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const locale = (usePathname() ?? "").split("/")[1] ?? "";
  const [inPlace] = useState(() => languageFollowed(locale) !== null);
  if (inPlace) return children;
  return <Suspense fallback={fallback}>{children}</Suspense>;
}
