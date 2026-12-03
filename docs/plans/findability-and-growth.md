# Plan · Being found (Google, Yandex, AI assistants) and the next features

Status: **draft, 24 Nov 2026.** Builds on [seo.md](seo.md), [us-eu-features.md](us-eu-features.md) and [06-seo-marketing.md](../06-seo-marketing.md); it does not repeat them. Open questions at the end decide the order.

## Goal

A person in Tashkent who asks Google, Yandex, Alice, ChatGPT or Gemini for "healthy meal delivery in Tashkent" (in Uzbek or Russian) gets TAOMIQ named, with correct prices, and lands on a page that answers the question and lets them order.

## Where we stand (checked 24 Nov 2026)

- **`taomiq.uz` still does not exist in DNS.** The `.uz` registry answers NXDOMAIN, so the delegation has not been published. No search engine or AI crawler can reach the site. Everything below is worth nothing until this is fixed.
- On-site foundation is shipped: per-page canonical and hreflang in three locales, sitemap, `llms.txt` generated from the catalogue, Organization / Product / FAQ / Breadcrumb schema, goal pages, four calculators, quiz, FAQ, prices.
- Missing: any presence outside the site (no business listings, no reviews, no third-party mentions), a content hub, dish pages, district pages, `/about` with `LocalBusiness`, Bing/IndexNow, measurement.

## What the research says about AI answers

Evidence is mostly vendor studies; treat numbers as directional.

| Surface | What it draws on | Consequence for us |
|---|---|---|
| Google AI Overviews / AI Mode, Gemini | Google's own index, **Google Business Profile** and Maps data | A complete, active Business Profile with reviews is the main lever |
| Yandex Alice AI / Neuro answers | Yandex organic results: by Jan 2026 about 90% of cited sources were in the top 10, and stable citation needs roughly the top 5 | No shortcut: rank in Yandex for the Russian queries; keep pages fresh |
| ChatGPT search | Its own index (crawler `OAI-SearchBot`), third-party search providers, directories such as Foursquare | Allow the crawler (we do), get into Bing's index, be listed in directories |
| All of them | Third-party pages: roundups, news, directories, forums | Today the answer to "доставка правильного питания Ташкент" is built from the Spot.uz and WeProject roundups and Golden Pages. TAOMIQ must be in those |

Other findings: price and cost questions trigger AI answers most often, and most businesses do not answer them on-page (we do: `/prices`). No study found shows `llms.txt` changes visibility; ours stays, but it is not a lever. A business that ranks locally is not automatically recommended by AI: off-site consistency and mentions decide.

## Slices

### 0. Go live (owner + operator) — blocks everything

1. Fix the `.uz` delegation with the registrar (nameservers published by cctld.uz); confirm apex, `www`, `admin` resolve and certificates issue.
2. Google Search Console (domain property) and Yandex Webmaster (region Tashkent): verify, submit `sitemap.xml`.
3. **Bing Webmaster Tools**: verify (can import from Search Console), submit sitemap. New item: Bing's index feeds ChatGPT search and Copilot.
4. Yandex Metrica and GA4.

### 1. Off-site presence (owner; agents prepare the texts) — the biggest lever for AI and Maps

1. Google Business Profile, Yandex Business, 2GIS: same name, address, phone, hours, service area, category, photos, link to `/order`. Listing copy in uz and ru is written by an agent; the owner creates the listings.
2. Golden Pages, Yellow Pages UZ, Foursquare / Apple Business Connect: same data.
3. Reviews from the first week: a short message with direct review links, sent by the manager after day 3 of a plan.
4. PR: ask Spot.uz and WeProject to add TAOMIQ to their ration-delivery roundups; one launch story (first Tashkent service with public prices and the menu before payment).
5. Register `@taom_iq` on Instagram and Telegram (already claimed in our schema and `llms.txt`; still unconfirmed).

### 2. Technical additions (code, small) — after slice 0

- IndexNow: key file route and a ping on deploy and when staff change programs, prices or the menu. One submission reaches both Yandex and Bing.
- Verification tags for Google, Yandex and Bing read from environment variables.
- `robots.ts`: name `OAI-SearchBot`, `GPTBot`, `PerplexityBot`, `ClaudeBot`, `YandexBot`, `Google-Extended` as allowed, so the choice is explicit.
- Sitemap `lastModified` from real `updated_at` values where they exist.
- Each key page opens with a two-sentence direct answer (what, where, price from, how to order); AI answers quote such passages.

### 3. `/about` and `LocalBusiness` (code + owner content)

Kitchen, halal statement, team, address, phone, hours, photos. `LocalBusiness` schema with `areaServed`, `openingHours`, `geo`. Needed by Maps and by every AI surface to state facts about us.

### 4. Dish pages (code + menu content)

`/[locale]/menu/[dish-slug]`: name, photo, weight, kcal and macros per portion and per 100 g, ingredients, allergens, which programs include it. Answers long-tail questions ("how many calories in …") in Uzbek, where almost nothing exists. Needs an additive `slug` column on `dishes` and a filled menu.

### 5. Content hub (code + articles)

Blog with `Article` schema and a named reviewer; the ten launch articles from 06 §4, question-style headings with the answer in the first sentence, a visible "updated" date. Includes the honest comparison of Tashkent services with a table: that page type is what AI answers cite today. Storage: MDX in the repo (proposal).

### 6. District pages (code + delivery facts)

Only for districts actually served, each with real windows and cutoff.

### 7. Features from the leaders that need no payments

Already listed and waiting on owner answers in [us-eu-features.md](us-eu-features.md): comparison table, trial with a refund promise, Telegram join and promo-code field, trust blocks, reviews block. Add:

- **Repeat last order** on the account page (one tap, pre-filled form).
- **Telegram bot notifications**: order confirmed, delivery tomorrow, plan ends in 2 days with a renew link (the renewal reminder is the cheapest retention feature the leaders have).
- **Rate today's meals** in the bot → "Top rated" badges on dish cards.
- **Pause / skip request** with a stated cutoff.
- **Courier preferences** on the order ("leave at the door, do not call").
- **Second-ration / family discount** as a field in the form.
- **Seasonal plan**: Ramadan (suhoor / iftar timing), prepared six weeks ahead.

### 8. Later, needs payments

Payme / Click checkout, self-service calendar, referral credit, Telegram Mini App.

## Measurement

Search Console, Yandex Webmaster, Bing Webmaster; Metrica and GA4 with referrers from `chatgpt.com`, `perplexity.ai`, `gemini.google.com`, `alice.yandex.ru` grouped as "AI". Once a month, ask the five assistants the ten page-map queries in uz and ru and record whether TAOMIQ is named and whether the facts are right.

## Risks and open questions

1. **Domain delegation**: what did the registrar say? Nothing else matters before this.
2. **Address, phone, hours**: is there a kitchen address that can be public? Without it there is no Business Profile, no `LocalBusiness`, weak Maps and AI presence. A service-area listing (no street address shown) is the fallback.
3. **Is the kitchen delivering yet?** Listings and review requests need a working service; roundup pitches need at least a launch date.
4. **Menu content**: dish pages and `/menu` are thin until the 30-day cycle and photos are in the admin.
5. **Who writes the articles**, and who is the named nutritionist reviewer?
6. **English locale**: AI assistants and expats ask in English; earlier decision was no English at launch. Revisit after launch.
7. All Uzbek copy still needs a native editor's pass.
