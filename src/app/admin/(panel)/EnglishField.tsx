import type { AdminDictionary } from "@/i18n/admin";
import { AutoTextarea } from "@/app/admin/kit/AutoTextarea";

/**
 * An optional English text field next to its Russian and Uzbek siblings (programs, dishes, ingredients, categories).
 * Empty is allowed: the English site shows the Russian text (src/lib/data/localized.ts).
 */
export function EnglishField({
  name,
  label,
  defaultValue,
  rows,
  maxLength,
  t,
}: {
  /** Form field name, e.g. "name_en". */
  name: string;
  label: string;
  defaultValue: string;
  /** Rows for a textarea; a single-line input when omitted. */
  rows?: number;
  maxLength?: number;
  t: AdminDictionary["englishField"];
}) {
  return (
    <label className="adm-label">
      {label}
      {rows ? (
        <AutoTextarea name={name} rows={rows} defaultValue={defaultValue} maxLength={maxLength} lang="en" className="adm-input" />
      ) : (
        <input
          name={name} defaultValue={defaultValue} maxLength={maxLength} lang="en"
          autoCorrect="off" autoCapitalize="off" spellCheck={false} className="adm-input"
        />
      )}
      <span className="text-[16px] font-normal text-adm-muted">{t.emptyHint}</span>
    </label>
  );
}
