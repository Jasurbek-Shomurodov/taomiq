import { DateInput } from "./DateInput";
import { Segmented } from "./Segmented";

/**
 * Picks the period of a report: quick choices as links (Segmented), and a custom from–to as a plain GET form, so it
 * works before the scripts load and the period lives in the address (bookmarkable, shareable). The page validates the
 * period again and falls back to its default; `min` / `max` only help the browser's own date picker. `hidden` carries
 * the page's other parameters (the open tab) through the form. A custom period has no preset highlighted.
 *
 * On phones (docs/plans/admin-ux-pass.md, P3 and A8) the presets wrap onto as many rows as they need, so every one
 * is on the screen (admin.css, .adm-segmented); From and To share a row, each a 44 px field under its own label (the
 * label beside it left too little of the field for a whole date in Uzbek), and Show takes the row under them. The
 * picker never grows wider than its column (min-w-0).
 */
export function PeriodPicker({
  action,
  presets,
  value,
  from,
  to,
  min,
  max,
  hidden = {},
  labels,
}: {
  /** The page's path, where the form sends from and to. */
  action: string;
  presets: { key: string; label: string; href: string }[];
  /** The preset in use, or null for a custom from–to. */
  value: string | null;
  from: string;
  to: string;
  min: string;
  max: string;
  hidden?: Record<string, string>;
  labels: { group: string; presets: string; custom: string; from: string; to: string; show: string };
}) {
  return (
    <div role="group" aria-label={labels.group} className="adm-no-print flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
      <Segmented label={labels.presets} items={presets} value={value ?? ""} className="max-w-full" />
      <form
        method="get"
        action={action}
        aria-label={labels.custom}
        className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2"
      >
        {Object.entries(hidden).map(([name, val]) => (
          <input key={name} type="hidden" name={name} value={val} />
        ))}
        <label className="flex min-w-0 items-center gap-1.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1">
          <span className="adm-caption font-medium">{labels.from}</span>
          <DateInput
            // Remount on a new period, so the field shows it after a preset or Back in the browser.
            key={`from-${from}`}
            name="from"
            required
            defaultValue={from}
            min={min}
            max={max}
            className="max-sm:min-w-0 sm:w-[11.5rem]"
            inputClassName="adm-input-compact"
          />
        </label>
        <label className="flex min-w-0 items-center gap-1.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1">
          <span className="adm-caption font-medium">{labels.to}</span>
          <DateInput
            // Remount on a new period, so the field shows it after a preset or Back in the browser.
            key={`to-${to}`}
            name="to"
            required
            defaultValue={to}
            min={min}
            max={max}
            className="max-sm:min-w-0 sm:w-[11.5rem]"
            inputClassName="adm-input-compact"
          />
        </label>
        <button type="submit" className="adm-btn adm-btn-outline adm-btn-sm max-sm:col-span-2">
          {labels.show}
        </button>
      </form>
    </div>
  );
}
