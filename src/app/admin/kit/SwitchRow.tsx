import type { InputHTMLAttributes, ReactNode } from "react";

/**
 * A yes/no setting (docs/plans/admin-ux-pass.md, F1): the words, an optional hint under them, and the switch at the
 * end. The whole row is the `<label>`, at least 44 px tall, so a tap anywhere on it flips the switch.
 *
 * The switch is a real `<input type="checkbox">` drawn by the kit (admin.css, .adm-switch): every other prop goes to
 * it as given (`name`, `value`, `defaultChecked` or `checked` + `onChange`, `disabled`, `aria-*`), so a form posts
 * exactly what a plain checkbox would and it works before the scripts run. Its accessible name is the row's text, or
 * `aria-label` when one is passed.
 */
export function SwitchRow({
  label,
  hint,
  className = "",
  textClassName = "",
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "children"> & {
  label: ReactNode;
  hint?: ReactNode;
  /** Added to the row: its padding and width in the form it sits in. */
  className?: string;
  /** Added to the words' box, for a form that lines the switch up with its other fields. */
  textClassName?: string;
}) {
  return (
    <label className={`adm-switch-row ${className}`}>
      <span className={textClassName}>
        {label}
        {hint && <span className="adm-caption">{hint}</span>}
      </span>
      <input {...input} type="checkbox" className="adm-switch" />
    </label>
  );
}
