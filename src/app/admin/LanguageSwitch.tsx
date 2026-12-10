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
  const idle = "text-adm-muted group-hover:text-adm-brand-ink";
  const active = "bg-adm-accent text-adm-on-accent";
  return (
    // Each button is 36 px tall with a mouse and 44 px under a finger around a pill that stays 24 px; the negative
    // margin keeps the pills where they were in the corner.
    <form
      action={setAdminLocale}
      role="group"
      aria-label={label}
      className="-my-1.5 flex items-center gap-0.5 text-xs font-semibold pointer-coarse:-my-2.5"
    >
      {locales.map((code) => (
        <button
          key={code}
          type="submit"
          name="locale"
          value={code}
          lang={htmlLang[code]}
          aria-label={localeName[code]}
          aria-pressed={code === locale}
          className="group press inline-flex min-h-9 cursor-pointer items-center pointer-coarse:min-h-11"
        >
          <span className={`rounded-full px-2 py-1 ${code === locale ? active : idle}`}>{localeLabel[code]}</span>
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
