"use client";

import { LoaderCircle, type LucideIcon } from "lucide-react";
import { BarLabel } from "./BarLabel";

/**
 * Save for a form that edits an existing thing (docs/plans/requests-and-save-state.md, slice 1): off while nothing
 * changed (`dirty` from useDirtyForm), while the write is in flight and while `blocked` (a photo still uploading). Off
 * is the kit's disabled button, with aria-disabled beside the native attribute, and no tooltip saying why.
 *
 * `bar`: the top bar's look (BarLabel: the label from md up, an icon on a phone), with `title` set to the label.
 * `inline`: a spinner and the label in words, for a Save at the foot of a panel or beside its field.
 */
export function SaveButton({
  dirty,
  pending,
  blocked = false,
  label,
  pendingLabel,
  form,
  look = "inline",
  icon,
  className = "adm-btn adm-btn-primary",
}: {
  dirty: boolean;
  pending: boolean;
  blocked?: boolean;
  label: string;
  pendingLabel: string;
  /** The form's id, for a Save outside it (the top bar). */
  form?: string;
  look?: "bar" | "inline";
  /** The phone icon of a `bar` Save; a check by default. */
  icon?: LucideIcon;
  className?: string;
}) {
  const off = pending || blocked || !dirty;
  return (
    <button
      type="submit"
      form={form}
      disabled={off}
      aria-disabled={off || undefined}
      aria-busy={pending || undefined}
      title={look === "bar" ? label : undefined}
      data-dirty={dirty ? "true" : "false"}
      className={className}
    >
      {look === "bar" ? (
        <BarLabel label={label} pending={pending} pendingLabel={pendingLabel} icon={icon} />
      ) : (
        <>
          {pending && <LoaderCircle aria-hidden="true" className="animate-spin" />}
          {pending ? pendingLabel : label}
        </>
      )}
    </button>
  );
}
