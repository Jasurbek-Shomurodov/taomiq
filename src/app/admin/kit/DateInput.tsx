"use client";

import { CalendarDays } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { formatDate, parseDayInput } from "@/lib/dates";
import { ShellLocaleContext } from "../shell/ShellLocale";

/**
 * The back office's date field. A browser's own date field writes the day the way the computer is set up
 * ("13/12/2026", "12/13/2026"), so this one is a text field that reads like every other date, "13 dek. 2026"
 * (lib/dates.ts, in the screen's language), with a calendar button that opens the browser's picker.
 *
 * The form gets the day as "YYYY-MM-DD" under `name` (a hidden field, so a plain GET form works before the scripts
 * load). A typed day is read when the field is left or on Enter: day first, as "13 dek. 2026" or with dots, slashes,
 * dashes or spaces ("13.12.2026").
 * Text that is not a date goes back to the day the field held; a day outside `min`–`max` moves to the nearest
 * allowed one, as the picker itself would not offer it. Controlled with `value` + `onValueChange`, or left to itself
 * with `defaultValue`.
 *
 * `onEditingChange` tells a parent that must not act on a day the person has not seen (a confirmation) while the field
 * holds typed text that was not read yet: true from the first change, false once it is read, put back or picked.
 */
export function DateInput({
  id,
  name,
  value,
  defaultValue = "",
  onValueChange,
  onEditingChange,
  min,
  max,
  required,
  disabled,
  className = "",
  inputClassName = "",
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  /** "YYYY-MM-DD", or "" for no day. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (day: string) => void;
  onEditingChange?: (editing: boolean) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  /** For the wrapper: the field's width in its row. */
  className?: string;
  /** Added to the text field's adm-input (e.g. adm-input-compact). */
  inputClassName?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const locale = useContext(ShellLocaleContext);
  const labels = getAdminDictionary(locale).common.date;
  const show = (d: string) => (d ? formatDate(d, locale) : "");
  const [inner, setInner] = useState(defaultValue);
  const day = value ?? inner;
  // The text follows the day whenever the day changes from outside (a parent's state, a reset), not while typing.
  const [text, setText] = useState(() => show(day));
  const [textFor, setTextFor] = useState(day);
  if (textFor !== day) {
    setTextFor(day);
    setText(show(day));
  }
  const picker = useRef<HTMLInputElement>(null);

  function set(next: string) {
    setText(show(next));
    onEditingChange?.(false);
    if (next === day) return;
    if (value === undefined) setInner(next);
    onValueChange?.(next);
  }

  /** Reads what was typed: a real day (kept inside min–max), nothing (when the field may be empty), or the old day. */
  function commit() {
    const typed = text.trim();
    if (typed === "") return set(required ? day : "");
    let next = parseDayInput(typed);
    if (next === null) return set(day);
    if (min && next < min) next = min;
    if (max && next > max) next = max;
    set(next);
  }

  function openPicker() {
    const field = picker.current;
    if (!field) return;
    try {
      field.showPicker();
    } catch {
      // No showPicker (an old browser): the field itself still takes the day by typing.
      field.focus();
    }
  }

  return (
    <span className={`adm-date ${className}`}>
      <input
        id={id}
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={labels.placeholder}
        value={text}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className={`adm-input tabular-nums ${inputClassName}`}
        onChange={(event) => {
          setText(event.currentTarget.value);
          onEditingChange?.(event.currentTarget.value !== show(day));
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // Enter reads the day; it does not send a half-typed form.
          if (parseDayInput(text.trim()) !== day) event.preventDefault();
          commit();
        }}
      />
      {name && <input type="hidden" name={name} value={day} />}
      {/* The browser's calendar, opened by the button. Out of the tab order and out of sight: its own text is what
          this component replaces. It sits under the field so the calendar opens there. */}
      <input
        ref={picker}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={day}
        min={min}
        max={max}
        disabled={disabled}
        className="adm-date-native"
        onChange={(event) => {
          const next = event.currentTarget.value;
          // Clearing in the picker empties a field that may be empty; a required one keeps its day.
          if (next !== "" || !required) set(next);
        }}
      />
      <button type="button" disabled={disabled} aria-label={labels.pick} title={labels.pick} className="adm-date-btn" onClick={openPicker}>
        <CalendarDays aria-hidden="true" />
      </button>
    </span>
  );
}
