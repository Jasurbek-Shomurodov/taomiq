# Design cases

One line per defect that was real once. Re-check these on every full run.

| Case | Where | Must hold |
|---|---|---|
| COL-001 | order form, length cards | the struck regular price keeps 4.5:1; no opacity inside an opacity |
| TYPE-001 | everywhere on the site | no text under 12 px |
| TYPE-002 | price lists, order cards, phone order bar | "в день" and "460 000 за 2 дня" never split |
| TYPE-003 | privacy, 320 px | "конфиденциальности" is not broken inside |
| LAY-001 | price tables, order cards | a promotion badge that wraps starts at the left edge |
| LAY-002 | account, from 640 px | "Pause" and "Renew" have a gap between them |
| LAY-003 | footer on phones | both column headings have the same height |
| LAY-004 | footer at 768 px | the logo stays inside its column |
| LAY-005 | order form, length cards, 768 to 1279 px | "230 000 в день" and the trial badge stay inside the card |
| A11Y-001 | admin lists and empty states | `h1` is followed by `h2` |
| RULE-001 | back office in Uzbek | figures read "1 800" on the server and in Chrome alike; no hydration error |

## Run log

| Date | Scope | Result |
|---|---|---|
| 2026-12-23 | full, 5 sizes, 3 languages, light and dark | the cases above fixed. Open: menu day cells are 36 px wide at 320; two admin titles wrap at 320 |
