import { htmlLang, type Locale } from "@/i18n/config";

/**
 * The one place a date becomes text. Every date the back office, the Telegram cards and the date fields show goes
 * through these functions, so a day reads the same on every screen and in every language: "13.12.2026", day first,
 * with dots. Nothing is left to the browser's or the language's own numeric form ("13/12/2026" in Uzbek, "12/13/2026"
 * on an English-language computer).
 *
 * A calendar day ("YYYY-MM-DD") is printed as written; a timestamp is printed in Tashkent time. Both give the same
 * string on the server and in the browser.
 */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const TASHKENT_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tashkent",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

type Parts = { day: string; month: string; year: string; hour: string; minute: string };

/** The Tashkent wall-clock parts of a moment; null when it does not parse. */
function tashkentParts(iso: string): Parts | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts: Record<string, string> = {};
  for (const part of TASHKENT_PARTS.formatToParts(date)) parts[part.type] = part.value;
  return { day: parts.day, month: parts.month, year: parts.year, hour: parts.hour, minute: parts.minute };
}

/** "2026-12-13" → "13.12.2026". Anything else is returned as it came. */
export function formatDayNumeric(day: string): string {
  const m = ISO_DAY.exec(day);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : day;
}

/** "2026-12-13" → "13.12": a day on a chart axis. */
export function formatDayMonth(day: string): string {
  const m = ISO_DAY.exec(day);
  return m ? `${m[3]}.${m[2]}` : day;
}

/**
 * A date without the time: "13.12.2026". Takes a calendar day ("YYYY-MM-DD", printed as written) or a timestamp
 * (printed as its Tashkent day). "" when a timestamp does not parse.
 */
export function formatDate(value: string): string {
  if (ISO_DAY.test(value)) return formatDayNumeric(value);
  const parts = tashkentParts(value);
  return parts ? `${parts.day}.${parts.month}.${parts.year}` : "";
}

/** A moment in Tashkent time: "13.12.2026, 14:05". The value itself when it does not parse. */
export function formatDateTime(iso: string): string {
  const parts = tashkentParts(iso);
  return parts ? `${parts.day}.${parts.month}.${parts.year}, ${parts.hour}:${parts.minute}` : iso;
}

const weekdayFormats = new Map<Locale, Intl.DateTimeFormat>();

/** "вс", "Yak", "якш": the short weekday of a calendar day in the reader's language. "" when it is not a day. */
export function formatWeekday(day: string, locale: Locale = "ru"): string {
  return weekday(day, locale);
}

function weekday(day: string, locale: Locale): string {
  const m = ISO_DAY.exec(day);
  if (!m) return "";
  let format = weekdayFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(htmlLang[locale], { timeZone: "UTC", weekday: "short" });
    weekdayFormats.set(locale, format);
  }
  return format.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
}

/** A calendar day with its weekday: "вс, 13.12.2026" (ru), "Yak, 13.12.2026" (uz). */
export function formatDay(day: string, locale: Locale = "ru"): string {
  if (!ISO_DAY.test(day)) return day;
  return `${weekday(day, locale)}, ${formatDayNumeric(day)}`;
}

/**
 * What a person typed into a date field → "YYYY-MM-DD", or null when it is not a real date. Reads "13.12.2026",
 * "13/12/2026", "13-12-2026", "13 12 2026", "13.12.26" and "13122026", day first.
 */
export function parseDayInput(text: string): string | null {
  const trimmed = text.trim();
  const m = /^(\d{1,2})[.\/\-\s,]+(\d{1,2})[.\/\-\s,]+(\d{2}|\d{4})$/.exec(trimmed) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
