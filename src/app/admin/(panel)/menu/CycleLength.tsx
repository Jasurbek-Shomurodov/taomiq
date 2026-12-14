"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import type { FormState } from "@/lib/admin/actions";
import { cycleChange, readCycleLength, type CycleChange } from "@/lib/admin/menu-cycle";
import { setMenuCycle } from "@/lib/admin/menu-cycle-actions";
import { MAX_CYCLE_DAYS, MIN_CYCLE_DAYS, type MenuCycle } from "@/lib/data/types";
import { ConfirmDialog } from "../../ConfirmDialog";
import { FormMessage } from "../finance/payroll/FormMessage";

/** What the menu screen knows of the cycle: its anchor and length, today in Tashkent, and whether this person may change it. */
export type CycleInfo = MenuCycle & { today: string; canEdit: boolean };

/**
 * "Days in the menu cycle" under the day grid (docs/plans/menu-cycle-length.md). The owner types a length and confirms
 * a dialog that says what happens: the days that leave the cycle (kept, back if it is lengthened) or join it (their
 * kept menu, or empty), and whether today keeps its cycle day or the cycle starts again today. Everyone else sees the
 * length. After a save the page refreshes (the grid has the new number of days); a day past the new length goes to
 * the day served today.
 */
export function CycleLength({ cycle, day, locale }: { cycle: CycleInfo; day: number; locale: Locale }) {
  const m = getAdminDictionary(locale).menu;
  const c = m.cycleLength;
  const router = useRouter();
  const [text, setText] = useState(String(cycle.days));
  const [message, setMessage] = useState<FormState>({});
  const [pending, startTransition] = useTransition();
  // What the dialog says, fixed when it opens: the page refreshes with the new cycle while the dialog closes.
  const [asked, setAsked] = useState<CycleChange | null>(null);

  if (!cycle.canEdit) {
    return (
      <p className="adm-caption" data-testid="menu-cycle-length">
        <span className="font-semibold text-adm-text">{c.label}:</span> <span className="tabular-nums">{c.value(cycle.days)}</span>
        {" · "}
        {c.ownerOnly}
      </p>
    );
  }

  const length = readCycleLength(text);
  const changed = length !== null && length !== cycle.days;
  const problem = length === null && text.trim() !== "" ? c.invalid(MAX_CYCLE_DAYS) : null;

  function save() {
    // Nothing to change: the length typed is the current one.
    if (asked === null || asked.to === cycle.days) return;
    const days = asked.to;
    startTransition(async () => {
      const result = await setMenuCycle(days);
      setMessage({ ok: result.ok, error: result.error });
      if (result.days !== undefined) {
        setText(String(result.days));
        // The day on screen left the cycle: show the day served today instead (the page then has the new days).
        if (day > result.days) router.replace(`/menu?day=${cycleChange(cycle.today, cycle, result.days).todayAfter}`);
      }
    });
  }

  return (
    <div className="grid gap-2 border-t border-(--adm-hairline) pt-4" data-testid="menu-cycle-length">
      <label htmlFor="menu-cycle-days" className="text-sm font-semibold text-adm-text">
        {c.label}
      </label>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input
          id="menu-cycle-days"
          type="number"
          inputMode="numeric"
          min={MIN_CYCLE_DAYS}
          max={MAX_CYCLE_DAYS}
          step={1}
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value);
            if (message.ok || message.error) setMessage({});
          }}
          disabled={pending}
          aria-invalid={problem ? true : undefined}
          aria-describedby="menu-cycle-days-hint"
          autoComplete="off"
          className="adm-input w-24 tabular-nums"
        />
        <ConfirmDialog
          trigger={
            <>
              {pending && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              {pending ? c.saving : c.change}
            </>
          }
          triggerClassName="adm-btn adm-btn-outline"
          disabled={pending || !changed}
          onOpen={() => setAsked(length === null ? null : cycleChange(cycle.today, cycle, length))}
          title={asked ? c.confirmTitle(asked.to) : c.label}
          description={
            asked && (
              // The days that leave or join, today's day, and that everything moves at once.
              <span className="grid gap-2">
                {asked.leaving && <span>{c.shorter(asked.leaving.first, asked.leaving.last)}</span>}
                {asked.joining && <span>{c.longer(asked.joining.first, asked.joining.last)}</span>}
                <span>
                  {asked.todayAfter === asked.todayBefore ? c.todayKeeps(asked.todayAfter) : c.todayRestarts(asked.todayBefore)}
                </span>
                {/* Today is not recorded until it is over (record_cost_day): its costs follow the new day 1. */}
                {asked.todayAfter !== asked.todayBefore && <span>{c.todayCosts}</span>}
                <span>{c.everywhere}</span>
              </span>
            )
          }
          confirmLabel={c.confirm}
          pendingLabel={c.saving}
          cancelLabel={c.cancel}
          pending={pending}
          onConfirm={save}
        />
        {problem && !pending ? (
          <span role="alert" className="text-[16px] font-medium text-adm-caution">
            {problem}
          </span>
        ) : (
          <FormMessage message={message} pending={pending} />
        )}
      </div>
      <p id="menu-cycle-days-hint" className="adm-caption">
        {c.hint(MAX_CYCLE_DAYS)}
      </p>
    </div>
  );
}
