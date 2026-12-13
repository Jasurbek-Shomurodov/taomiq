import type { Locale } from "./config";

/**
 * Copy for the home page's ration anatomy (src/components/RationAnatomy.tsx, docs/plans/ration-anatomy.md). Kept out
 * of ru.ts / uz.ts / en.ts so it does not collide with other work in those files; uz and en are translations of ru.
 *
 * Every chapter's `spec` is the tracked data line under its rule, one item per entry. Chapter 4's `spec` is only the
 * fallback: with a complete day of the menu the section prints that day's real totals instead (never a made-up one).
 */
export type AnatomyChapter = {
  eyebrow: string;
  title: string;
  text: string;
  spec: readonly string[];
};

export type AnatomyCopy = {
  eyebrow: string;
  title: string;
  lead: string;
  /** Exactly four: the grain base, the protein, the vegetables and sauce, the lid and label. */
  chapters: readonly [AnatomyChapter, AnatomyChapter, AnatomyChapter, AnatomyChapter];
  /** Screen readers: what chapter 4's data line with the real totals is. */
  totalsNote: string;
};

const ru: AnatomyCopy = {
  eyebrow: "Анатомия рациона",
  title: "Из чего собран каждый контейнер",
  lead: "Четыре слоя, которые мы собираем каждую ночь: основа, белок, овощи и соус. Затем крышка и этикетка с составом.",
  chapters: [
    {
      eyebrow: "Основа",
      title: "Крупы, а не наполнитель",
      text: "Каждый приём пищи начинается с цельной крупы или гарнира. Порция зависит от калорийности, которую вы выбрали.",
      spec: ["Бурый рис", "булгур", "киноа"],
    },
    {
      eyebrow: "Белок",
      title: "Белок в каждом приёме пищи",
      text: "Курица, говядина или рыба — в зависимости от блюда. Граммовки выверены, белки, жиры и углеводы посчитаны.",
      spec: ["Курица", "говядина", "рыба", "взвешено до грамма"],
    },
    {
      eyebrow: "Овощи",
      title: "Цвет, клетчатка, свежесть",
      text: "Сезонные овощи и зелень — в каждом рационе, соус — в меру. Готовим ночью, к утру всё свежее.",
      spec: ["Сезонные овощи", "зелень", "готовим ночью"],
    },
    {
      eyebrow: "Упаковка",
      title: "Закрыто и подписано",
      text: "Контейнер закрывается крышкой, на этикетке — название, состав и КБЖУ. Утром рацион у вашей двери.",
      spec: ["Состав", "ккал", "БЖУ на каждой этикетке"],
    },
  ],
  totalsNote: "Пример этикетки: итог одного дня меню",
};

const uz: AnatomyCopy = {
  eyebrow: "Ratsion anatomiyasi",
  title: "Har bir idish nimadan yigʻiladi",
  lead: "Har kecha yigʻadigan toʻrt qatlam: asos, oqsil, sabzavotlar va sous. Soʻng qopqoq va tarkibi yozilgan yorliq.",
  chapters: [
    {
      eyebrow: "Asos",
      title: "Toʻldiruvchi emas — yorma",
      text: "Har bir ovqat butun yorma yoki garnirdan boshlanadi. Porsiya siz tanlagan kaloriya darajasiga bogʻliq.",
      spec: ["Qoʻngʻir guruch", "bulgʻur", "kinoa"],
    },
    {
      eyebrow: "Oqsil",
      title: "Har bir ovqatda oqsil",
      text: "Tovuq, mol goʻshti yoki baliq — taomga qarab. Grammlar aniq, oqsil, yogʻ va uglevodlar hisoblangan.",
      spec: ["Tovuq", "mol goʻshti", "baliq", "grammigacha tortilgan"],
    },
    {
      eyebrow: "Sabzavotlar",
      title: "Rang, kletchatka va tarovat",
      text: "Mavsumiy sabzavot va koʻkatlar — har bir ratsionda, sous — meʼyorida. Kechasi tayyorlaymiz, ertalabgacha hammasi yangi.",
      spec: ["Mavsumiy sabzavotlar", "koʻkatlar", "kechasi tayyorlanadi"],
    },
    {
      eyebrow: "Qadoq",
      title: "Yopilgan va yorliqlangan",
      text: "Idish qopqoq bilan yopiladi, yorliqda nomi, tarkibi va koʻrsatkichlari. Ertalab ratsion eshigingiz oldida.",
      spec: ["Tarkib", "kkal", "oqsil, yogʻ, uglevod har bir yorliqda"],
    },
  ],
  totalsNote: "Yorliq namunasi: menyuning bir kunlik jami",
};

const en: AnatomyCopy = {
  eyebrow: "Anatomy of a ration",
  title: "What goes into every container",
  lead: "Four layers we put together every night: the base, the protein, the vegetables and the sauce. Then a lid and a label with the ingredients.",
  chapters: [
    {
      eyebrow: "Base",
      title: "Grains, not filler",
      text: "Every meal starts with a whole grain or a side. The portion depends on the calorie level you chose.",
      spec: ["Brown rice", "bulgur", "quinoa"],
    },
    {
      eyebrow: "Protein",
      title: "Protein in every meal",
      text: "Chicken, beef or fish, depending on the dish. Weighed to the gram, with protein, fat and carbs counted.",
      spec: ["Chicken", "beef", "fish", "weighed to the gram"],
    },
    {
      eyebrow: "Vegetables",
      title: "Colour, fibre, freshness",
      text: "Seasonal vegetables and herbs in every ration, sauce in moderation. We cook at night, so it is all fresh by morning.",
      spec: ["Seasonal vegetables", "herbs", "cooked at night"],
    },
    {
      eyebrow: "Packing",
      title: "Sealed and labelled",
      text: "Each container is sealed with a lid; the label shows the name, ingredients and nutrition. In the morning the ration is at your door.",
      spec: ["Ingredients", "kcal", "protein, fat and carbs on every label"],
    },
  ],
  totalsNote: "Sample label: the total for one day of the menu",
};

const anatomy: Record<Locale, AnatomyCopy> = { uz, ru, en };

export function getAnatomyCopy(locale: Locale): AnatomyCopy {
  return anatomy[locale];
}
