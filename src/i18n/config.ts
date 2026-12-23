/**
 * The site's languages. Everything that lists them (static params, sitemap, hreflang, the switch,
 * the proxy, isLocale) derives from this array, in the switch's order. The code is the URL segment, the
 * database column suffix (name_en) and the dictionary file name. Uzbek Cyrillic (uzc) was dropped on
 * 13 Dec 2026 (docs/plans/english-locale.md): its old URLs redirect to uz in src/proxy.ts.
 */
export const locales = ["uz", "ru", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "uz";

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

/**
 * A locale read from storage (staff.locale, orders.locale, the admin_locale cookie, a setting). Rows and cookies from
 * before 13 Dec 2026 may hold the retired Uzbek Cyrillic code "uzc": it reads as "uz". null when not a locale.
 */
export function storedLocale(value: unknown): Locale | null {
  if (value === "uzc") return "uz";
  return typeof value === "string" && isLocale(value) ? value : null;
}

/** BCP 47 tag for <html lang>, hreflang and schema.org inLanguage. */
export const htmlLang: Record<Locale, string> = { uz: "uz-Latn", ru: "ru", en: "en" };

/**
 * The language for Intl.NumberFormat. Uzbek writes figures as Russian does ("1 234,5"), and Chrome ships no Uzbek number
 * data: asked for uz-Latn it answers "1,234.5", so the page differed from the server's and was drawn twice.
 */
export const numberLang: Record<Locale, string> = { uz: "ru", ru: "ru", en: "en" };

/** Open Graph locale. */
export const ogLocale: Record<Locale, string> = { uz: "uz_UZ", ru: "ru_UZ", en: "en_US" };

/** The language switch, each label in its own language. */
export const localeLabel: Record<Locale, string> = { uz: "Oʻz", ru: "Рус", en: "Eng" };

/** The language's full name in that language, for the switch's accessible names. */
export const localeName: Record<Locale, string> = { uz: "Oʻzbekcha", ru: "Русский", en: "English" };

/** The language named in English, for machine-read summaries (/llms.txt). */
export const localeNameEn: Record<Locale, string> = {
  uz: "Uzbek (Latin script)",
  ru: "Russian",
  en: "English",
};

/** The language named in Russian, for staff-facing text (order alerts, the admin). */
export const localeNameRu: Record<Locale, string> = {
  uz: "узбекский",
  ru: "русский",
  en: "английский",
};

/**
 * The word for a count: forms = ["день", "дня", "дней"] (one, few, many). Russian rule by default; the Uzbek
 * dictionary repeats one form. English (locale "en") takes forms[0] for 1 and forms[1] otherwise, so an English
 * dictionary writes ["day", "days", "days"] (or ["day", "days"]). Pass the page's locale wherever the forms come
 * from a dictionary.
 */
export function plural(n: number, forms: readonly string[], locale?: Locale): string {
  if (locale === "en") return Math.abs(n) === 1 ? forms[0] : (forms[1] ?? forms[0]);
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

/**
 * Group thousands with a no-break space (U+00A0): 215000 → "215 000", never wrapped mid-number.
 * Written as an escape so an editor cannot turn it into a plain space.
 */
export function formatSum(amount: number): string {
  return groupDigits(Math.round(amount).toString());
}

/**
 * The same grouping on a string of digits, so a money field can show what is being typed ("23423423423" →
 * "23 423 423 423") without turning it into a number first. A leading "-" stays in front.
 */
export function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
