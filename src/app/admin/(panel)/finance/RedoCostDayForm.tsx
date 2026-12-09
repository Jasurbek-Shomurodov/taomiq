"use client";

import { RotateCcw } from "lucide-react";
import { useActionState } from "react";
import { ConfirmDialog } from "@/app/admin/ConfirmDialog";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import type { FormState } from "@/lib/admin/actions";
import { redoCostDay } from "@/lib/admin/finance/actions";
import { FormMessage } from "./payroll/FormMessage";

/**
 * "Re-record the latest day" (docs/plans/cost-history.md, slice 3; public.redo_cost_day): asks first, naming the day,
 * its recorded food cost and that the day is costed again with the prices, tech cards and menu as they are now. The
 * form sends the day it named, so a day stored meanwhile is never re-recorded in its place. The outcome (the cost
 * before and after, or why it was refused) is shown beside the button; the page refreshes on success.
 */
export function RedoCostDayForm({
  day,
  dayText,
  costText,
  locale,
}: {
  /** "YYYY-MM-DD": the latest stored day. */
  day: string;
  /** The day as written ("вс, 29 ноября"). */
  dayText: string;
  /** Its recorded food cost as written, or the "unknown" text. */
  costText: string;
  locale: Locale;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(redoCostDay, {});
  const t = getAdminDictionary(locale);
  const r = t.finance.costRecord.redo;

  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
      <input type="hidden" name="day" value={day} />
      <FormMessage message={state} pending={pending} />
      <ConfirmDialog
        trigger={
          <>
            <RotateCcw aria-hidden="true" />
            {r.button}
          </>
        }
        triggerClassName="adm-btn adm-btn-outline adm-btn-sm"
        disabled={pending}
        title={r.confirmTitle(dayText)}
        description={r.confirmText(costText)}
        confirmLabel={r.confirm}
        pendingLabel={r.pending}
        cancelLabel={t.common.cancel}
        pending={pending}
      />
    </form>
  );
}
