"use client";

import { useId, useRef, useState } from "react";
import type { AdminDictionary } from "@/i18n/admin";
import { ConfirmDialog } from "@/app/admin/ConfirmDialog";
import { translit } from "@/lib/translit";
import { AutoTextarea } from "@/app/admin/kit/AutoTextarea";

/**
 * A Cyrillic Uzbek text field next to its Latin sibling. "Fill from Latin" converts the Latin field's
 * current value with the same translit() the site uses as a fallback; staff then correct what the
 * converter gets wrong (Russian loanwords, names). Empty is allowed: the site converts the Latin text.
 */
export function CyrillicField({
  name,
  latinName,
  label,
  defaultValue,
  rows,
  t,
  onFill,
}: {
  /** Form field name, e.g. "name_uzc". */
  name: string;
  /** Name of the Latin field in the same form, e.g. "name_uz". */
  latinName: string;
  label: string;
  defaultValue: string;
  /** Rows for a textarea; a single-line input when omitted. */
  rows?: number;
  t: AdminDictionary["cyrillic"];
  /** Called after "Fill from Latin" changed the value (a change no input event reports). */
  onFill?: () => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(defaultValue);

  /** The Latin field's current value, converted; null when the form has no such field. */
  function converted(): string | null {
    const latin = rootRef.current?.closest("form")?.elements.namedItem(latinName);
    if (!(latin instanceof HTMLInputElement || latin instanceof HTMLTextAreaElement)) return null;
    return translit(latin.value.trim());
  }

  // Ask only when filling would overwrite different, non-empty Cyrillic text.
  function wouldOverwrite() {
    const next = converted();
    return next !== null && value.trim() !== "" && value !== next;
  }

  function fill() {
    const next = converted();
    if (next !== null && next !== value) {
      setValue(next);
      onFill?.();
    }
  }

  return (
    <div ref={rootRef} className="adm-label">
      <label htmlFor={id}>{label}</label>
      {rows ? (
        <AutoTextarea
          id={id} name={name} rows={rows} value={value} lang="uz-Cyrl"
          onChange={(e) => setValue(e.target.value)} className="adm-input"
        />
      ) : (
        <input
          id={id} name={name} value={value} lang="uz-Cyrl"
          autoCorrect="off" autoCapitalize="off" spellCheck={false}
          onChange={(e) => setValue(e.target.value)} className="adm-input"
        />
      )}
      {/* Under the field, not between the label and the field: beside its Russian and Latin siblings the three
          fields then start on one line. */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <ConfirmDialog
          trigger={t.fill}
          // Under a finger the link is 44 px tall; the negative margin keeps the line where it was.
          triggerClassName="cursor-pointer text-[15px] font-semibold text-adm-accent-ink underline underline-offset-4 hover:text-adm-text pointer-coarse:-my-3 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
          title={t.replaceTitle}
          description={t.replaceText}
          confirmLabel={t.replace}
          cancelLabel={t.keep}
          shouldAsk={wouldOverwrite}
          onConfirm={fill}
        />
        <span className="text-[15px] font-normal text-adm-muted">{t.emptyHint}</span>
      </div>
    </div>
  );
}
