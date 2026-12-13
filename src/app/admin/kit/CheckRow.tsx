import type { InputHTMLAttributes, ReactNode } from "react";

type BoxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "children">;

/**
 * One tick among several (docs/plans/admin-ux-pass.md, F1): the kit's 18 px box (admin.css, .adm-check), then its
 * words. The whole row is the `<label>`, at least 44 px tall. The box is a real `<input type="checkbox">` and takes
 * every other prop as given, so the form posts what a plain checkbox would. For a yes/no setting use `SwitchRow`.
 */
export function CheckRow({ children, className = "", ...input }: BoxProps & { children: ReactNode; className?: string }) {
  return (
    <label className={`adm-check-row ${className}`}>
      <input {...input} type="checkbox" className="adm-check" />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/**
 * A tick with no words beside it (a table's row selection): the same box inside a 44 px square that takes the tap.
 * It has no visible name, so `aria-label` is required.
 */
export function CheckBox({ className = "", ...input }: BoxProps & { "aria-label": string; className?: string }) {
  return (
    <label className={`adm-check-hit ${className}`}>
      <input {...input} type="checkbox" className="adm-check" />
    </label>
  );
}
