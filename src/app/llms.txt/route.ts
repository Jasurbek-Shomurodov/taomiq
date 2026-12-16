import { getDictionary } from "@/i18n";
import { localeNameEn, locales } from "@/i18n/config";
import { getActivePromotions, getDurations, getMenuCycle, getPrograms } from "@/lib/data/catalog";
import { lengthRulesText } from "@/lib/data/length-words";
import { localized } from "@/lib/data/localized";
import { promotionCovers, promotionPct } from "@/lib/data/promotions";
import { pricePerDay } from "@/lib/data/types";
import { site } from "@/lib/site";
import { socialLinks } from "@/lib/contacts";

/**
 * /llms.txt: a plain-text summary of the site for AI search and assistants (llmstxt.org format). Programs,
 * calorie levels and prices come from the catalogue, so the file never disagrees with the pages; every URL
 * is built from site.url. States only what the site itself shows.
 */
export async function GET() {
  const [programs, durations, promotions, cycle] = await Promise.all([
    getPrograms(),
    getDurations(),
    getActivePromotions(),
    getMenuCycle(),
  ]);
  const url = (locale: string, path = "") => `${site.url}/${locale}${path}`;
  const everyLocale = (path: string) => locales.map((l) => `${l}: ${url(l, path)}`).join(" · ");
  const sum = (n: number) => `${Math.round(n).toLocaleString("en-US").replace(/,/g, " ")} UZS`;

  const programLines = programs
    .filter((p) => p.variants.length > 0)
    .flatMap((program) => [
      `### ${program.name}`,
      "",
      ...locales.map((l) => `In ${localeNameEn[l]}: ${localized(program, "description", l)}`),
      "",
      ...program.variants.map((v) => {
        // Per-day price for each order length, as the price table on the program page shows it.
        const prices = durations.length > 0 ? durations.map((d) => pricePerDay(v.price_per_day, d.markup_pct, promotionPct(promotions, program.id, d.days))) : [v.price_per_day];
        const low = Math.min(...prices);
        const high = Math.max(...prices);
        const price =
          low === high ? `${sum(low)} per day` : `${sum(low)} to ${sum(high)} per day, depending on order length`;
        return `- ${v.kcal} kcal per day, ${v.meals_per_day} meals: ${price}`;
      }),
      "",
      `Program page: ${everyLocale(`/programs/${program.slug}`)}`,
      "",
    ]);

  const languageList = locales.map((l) => `${localeNameEn[l]} at /${l}`);
  const languages =
    languageList.length > 1 ? `${languageList.slice(0, -1).join(", ")} and ${languageList.at(-1)}` : languageList[0];

  // Any length 1..60 days with its length discounts (docs/plans/any-length-orders.md), in the English site's words.
  const trial = durations.find((d) => d.is_trial);
  const durationText = `${lengthRulesText(durations, getDictionary("en").durations, "en")}${
    trial ? ` Trial: ${trial.days} days.` : ""
  }`;
  // The promotions that apply today to a listed price (as the price pages state them): name, percent, what they cover,
  // last day.
  const listed = programs.filter((p) => p.variants.length > 0);
  const offerLines = promotions
    .filter((promo) => listed.some((p) => durations.some((d) => promotionCovers(promo, { programId: p.id, days: d.days }))))
    .map((promo) => {
      const lengths =
        promo.durations.length > 0
          ? `${[...promo.durations].sort((a, b) => a - b).join(", ")}-day orders`
          : "every order length";
      const names = listed.filter((p) => promo.programIds.includes(p.id)).map((p) => p.name);
      const scope = promo.programIds.length > 0 ? ` of ${names.join(", ")}` : "";
      const until = promo.endsOn ? `, until ${promo.endsOn} inclusive` : "";
      return `- Offer "${promo.names.en}": ${promo.percentOff}% off the price per day on ${lengths}${scope}${until}. The prices below include it.`;
    });

  const body = [
    `# ${site.name}`,
    "",
    `> ${site.name} delivers ready daily meal plans in Tashkent, Uzbekistan: a full day of food, cooked at night and delivered every morning between 08:00 and 11:00. Every dish lists its ingredients, calories, protein, fat and carbohydrates. The site is in ${languages}.`,
    "",
    `- Delivery: inside the Tashkent ring road, every morning, 7 days a week or weekdays only; delivery is included in the price.`,
    `- Order lengths: ${durationText} Prices are per day, in Uzbek sum (UZS), and the price on the site is the price paid.`,
    ...offerLines,
    `- Menu: a ${cycle.days}-day cycle without repeats, published on the site before ordering.`,
    `- Halal: no pork and no alcohol.`,
    `- Ordering: online form on the site; a manager confirms the order and payment by phone or Telegram.`,
    "",
    "## Programs",
    "",
    ...programLines,
    "## Meal plans by goal",
    "",
    `- Weight loss: ${everyLocale("/goals/weight-loss")}`,
    `- High protein: ${everyLocale("/goals/high-protein")}`,
    `- Balanced: ${everyLocale("/goals/balanced")}`,
    `- Halal (every program): ${everyLocale("/goals/halal")}`,
    "",
    "## Key pages",
    "",
    `- Home: ${everyLocale("")}`,
    `- All programs compared (calorie levels, meals per day, protein, price per day, who each is for): ${everyLocale("/programs")}`,
    `- ${cycle.days}-day menu: ${everyLocale("/menu")}`,
    `- All prices (every program, calorie level and order length): ${everyLocale("/prices")}`,
    `- Program finder (three questions: goal, activity, sex, age, height and weight; recommends a program, calorie level and price per day): ${everyLocale("/quiz")}`,
    `- Calculator (sex, age, height, weight, muscularity, activity and goal weight; figures that change with them; daily calories, protein, fat and carbs, water, BMI with its WHO class, fibre, a steady pace to the goal, the closest program level, and adult vitamin and mineral reference intakes): ${everyLocale("/calculator")}`,
    `- Delivery area and times: ${everyLocale("/delivery")}`,
    `- Frequently asked questions: ${everyLocale("/faq")}`,
    `- Order: ${everyLocale("/order")}`,
    `- Privacy policy: ${everyLocale("/privacy")}`,
    "",
    "## Contact",
    "",
    ...socialLinks.map((s) => `- ${s.label}: ${s.url}`),
    "",
  ].join("\n");

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
