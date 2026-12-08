/**
 * The public site's theme constants (components/theme.tsx), in a plain module so server code can read them too: a value
 * imported from a "use client" file arrives on the server as a client reference.
 */
export type SiteTheme = "light" | "dark";

/** Where the person's choice is kept (localStorage, this device only). */
export const THEME_STORAGE_KEY = "taomiq-theme";

/** The browser bar per theme: the page colour (--background in globals.css). */
export const BAR_COLOR: Record<SiteTheme, string> = { light: "#fafafa", dark: "#0a0a0a" };
