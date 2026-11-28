import type { Locale } from "./config";

/**
 * Copy for the home page's ration anatomy (src/components/RationAnatomy.tsx, docs/plans/ration-anatomy.md). Kept out
 * of ru.ts / uz.ts / uzc.ts so it does not collide with other work in those files; uz and uzc are translations of ru.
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
  /** The hero's scroll cue under the pillars, a link to this section: the tracked word it shows, and its full name
   *  (which starts with that word, so a voice command that says what it sees still finds it). */
  cue: { label: string; name: string };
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
  cue: { label: "Листайте", name: "Листайте: анатомия рациона" },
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
  cue: { label: "Pastga", name: "Pastga: ratsion anatomiyasi" },
};

const uzc: AnatomyCopy = {
  eyebrow: "Рацион анатомияси",
  title: "Ҳар бир идиш нимадан йиғилади",
  lead: "Ҳар кеча йиғадиган тўрт қатлам: асос, оқсил, сабзавотлар ва соус. Сўнг қопқоқ ва таркиби ёзилган ёрлиқ.",
  chapters: [
    {
      eyebrow: "Асос",
      title: "Тўлдирувчи эмас — ёрма",
      text: "Ҳар бир овқат бутун ёрма ёки гарнирдан бошланади. Порция сиз танлаган калория даражасига боғлиқ.",
      spec: ["Қўнғир гуруч", "булғур", "киноа"],
    },
    {
      eyebrow: "Оқсил",
      title: "Ҳар бир овқатда оқсил",
      text: "Товуқ, мол гўшти ёки балиқ — таомга қараб. Граммлар аниқ, оқсил, ёғ ва углеводлар ҳисобланган.",
      spec: ["Товуқ", "мол гўшти", "балиқ", "граммигача тортилган"],
    },
    {
      eyebrow: "Сабзавотлар",
      title: "Ранг, клетчатка ва тароват",
      text: "Мавсумий сабзавот ва кўкатлар — ҳар бир рационда, соус — меъёрида. Кечаси тайёрлаймиз, эрталабгача ҳаммаси янги.",
      spec: ["Мавсумий сабзавотлар", "кўкатлар", "кечаси тайёрланади"],
    },
    {
      eyebrow: "Қадоқ",
      title: "Ёпилган ва ёрлиқланган",
      text: "Идиш қопқоқ билан ёпилади, ёрлиқда номи, таркиби ва кўрсаткичлари. Эрталаб рацион эшигингиз олдида.",
      spec: ["Таркиб", "ккал", "оқсил, ёғ, углевод ҳар бир ёрлиқда"],
    },
  ],
  totalsNote: "Ёрлиқ намунаси: менюнинг бир кунлик жами",
  cue: { label: "Пастга", name: "Пастга: рацион анатомияси" },
};

const anatomy: Record<Locale, AnatomyCopy> = { uz, uzc, ru };

export function getAnatomyCopy(locale: Locale): AnatomyCopy {
  return anatomy[locale];
}
