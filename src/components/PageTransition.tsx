import { ViewTransition, type ReactNode } from "react";
import { LOCALE_TRANSITION } from "./locale-transition";

/**
 * The page change: the old page fades out (160 ms), then the new one fades in and rises 12 px (240 ms).
 * Styles: globals.css, "Page change".
 *
 * Every public page.tsx wraps its content in this, not the layout: layouts persist across navigations, so
 * enter and exit would never fire there. `default="none"`: an update of a page that stays mounted (the menu's
 * day and program links, a Suspense reveal, a server action) does not fade the whole page, so the menu's own
 * day cross-fade and skeleton reveal play alone. The header and the phone call-to-action bar are named in
 * the layout and never animate (globals.css).
 *
 * A language change (LocaleSwitch.tsx) is a navigation to the same page under another /{locale}, which mounts the
 * page anew; it carries its own transition type and plays no fade here: the words change where the visitor is.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{ [LOCALE_TRANSITION]: "none", default: "page-in" }}
      exit={{ [LOCALE_TRANSITION]: "none", default: "page-out" }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
