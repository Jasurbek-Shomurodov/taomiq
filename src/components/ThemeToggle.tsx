"use client";

import { Moon, Sun } from "./icons";
import { setSiteTheme, useSiteTheme } from "./theme";

export type ThemeLabels = { dark: string; toDark: string; toLight: string };

/**
 * The public site's light/dark switch (docs/plans/color-palette-theming.md). One accessible name ("Тёмная тема") with
 * its state in aria-pressed; the tooltip says what a press will do. Everything that shows the state (which icon, the
 * switch's knob) is drawn by CSS from the theme on <html> (globals.css, .theme-moon, .theme-switch), so it is right
 * from the first paint, before React knows the theme.
 *
 * - `icon`: a 44 px icon button, in the header from lg (between the language switch and the order button).
 * - `row`: a full-width row with its text label and a switch, in the phone and tablet sheet (MobileNav.tsx), so the
 *   390 px header row does not get a fourth control.
 */
export function ThemeToggle({
  labels,
  variant = "icon",
  className = "",
}: {
  labels: ThemeLabels;
  variant?: "icon" | "row";
  className?: string;
}) {
  const dark = useSiteTheme() === "dark";
  const toggle = () => setSiteTheme(dark ? "light" : "dark");

  if (variant === "row") {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={dark}
        title={dark ? labels.toLight : labels.toDark}
        className={`press flex min-h-14 w-full items-center justify-between gap-4 text-base text-foreground ${className}`}
      >
        <span className="inline-flex items-center gap-3">
          <Moon aria-hidden className="theme-moon size-5 text-muted-foreground" />
          <Sun aria-hidden className="theme-sun size-5 text-muted-foreground" />
          {labels.dark}
        </span>
        <span aria-hidden className="theme-switch" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={labels.dark}
      aria-pressed={dark}
      title={dark ? labels.toLight : labels.toDark}
      className={`press inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground ${className}`}
    >
      <Moon aria-hidden className="theme-moon size-[1.125rem]" />
      <Sun aria-hidden className="theme-sun size-[1.125rem]" />
    </button>
  );
}
