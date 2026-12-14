"use client";

import { useId, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveLevelsManagers } from "@/lib/admin/levels";
import { SwitchRow } from "../../kit/SwitchRow";
import { SaveLine, SettingRow, useSave } from "./Controls";

/**
 * The owner's switch that lets managers work on calorie levels (docs/plans/calorie-levels.md, slice 2): add a level,
 * change its calories and meals, archive, restore, delete an unused one; never prices, costs or "On the site". Saved
 * with its own Save, like the other settings.
 */
export function LevelsManagersField({ initial, locale }: { initial: boolean; locale: Locale }) {
  const l = getAdminDictionary(locale).levels;
  const id = useId();
  const [enabled, setEnabled] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const { formAction, pending, message, clear } = useSave(saveLevelsManagers, () => setSaved(enabled));

  return (
    <SettingRow label={l.settingsTitle} hint={l.managersHint}>
      <form action={formAction} className="grid gap-3">
        <SwitchRow
          label={l.managersSwitch}
          id={`${id}-on`}
          role="switch"
          name="enabled"
          value="on"
          checked={enabled}
          disabled={pending}
          onChange={(event) => {
            setEnabled(event.currentTarget.checked);
            if (message.ok || message.error) clear();
          }}
          className="-my-1.5 font-normal sm:max-w-md"
        />
        <SaveLine pending={pending} disabled={enabled === saved} message={message} problem={null} locale={locale} />
      </form>
    </SettingRow>
  );
}
