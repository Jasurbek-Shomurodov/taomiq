# 08 · Open questions and unverified facts

## A. Decisions needed from the founders

| # | Question | Proposal in the docs | Blocking? |
|---|---|---|---|
| 1 | What does "30 days, 30 different diets" mean exactly? | Interpreted as a **30-day menu without repeats** inside each program. If it means 30 distinct diet programs, the lineup and kitchen plan change completely | **Yes** |
| 2 | Launch programs | LIGHT, BALANCE, PROTEIN (brandbook recommends 3) | **Yes** |
| 3 | Calorie levels | 1200/1500 · 1800/2200 · 2000/2500 | **Yes** |
| 4 | Price level | ~215,000–340,000 UZS/day (1.4–1.6× Food Star) — must be checked against real food cost | **Yes** |
| 5 | Delivery model | Daily, morning windows, 7 days a week, own couriers | **Yes** |
| 6 | Delivery zones and cutoff time | Inside the ring road; cutoff 14:00 the day before | Before phase 2 |
| 7 | Accept cash on first delivery? | No — online payment only, to keep the flow self-service. Every competitor accepts cash, so this may cost some orders | Before phase 2 |
| 8 | Legal form | IP or OOO (self-employed status is unlikely to get payment integrations) | **Yes** (Track A) |
| 9 | Site languages | Decided 13 Dec 2026: Uzbek (Latin, default), Russian and English, on the site and in the admin; Uzbek Cyrillic (decided 23 Nov 2026) is dropped and its `/uzc/…` addresses redirect to `/uz/…` ([plan](plans/english-locale.md)) | Before phase 1 |
| 10 | Body font | Manrope or Inter — brandbook leaves it open | Before design |
| 11 | Program tag colours | Not defined in the brandbook | Before design |
| 12 | Kitchen launch date | Drives whether we soft-launch with a lead form first | Planning |
| 13 | Who answers Telegram/phone support, and during which hours? | — | Before launch |
| 14 | Refund rule for unused days (how many days to refund, any fee) | Full refund of unused days, stated period | Before legal pages |

## B. Facts to confirm with a lawyer or accountant

| Topic | What the research found | Confidence |
|---|---|---|
| Personal data stored abroad | Law ZRU-1125 (March 2026) limited mandatory localisation to biometric, genetic and telecom-subscriber data; Germany is on the adequacy list of 29 Jul 2026 | Several consistent secondary sources; the law text itself was not read |
| Fines for personal-data violations | Old 2021 figures only | Low |
| Separate bank account for e-commerce settlements | Reported requirement under Cabinet Resolution 885 | Low |
| VAT regime | 12% standard; a simplified 6% regime from June 2026 was mentioned | Low |
| Fiscal receipts | Payment provider fiscalises as commissioner; IKPU codes required per item | Medium |
| Food-delivery labelling and sanitary notification for prepared meals | No specific rule found for on-site wording | Low |
| Public offer must be in Uzbek | E-commerce law, Art. 21 | Medium (agency summary of the law) |

## C. Facts to confirm with providers

| Topic | Status |
|---|---|
| Payme commission (≈2%) and Subscribe API rights | Secondary source; confirm in contract |
| Click card-token (recurring) availability | Secondary source |
| Uzum online acquiring rates | Not published |
| Eskiz price (≈95 UZS/SMS), sender-name rules | Official page was blocked; secondary |
| Telegram Gateway price for Uzbekistan | Listed $0.01; may vary by country |
| Yandex Maps free-tier limits; licence for use inside the admin | Conflicting figures |
| `.uz` domain price at local registrars | Not published by the registry |
| Vercel/Supabase reachability on all Uzbek mobile networks | No reports of blocking; needs a real test |

## D. Research gaps

- Most Tashkent competitor prices (all except Food Star and Good Food) are from January 2025.
- Keyword search volumes were not obtained — validate in Yandex Wordstat and Google Keyword Planner.
- Instagram and Telegram handle availability for @taom_iq was not checked.
- The trademark register was not searched for "TAOMIQ".
- Competitors' actual ad spend and influencer deals are unknown.
- Level Kitchen, Performance Food, Factor and Prep Kitchen sites could not be read directly.
