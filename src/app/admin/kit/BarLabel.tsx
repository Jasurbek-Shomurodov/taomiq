import { Check, LoaderCircle, type LucideIcon } from "lucide-react";

/**
 * The inside of a Save or Create button that sits in the top bar (docs/plans/admin-ux-pass.md, P2). From md up it is
 * the label alone, as these buttons always were. On a phone the bar keeps its room for the title, so the button
 * shows an icon only: a check (or `icon`: a plus for Create), and a spinner while the write is in flight, since the
 * "Saving…" text is then out of sight. The label stays the button's accessible name (.adm-bar-label, admin.css).
 * Put it inside the button, and give the button `title={label}`.
 */
export function BarLabel({
  label,
  pending = false,
  pendingLabel,
  icon: Icon = Check,
}: {
  label: string;
  pending?: boolean;
  /** The label while the write is in flight ("Сохраняем…"). */
  pendingLabel?: string;
  icon?: LucideIcon;
}) {
  return (
    <>
      {pending ? (
        <LoaderCircle aria-hidden="true" className="animate-spin md:hidden" />
      ) : (
        <Icon aria-hidden="true" className="md:hidden" />
      )}
      <span className="adm-bar-label">{pending && pendingLabel ? pendingLabel : label}</span>
    </>
  );
}
