import type { Locale } from "@/i18n/config";

/** A catalogue row with a text field in every language: name_uz, name_ru and (optionally filled) name_en. */
type LocalizedRow<F extends string> = { [K in `${F}_uz` | `${F}_ru`]: string } & {
  [K in `${F}_en`]?: string | null;
};

/**
 * The one way to read catalogue text (programs, dishes, ingredients, categories) in a site language.
 * English uses the *_en value when there is one, otherwise the Russian text, so an English page is complete
 * before staff write every English field. Rows without *_en (RPC payloads that carry only name_ru and name_uz,
 * or a database before migration 0043) read Russian in English too.
 */
export function localized<F extends string>(row: LocalizedRow<F>, field: F, locale: Locale): string {
  // The signature checks the field names; inside, read the row as plain strings.
  const text = row as Record<string, string | null | undefined>;
  const russian = text[`${field}_ru`] ?? "";
  if (locale === "ru") return russian;
  if (locale === "uz") return text[`${field}_uz`] ?? "";
  const english = text[`${field}_en`];
  return typeof english === "string" && english.trim() !== "" ? english : russian;
}
