"use client";

import { useActionState, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import type { FormState } from "@/lib/admin/actions";
import { setPromotionActive } from "@/lib/admin/promotions";

/**
 * A promotion's on/off switch in the list: flipping it saves at once (the page then shows the new state). It shows
 * the new position while saving and goes back to the saved one if the save fails, with the reason beside it. Without
 * scripts the switch is a plain checkbox in a form with no submit button, so the list still reads correctly.
 */
export function PromotionSwitch({
  id,
  name,
  active,
  locale,
}: {
  id: string;
  name: string;
  active: boolean;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale).promotions;
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<FormState, FormData>(setPromotionActive, {});
  // The position the person chose, until the page's next render brings the saved one (`active`).
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [seen, setSeen] = useState({ active, state });
  if (seen.active !== active || seen.state !== state) {
    setSeen({ active, state });
    setChosen(null);
  }
  const checked = chosen ?? active;

  return (
    <form ref={formRef} action={action} className="flex items-center gap-2" data-promotion-switch>
      <input type="hidden" name="id" value={id} />
      {state.error && (
        <span role="alert" className="adm-caption max-w-48 text-adm-negative">
          {state.error}
        </span>
      )}
      <label className="adm-check-hit">
        <input
          type="checkbox"
          role="switch"
          name="active"
          value="on"
          checked={checked}
          disabled={pending}
          aria-label={t.switchAria(name)}
          onChange={(event) => {
            setChosen(event.currentTarget.checked);
            formRef.current?.requestSubmit();
          }}
          className="adm-switch"
        />
      </label>
    </form>
  );
}
