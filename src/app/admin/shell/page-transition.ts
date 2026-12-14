/**
 * The page entry of the back office (docs/plans/warm-wide-motion.md, slice 3). AdminShell wraps <main> in one React
 * <ViewTransition> that animates only navigations carrying one of these transition types, so a server action, a
 * refresh, a Suspense reveal, the language switch or the browser's Back swaps the page as before. Styles: globals.css,
 * "Back-office page entry".
 *
 * - PAGE: a row of the sidebar (rail and phone drawer), the logo. The old page fades out, the new one fades in and
 *   rises 6 px (180 ms).
 * - TAB: a tab of the top bar's section strip: the same place, other content, so the two pages only crossfade.
 *
 * Browsers without view transitions swap the page at once; under reduced motion the global switch ends it at once.
 */
export const ADMIN_PAGE_TRANSITION = "adm-page";
export const ADMIN_TAB_TRANSITION = "adm-tab";
