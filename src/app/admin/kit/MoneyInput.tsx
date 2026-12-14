"use client";

import { useLayoutEffect, useRef, useState, type InputHTMLAttributes, type Ref } from "react";
import { groupDigits } from "@/i18n/config";

/** The digits of what was typed or pasted ("23 423 423", "23,423", "23423 сум" → "23423423"), no leading zeros. */
export function moneyDigits(text: string): string {
  return text.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
}

/**
 * The back office's money field, the one way a sum is typed: whole UZS, shown grouped as it is typed
 * ("23 423 423 423", formatSum's no-break spaces, i18n/config.ts groupDigits) with the caret kept after the same digit.
 * Only digits get in. The form posts the grouped text under `name`; every server reader strips the spaces
 * (finance readAmount, purchases parseAmount, ingredients readWholeNumber, programs `num`). `value`, `defaultValue`
 * and `onValueChange` deal in plain digits ("23423423423"), so a parent's state and checks never see a space.
 */
export function MoneyInput({
  value,
  defaultValue = "",
  onValueChange,
  className = "adm-input",
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "type" | "inputMode"> & {
  /** Plain digits, "" for none. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (digits: string) => void;
  ref?: Ref<HTMLInputElement>;
}) {
  const [inner, setInner] = useState(() => moneyDigits(String(defaultValue)));
  const digits = value === undefined ? inner : moneyDigits(String(value));
  const own = useRef<HTMLInputElement | null>(null);
  // Digits before the caret after the last keystroke: the caret goes back after the same digit once regrouped.
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const field = own.current;
    const before = caret.current;
    if (!field || before === null || document.activeElement !== field) return;
    caret.current = null;
    let position = 0;
    for (let seen = 0; position < field.value.length && seen < before; position++) {
      if (/\d/.test(field.value[position])) seen++;
    }
    field.setSelectionRange(position, position);
  });

  return (
    <input
      {...rest}
      ref={(node) => {
        own.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={groupDigits(digits)}
      onChange={(event) => {
        const field = event.currentTarget;
        const at = field.selectionStart ?? field.value.length;
        caret.current = moneyDigits(field.value.slice(0, at)).length;
        const next = moneyDigits(field.value);
        if (value === undefined) setInner(next);
        onValueChange?.(next);
      }}
      className={`${className} tabular-nums`}
    />
  );
}
