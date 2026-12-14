import type { Locale } from "@/i18n/config";

/**
 * A change of language on the customer site happens in place (docs/plans/admin-ux-pass.md, slice 7). It is a
 * navigation to the same page under another /{locale}, which draws the whole page anew, header included, so the
 * pieces that keep the visitor where they are meet here:
 *
 * - LocaleSwitch.tsx gives its links the transition type below and `scroll={false}`, and notes the link that was
 *   followed;
 * - PageTransition.tsx and the program-name morph play nothing for that type;
 * - SuspenseInPlace.tsx shows no skeleton for the parts of the page that load per request: the page on screen stays
 *   until the new one is whole;
 * - the new header's switch takes the focus (LocaleSwitch.tsx), and a phone sheet that was open is open again
 *   (MobileNav.tsx).
 */
export const LOCALE_TRANSITION = "locale-switch";

/** How long a followed language link is waited for; after it the page it leads to arrives as any page does. */
const FOLLOW_MS = 10_000;

type Follow = { to: Locale; at: number; sheet: boolean };

/** The language link that was followed and whose page has not arrived yet. */
let follow: Follow | null = null;

/** A language link was followed (a plain click on another language); `sheet`: it was the one in the phone sheet. */
export function followLanguage(to: Locale, sheet: boolean) {
  follow = { to, at: Date.now(), sheet };
}

/** The language change that leads to `locale`, while it is on its way. */
export function languageFollowed(locale: string): Follow | null {
  return follow && follow.to === locale && Date.now() - follow.at < FOLLOW_MS ? follow : null;
}

/** The page of the followed link is on screen: the change is over. */
export function languageArrived() {
  follow = null;
}
