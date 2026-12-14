import { plural, type Locale } from "@/i18n/config";

/**
 * Site copy that names the menu cycle's length (settings.cycle_days, migration 0049): "{days}" becomes the number and
 * "{dayWord}" the word for it (`dayForms`: the dictionary's menu.dayForms, e.g. «на 21 день», «на 30 дней»). "{total}"
 * in the day picker's lines takes the same number. Plain module: server pages and the e2e checks use it.
 */
export function withCycleDays(text: string, days: number, dayForms: readonly string[], locale: Locale): string {
  return text
    .replaceAll("{days}", String(days))
    .replaceAll("{total}", String(days))
    .replaceAll("{dayWord}", plural(days, dayForms, locale));
}
