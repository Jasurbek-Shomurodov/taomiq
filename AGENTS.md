<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dates: one formatter

- **Dates go through `src/lib/dates.ts`, nowhere else.** Every date a person sees (site, admin, Telegram messages, print sheets, exports' labels) is written by its functions: `formatDate` ("15 dek. 2026" / "15 дек. 2026" / "15 Dec 2026", `{ year: false }` → "15 dek."), `formatDay` (with the weekday), `formatDateTime` (Tashkent time), `formatDayRange`, `formatDayMonth`, `formatMonth`, `formatMonthShort`, `formatWeekday`. Always pass the reader's locale. Never call `toLocaleDateString`, `Intl.DateTimeFormat` for a date, or build a date from `slice()`d parts or a month-name array in a component. A form that is missing goes into `dates.ts` first. The numeric "15.12.2026" is only what the typed date field (`DateInput`, `formatDayNumeric` / `parseDayInput`) shows; the label beside a date field still uses the formatter.
