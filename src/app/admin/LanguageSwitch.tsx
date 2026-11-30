import { htmlLang, localeLabel, localeName, locales, type Locale } from "@/i18n/config";
import { setAdminLocale } from "@/lib/admin/actions";

/**
 * The back-office language on the sign-in screens: three compact buttons, each label in its own language and script,
 * on the kit's tokens (so it follows the panel theme). A plain form, so it works before the page's JavaScript has
 * loaded.
 */
export function LanguageSwitch({
  locale,
  label,
}: {
  locale: Locale;
  /** Accessible name of the group, in the current language. */
  label: string;
}) {
  const idle = "text-adm-muted hover:text-adm-brand-ink";
  const active = "bg-adm-accent text-adm-on-accent";
  return (
    <form action={setAdminLocale} role="group" aria-label={label} className="flex items-center gap-0.5 text-xs font-semibold">
      {locales.map((code) => (
        <button
          key={code}
          type="submit"
          name="locale"
          value={code}
          lang={htmlLang[code]}
          aria-label={localeName[code]}
          aria-pressed={code === locale}
          className={`press cursor-pointer rounded-full px-2 py-1 ${code === locale ? active : idle}`}
        >
          {localeLabel[code]}
        </button>
      ))}
    </form>
  );
}

/**
 * The same switch as a segmented control, for the panel's sidebar foot (.adm-segmented, full width). Same action,
 * also a plain form.
 */
export function LanguageSegmented({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={setAdminLocale} role="group" aria-label={label} className="adm-segmented flex w-full">
      {locales.map((code) => (
        <button
          key={code}
          type="submit"
          name="locale"
          value={code}
          lang={htmlLang[code]}
          aria-label={localeName[code]}
          aria-pressed={code === locale}
        >
          {localeLabel[code]}
        </button>
      ))}
    </form>
  );
}
