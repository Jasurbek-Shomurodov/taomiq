"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { htmlLang, isLocale, localeLabel, localeName, locales, type Locale } from "@/i18n/config";
import { setAdminLocale } from "@/lib/admin/actions";

/*
 * The back-office language switch changes the language in place (docs/plans/admin-ux-pass.md, slice 7). Each switch
 * is a plain form on the setAdminLocale server action, so it works before the page's JavaScript has loaded (the
 * browser posts it and the page comes back in the new language). Once React runs, the form's action is a
 * transition: the page on screen stays drawn, with its scroll, its open drawer and whatever was typed into it, until
 * the same page arrives in the new language and replaces the words. In between, the segment that was pressed is
 * shown pressed at once and the switch is marked busy (aria-busy; admin.css draws a quiet pulse), in every switch on
 * the page (the sidebar's and the settings page's).
 */

/** The language just chosen in a switch, while its answer is on the way; null at rest. One value for the page. */
let chosen: Locale | null = null;
const listeners = new Set<() => void>();
function choose(next: Locale | null) {
  if (chosen === next) return;
  chosen = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const readChosen = () => chosen;
const readNothing = () => null;

/** The language to show pressed: the one on its way, else the one the page is in. */
function useShownLocale(locale: Locale): { shown: Locale; busy: boolean } {
  const pendingChoice = useSyncExternalStore(subscribe, readChosen, readNothing);
  return { shown: pendingChoice ?? locale, busy: pendingChoice !== null };
}

/**
 * Inside a switch's form: tells every switch which language this form is sending, from the moment it is pressed
 * until its transition ends. Renders nothing.
 */
function SendingLocale() {
  const { pending, data } = useFormStatus();
  const sent = pending ? data?.get("locale") : null;
  const sending = typeof sent === "string" && isLocale(sent) ? sent : null;
  useEffect(() => {
    if (!sending) return;
    choose(sending);
    return () => choose(null);
  }, [sending]);
  return null;
}

/** One form with a button per language; `children` draws a button's inside from whether it is the pressed one. */
function LanguageForm({
  locale,
  label,
  className,
  buttonClassName,
  children,
}: {
  locale: Locale;
  label: string;
  className: string;
  buttonClassName?: string;
  children: (code: Locale, pressed: boolean) => ReactNode;
}) {
  const { shown, busy } = useShownLocale(locale);
  return (
    <form action={setAdminLocale} role="group" aria-label={label} aria-busy={busy || undefined} className={className}>
      <SendingLocale />
      {locales.map((code) => (
        <button
          key={code}
          type="submit"
          name="locale"
          value={code}
          lang={htmlLang[code]}
          aria-label={localeName[code]}
          aria-pressed={code === shown}
          className={buttonClassName}
        >
          {children(code, code === shown)}
        </button>
      ))}
    </form>
  );
}

/**
 * The back-office language on the sign-in screens: three compact buttons, each label in its own language and script,
 * on the kit's tokens (so it follows the panel theme).
 */
export function LanguageSwitch({
  locale,
  label,
}: {
  locale: Locale;
  /** Accessible name of the group, in the current language. */
  label: string;
}) {
  const idle = "text-adm-muted group-hover:text-adm-brand-ink";
  const active = "bg-adm-accent text-adm-on-accent";
  return (
    // Each button is 36 px tall with a mouse and 44 px under a finger around a pill that stays 24 px; the negative
    // margin keeps the pills where they were in the corner.
    <LanguageForm
      locale={locale}
      label={label}
      className="adm-language -my-1.5 flex items-center gap-0.5 text-xs font-semibold pointer-coarse:-my-2.5"
      buttonClassName="group press inline-flex min-h-9 cursor-pointer items-center pointer-coarse:min-h-11"
    >
      {(code, pressed) => <span className={`rounded-full px-2 py-1 ${pressed ? active : idle}`}>{localeLabel[code]}</span>}
    </LanguageForm>
  );
}

/** The same switch as a segmented control, for the panel's sidebar foot and the settings page (.adm-segmented). */
export function LanguageSegmented({ locale, label }: { locale: Locale; label: string }) {
  return (
    <LanguageForm locale={locale} label={label} className="adm-language adm-segmented flex w-full">
      {(code) => localeLabel[code]}
    </LanguageForm>
  );
}
