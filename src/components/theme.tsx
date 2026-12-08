"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { InlineScript } from "./InlineScript";
import { BAR_COLOR, THEME_STORAGE_KEY, type SiteTheme } from "./theme-config";

/**
 * The public site's light or dark theme, on <html data-theme> (docs/plans/color-palette-theming.md). The person's
 * choice lives in localStorage["taomiq-theme"] ("light" | "dark"), on this device only: nothing is sent to the server,
 * so the privacy text does not change. With no choice the site follows the device's system theme, live, until someone
 * presses the toggle (ThemeToggle.tsx).
 *
 * The attribute and the browser bar colour are set by <ThemeScript /> in the <head> while the page is parsed, before
 * the first paint (node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md, "Themes").
 * Nothing is read on the server, so every page stays prerendered. The back office has its own theme, cookie and
 * toggle (admin/shell/theme.tsx); the two never share a document (separate root layouts). The dark palette
 * (globals.css) applies on screens only, so paper prints light.
 */
const ATTRIBUTE = "data-theme";
const EVENT = "taomiq-theme";
const SYSTEM_DARK = "(prefers-color-scheme: dark)";

// One script for the first paint and for system changes later (it stays in the document across soft navigations).
// It owns <meta name="theme-color"> (the layout states none: React would hydrate a stated one by its attributes and add a
// second copy once the colour changed), creating it on first run. Private modes that refuse storage fall back to the
// system theme.
const THEME_SCRIPT = `(function(){try{var d=document.documentElement,q=window.matchMedia(${JSON.stringify(SYSTEM_DARK)}),c=${JSON.stringify(BAR_COLOR)};function s(){try{var v=window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});return v==="light"||v==="dark"?v:null}catch(e){return null}}function a(){var t=s()||(q.matches?"dark":"light");d.setAttribute(${JSON.stringify(ATTRIBUTE)},t);var m=document.querySelectorAll('meta[name="theme-color"]');if(!m.length){var b=document.createElement("meta");b.name="theme-color";document.head.appendChild(b);m=[b]}for(var i=0;i<m.length;i++)m[i].content=c[t]}a();q.addEventListener("change",function(){if(!s()){a();window.dispatchEvent(new Event(${JSON.stringify(EVENT)}))}})}catch(e){}})()`;

function savedTheme(): SiteTheme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): SiteTheme {
  return window.matchMedia(SYSTEM_DARK).matches ? "dark" : "light";
}

function applyTheme(theme: SiteTheme) {
  document.documentElement.setAttribute(ATTRIBUTE, theme);
  const bars = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (bars.length === 0) {
    const bar = document.createElement("meta");
    bar.name = "theme-color";
    bar.content = BAR_COLOR[theme];
    document.head.appendChild(bar);
  }
  bars.forEach((bar) => {
    bar.content = BAR_COLOR[theme];
  });
}

/**
 * In the public root layout's <head>. Also re-applies the theme after mount: React's Strict Mode remount in development
 * resets <html> to the attributes it renders, clearing the script's (a no-op in production).
 */
export function ThemeScript() {
  useLayoutEffect(() => {
    const theme = savedTheme() ?? systemTheme();
    if (document.documentElement.getAttribute(ATTRIBUTE) === theme) return;
    applyTheme(theme);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return <InlineScript html={THEME_SCRIPT} />;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

const currentTheme = (): SiteTheme => (document.documentElement.getAttribute(ATTRIBUTE) === "dark" ? "dark" : "light");

/** The theme on screen. "light" on the server and during hydration (the server cannot know it), the real one after. */
export function useSiteTheme(): SiteTheme {
  return useSyncExternalStore(subscribe, currentTheme, () => "light");
}

/** The person's choice: kept on this device and browser, and from now on the system theme is ignored. */
export function setSiteTheme(theme: SiteTheme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage refused (private mode): the theme still changes for this page.
  }
  applyTheme(theme);
  window.dispatchEvent(new Event(EVENT));
}

/** The theme on <html> right now, for code outside React's render (a third-party widget's own theme option). */
export function themeOnScreen(): SiteTheme {
  return typeof document === "undefined" ? "light" : currentTheme();
}
