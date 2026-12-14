import type { Locale } from "@/i18n/config";

/**
 * The one place a date becomes text. Every date the site, the back office and the Telegram cards show goes through
 * these functions, so a day reads the same on every screen and in every language: "15 dek. 2026" (uz),
 * "15 дек. 2026" (ru), "15 Dec 2026" (en). Nothing is left to the browser's or the server's own date form, and no
 * screen builds a date out of its parts itself. Date fields show the same "15 dek. 2026" and also read a typed
 * "15.12.2026" (parseDayInput).
 *
 * A calendar day ("YYYY-MM-DD") is printed as written; a timestamp is printed in Tashkent time. The month and weekday
 * names are written out here, not taken from Intl, so the server and every browser give the same string.
 */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH = /^(\d{4})-(\d{2})/;

/** Short month names, as a date writes them: "15 dek. 2026". */
const MONTH_SHORT: Record<Locale, readonly string[]> = {
  uz: ["yan.", "fev.", "mar.", "apr.", "may", "iyun", "iyul", "avg.", "sen.", "okt.", "noy.", "dek."],
  ru: ["янв.", "фев.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сен.", "окт.", "ноя.", "дек."],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** A month on its own, as a heading or a chart axis: "Dekabr 2026", "дек.". */
const MONTH_LONG: Record<Locale, readonly string[]> = {
  uz: ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"],
  ru: ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
const MONTH_ALONE_SHORT: Record<Locale, readonly string[]> = {
  uz: MONTH_SHORT.uz,
  ru: ["янв.", "фев.", "мар.", "апр.", "май", "июн.", "июл.", "авг.", "сен.", "окт.", "ноя.", "дек."],
  en: MONTH_SHORT.en,
};

/** Short weekday names, Sunday first. */
const WEEKDAY_SHORT: Record<Locale, readonly string[]> = {
  uz: ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"],
  ru: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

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

/** A calendar day or a timestamp → its "YYYY-MM-DD" (a timestamp as its Tashkent day); null when it does not parse. */
function toDay(value: string): string | null {
  if (ISO_DAY.test(value)) return value;
  const parts = tashkentParts(value);
  return parts ? `${parts.year}-${parts.month}-${parts.day}` : null;
}

type DayOptions = {
  /** Leave the year out: "15 dek.", for a date in a list of near days or on a chart. Default: the year is shown. */
  year?: boolean;
};

/** "2026-12-15" → "15 dek. 2026" without a check: the core every other function builds on. */
function writeDay(day: string, locale: Locale, year: boolean): string {
  const [y, m, d] = day.split("-");
  const text = `${Number(d)} ${MONTH_SHORT[locale][Number(m) - 1]}`;
  return year ? `${text} ${y}` : text;
}

/**
 * A date without the time: "15 dek. 2026" (uz), "15 дек. 2026" (ru), "15 Dec 2026" (en); `{ year: false }` gives
 * "15 dek.". Takes a calendar day ("YYYY-MM-DD", printed as written) or a timestamp (printed as its Tashkent day).
 * "" when a timestamp does not parse.
 */
export function formatDate(value: string, locale: Locale, options: DayOptions = {}): string {
  const day = toDay(value);
  return day ? writeDay(day, locale, options.year ?? true) : "";
}

/** A moment in Tashkent time: "15 dek. 2026, 14:05". The value itself when it does not parse. */
export function formatDateTime(iso: string, locale: Locale): string {
  const parts = tashkentParts(iso);
  if (!parts) return iso;
  return `${writeDay(`${parts.year}-${parts.month}-${parts.day}`, locale, true)}, ${parts.hour}:${parts.minute}`;
}

/** "Yak", "вс", "Sun": the short weekday of a calendar day (or a timestamp's Tashkent day). "" when it is not one. */
export function formatWeekday(value: string, locale: Locale): string {
  const day = toDay(value);
  if (!day) return "";
  const [y, m, d] = day.split("-").map(Number);
  return WEEKDAY_SHORT[locale][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** A calendar day with its weekday: "Sesh, 15 dek. 2026" (uz), "вт, 15 дек. 2026" (ru); `{ year: false }` drops the year. */
export function formatDay(value: string, locale: Locale, options: DayOptions = {}): string {
  const day = toDay(value);
  if (!day) return value;
  return `${formatWeekday(day, locale)}, ${writeDay(day, locale, options.year ?? true)}`;
}

/** "15 dek.": a day on a chart axis or in a list of near days. */
export function formatDayMonth(value: string, locale: Locale): string {
  return formatDate(value, locale, { year: false });
}

/**
 * A run of days: "1–25 noy. 2026", "28 noy. – 3 dek. 2026", "28 dek. 2026 – 3 yan. 2027"; one day when both ends are
 * the same. `{ year: false }` leaves the year out ("1–25 noy.").
 */
export function formatDayRange(from: string, to: string, locale: Locale, options: DayOptions = {}): string {
  const a = toDay(from);
  const b = toDay(to);
  if (!a || !b) return [from, to].filter(Boolean).join(" – ");
  const year = options.year ?? true;
  if (a === b) return writeDay(a, locale, year);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8, 10))}–${writeDay(b, locale, year)}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `${writeDay(a, locale, false)} – ${writeDay(b, locale, year)}`;
  return `${writeDay(a, locale, true)} – ${writeDay(b, locale, true)}`;
}

/** "Dekabr 2026", "Декабрь 2026", "December 2026": a month as a heading. Takes "YYYY-MM" or "YYYY-MM-DD". */
export function formatMonth(month: string, locale: Locale): string {
  const m = ISO_MONTH.exec(month);
  return m ? `${MONTH_LONG[locale][Number(m[2]) - 1]} ${m[1]}` : month;
}

/** "dek.", "дек.", "Dec": a month on a chart axis or above a calendar's days. Takes "YYYY-MM", "YYYY-MM-DD" or 1–12. */
export function formatMonthShort(month: string | number, locale: Locale): string {
  const index = typeof month === "number" ? month : Number(ISO_MONTH.exec(month)?.[2] ?? NaN);
  return MONTH_ALONE_SHORT[locale][index - 1] ?? "";
}

/** "2026-12-13" → "13.12.2026": the numeric form a person may type into a date field; nothing shows it. */
export function formatDayNumeric(day: string): string {
  const m = ISO_DAY.exec(day);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : day;
}

/** A typed month word ("dek", "дек.", "December", "iyun") → 1–12; null when it names no month or more than one. */
function monthFromWord(word: string): number | null {
  const token = word.toLocaleLowerCase("ru").replace(/\.$/, "");
  if (token.length < 3) return null;
  const found = new Set<number>();
  for (const table of [MONTH_SHORT, MONTH_LONG, MONTH_ALONE_SHORT]) {
    for (const names of Object.values(table)) {
      names.forEach((name, i) => {
        const plain = name.toLocaleLowerCase("ru").replace(/\.$/, "");
        // "дек" in "декабря", "dekabr" in "dek"; or a case ending on the same stem ("декабря" for "декабрь").
        const stem = Math.min(token.length, plain.length) - 1;
        const sameStem = stem >= 4 && token.slice(0, stem) === plain.slice(0, stem);
        if (plain.startsWith(token) || token.startsWith(plain) || sameStem) found.add(i + 1);
      });
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * What a person typed into a date field → "YYYY-MM-DD", or null when it is not a real date. Reads the field's own
 * form "13 dek. 2026" (a month word in any of the three languages), and "13.12.2026", "13/12/2026", "13-12-2026",
 * "13 12 2026", "13.12.26" and "13122026", day first.
 */
export function parseDayInput(text: string): string | null {
  const trimmed = text.trim();
  const worded = /^(\d{1,2})[\s.\-]*([^\d\s.,\-]+)\.?[\s,]*(\d{2}|\d{4})$/u.exec(trimmed);
  const m = worded
    ? null
    : (/^(\d{1,2})[.\/\-\s,]+(\d{1,2})[.\/\-\s,]+(\d{2}|\d{4})$/.exec(trimmed) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed));
  if (!m && !worded) return null;
  const parts = (worded ?? m)!;
  const month = worded ? monthFromWord(worded[2]) : Number(parts[2]);
  if (month === null) return null;
  const day = Number(parts[1]);
  const year = parts[3].length === 2 ? 2000 + Number(parts[3]) : Number(parts[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
