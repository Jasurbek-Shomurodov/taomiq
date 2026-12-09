/**
 * Demonstration catalogue.
 * Used by the public site while Supabase is not connected, so the design can be reviewed.
 * Dishes and numbers here are placeholders — NOT verified technological cards.
 */
import { SLOTS, type Dish, type Duration, type MenuItem, type Program } from "./types";
import type { ProgramIngredientRow } from "./program-ingredients";

export const DEMO_ANCHOR = "2026-12-01";

const program = (
  slug: string,
  name: string,
  tag_color: string,
  tagline_uz: string,
  tagline_ru: string,
  description_uz: string,
  description_ru: string,
  sort: number,
  variants: [kcal: number, meals: number, price: number][],
): Program => ({
  id: `demo-${slug}`,
  slug,
  name,
  tag_color,
  tagline_uz,
  tagline_ru,
  tagline_uzc: "", // empty: the site converts the Latin text, as for a real row nobody has edited yet
  description_uz,
  description_ru,
  description_uzc: "",
  photo_url: null, // no photo: the text-only card, as for a real row before the photo shoot
  sort,
  active: true,
  variants: variants.map(([kcal, meals_per_day, price_per_day], index) => ({
    id: `demo-${slug}-${kcal}`,
    program_id: `demo-${slug}`,
    kcal,
    meals_per_day,
    price_per_day,
    sort: index + 1,
    active: true,
  })),
});

export const demoPrograms: Program[] = [
  program(
    "light", "LIGHT", "#A8B8A3", "Kaloriya nazorati", "Контроль калорий",
    "Vaznni xotirjam va ochlik hissisiz kamaytirish uchun yengil, toʻyimli ratsion.",
    "Лёгкий и сытный рацион, чтобы снижать вес спокойно и без чувства голода.",
    1, [[1200, 4, 215000], [1500, 5, 235000]],
  ),
  program(
    "balance", "BALANCE", "#C7A86B", "Kundalik muvozanat", "Ежедневный баланс",
    "Har kungi hayot uchun muvozanatli ovqatlanish: bozor, oshxona va hisob-kitobsiz.",
    "Сбалансированное питание на каждый день — без покупок, готовки и подсчётов.",
    2, [[1800, 5, 255000], [2200, 5, 285000]],
  ),
  program(
    "protein", "PROTEIN", "#B5714F", "Yuqori oqsilli ratsion", "Высокобелковый рацион",
    "Mashgʻulot qiluvchilar uchun: har bir mahalda koʻproq oqsil, aniq koʻrsatkichlar.",
    "Для тех, кто тренируется: больше белка в каждом приёме пищи и точные цифры.",
    3, [[2000, 5, 295000], [2500, 5, 340000]],
  ),
];

export const demoDurations: Duration[] = [
  { days: 2, markup_pct: 10, is_trial: true },
  { days: 7, markup_pct: 10, is_trial: false },
  { days: 14, markup_pct: 5, is_trial: false },
  { days: 30, markup_pct: 0, is_trial: false },
];

const dish = (
  id: string,
  name_uz: string,
  name_ru: string,
  default_weight_g: number,
  [kcal_100, protein_100, fat_100, carbs_100]: [number, number, number, number],
  ingredients_uz: string,
  ingredients_ru: string,
  allergens: string[] = [],
): Dish => ({
  id,
  name_uz,
  name_ru,
  name_uzc: "", // empty: the site converts the Latin text, as for a real row nobody has edited yet
  photo_url: null,
  default_weight_g,
  kcal_100,
  protein_100,
  fat_100,
  carbs_100,
  ingredients_uz,
  ingredients_ru,
  ingredients_uzc: "",
  allergens,
  verified: false,
  active: true,
  // Placeholder numbers typed by hand: the demo has no tech cards to calculate them from (migration 0033).
  nutrition_from_card: false,
});

export const demoDishes: Dish[] = [
  dish("d-oat", "Mevali suli boʻtqasi", "Овсяная каша с ягодами", 250, [110, 4, 3, 17],
    "suli yormasi, sut, mevalar, asal", "овсяные хлопья, молоко, ягоды, мёд", ["milk", "gluten"]),
  dish("d-omelet", "Sabzavotli omlet", "Омлет с овощами", 200, [140, 10, 10, 2.5],
    "tuxum, sut, bulgʻor qalampiri, pomidor, koʻkat", "яйцо, молоко, болгарский перец, томаты, зелень", ["egg", "milk"]),
  dish("d-syrniki", "Tvorogli sirniki", "Сырники из творога", 180, [190, 14, 7, 18],
    "tvorog, tuxum, guruch uni, qatiq sousi", "творог, яйцо, рисовая мука, йогуртовый соус", ["milk", "egg"]),
  dish("d-yogurt", "Granola bilan yogurt", "Йогурт с гранолой", 180, [120, 6, 4, 15],
    "tabiiy yogurt, granola, yongʻoq", "натуральный йогурт, гранола, орехи", ["milk", "nuts", "gluten"]),
  dish("d-hummus", "Xumus va sabzavot tayoqchalari", "Хумус с овощными палочками", 150, [150, 6, 9, 11],
    "noʻxat, tahini, zaytun moyi, sabzi, bodring", "нут, тахини, оливковое масло, морковь, огурец", ["sesame"]),
  dish("d-chicken-rice", "Tovuq filesi, guruch va sabzavotlar", "Курица с рисом и овощами", 350, [148, 11, 5, 15.5],
    "tovuq filesi, guruch, brokkoli, sabzi", "куриное филе, рис, брокколи, морковь"),
  dish("d-beef-buckwheat", "Mol goʻshti va grechka", "Говядина с гречкой", 350, [155, 12, 6, 13],
    "mol goʻshti, grechka, piyoz, sabzi", "говядина, гречка, лук, морковь"),
  dish("d-turkey-bulgur", "Kurka goʻshti va bulgur", "Индейка с булгуром", 350, [145, 12, 4.5, 14],
    "kurka filesi, bulgur, qovoqcha, pomidor", "филе индейки, булгур, кабачок, томаты", ["gluten"]),
  dish("d-protein-bowl", "Tovuq va kinoa bouli", "Боул с курицей и киноа", 300, [140, 13, 5, 11],
    "tovuq filesi, kinoa, avokado, makkajoʻxori", "куриное филе, киноа, авокадо, кукуруза"),
  dish("d-cottage", "Mevali tvorog", "Творог с фруктами", 200, [105, 12, 3, 8],
    "tvorog 5%, olma, nok", "творог 5%, яблоко, груша", ["milk"]),
  dish("d-salmon", "Losos va sabzavotlar", "Лосось с овощами", 300, [150, 13, 9, 5],
    "losos, koʻk noʻxat, brokkoli, limon", "лосось, стручковая фасоль, брокколи, лимон", ["fish"]),
  dish("d-lentil-soup", "Yasmiq shoʻrva", "Чечевичный суп", 300, [70, 4.5, 2, 9],
    "qizil yasmiq, sabzi, piyoz, ziravorlar", "красная чечевица, морковь, лук, специи"),
  dish("d-chicken-salad", "Tovuqli salat", "Салат с курицей", 250, [115, 11, 6, 4],
    "tovuq filesi, salat barglari, bodring, pomidor, zaytun moyi", "куриное филе, листья салата, огурец, томаты, оливковое масло"),
  dish("d-fish-veg", "Bugʻda pishgan baliq va sabzavotlar", "Рыба на пару с овощами", 300, [105, 14, 3.5, 4.5],
    "sudak, gulkaram, sabzi", "судак, цветная капуста, морковь", ["fish"]),
];

// Three demo days. Each day: [breakfast, snack1, lunch, snack2, dinner]
const DAYS: string[][] = [
  ["d-oat", "d-yogurt", "d-chicken-rice", "d-cottage", "d-salmon"],
  ["d-omelet", "d-hummus", "d-beef-buckwheat", "d-yogurt", "d-chicken-salad"],
  ["d-syrniki", "d-cottage", "d-turkey-bulgur", "d-protein-bowl", "d-fish-veg"],
];

function buildMenu(): MenuItem[] {
  const byId = new Map(demoDishes.map((d) => [d.id, d]));
  const items: MenuItem[] = [];
  for (const p of demoPrograms) {
    for (const variant of p.variants) {
      DAYS.forEach((day, dayIndex) => {
        const slots = variant.meals_per_day >= 5 ? SLOTS : SLOTS.filter((s) => s !== "snack2");
        const dishes = slots.map((slot) => ({ slot, dish: byId.get(day[SLOTS.indexOf(slot)])! }));
        // Scale default portions so the day lands near the variant's calorie target.
        const baseKcal = dishes.reduce((sum, e) => sum + (e.dish.kcal_100 * e.dish.default_weight_g) / 100, 0);
        const scale = variant.kcal / baseKcal;
        for (const { slot, dish: d } of dishes) {
          items.push({
            id: `demo-${variant.id}-${dayIndex + 1}-${slot}`,
            variant_id: variant.id,
            cycle_day: dayIndex + 1,
            slot,
            dish_id: d.id,
            weight_g: Math.round((d.default_weight_g * scale) / 10) * 10,
          });
        }
      });
    }
  }
  return items;
}

export const demoMenu: MenuItem[] = buildMenu();

/*
 * What each demo level is cooked from (the program page's ingredient cards; docs/plans/ingredient-catalogue-program-
 * cards.md, slice 5), worked out the way public.program_ingredients() (0036) works it out: each demo dish has a
 * made-up recipe per portion, and a level's ingredients are ranked by their grams over its demo menu. Names, icons and
 * categories are those of the catalogue seeded by 0034. PROTEIN 2500 is left without a list on purpose: the state of a
 * level whose dishes have no tech cards yet (its chip is absent, e2e/program-ingredients.spec.ts).
 */
const DEMO_CATEGORIES = {
  meat: ["Мясо и птица", "Goʻsht va parranda", "Гўшт ва парранда", 10],
  fish: ["Рыба и морепродукты", "Baliq va dengiz mahsulotlari", "Балиқ ва денгиз маҳсулотлари", 20],
  dairy: ["Молочные продукты и яйца", "Sut mahsulotlari va tuxum", "Сут маҳсулотлари ва тухум", 30],
  veg: ["Овощи и зелень", "Sabzavotlar va koʻkatlar", "Сабзавотлар ва кўкатлар", 40],
  fruit: ["Фрукты и ягоды", "Mevalar va rezavorlar", "Мевалар ва резаворлар", 50],
  grain: ["Крупы, мука и бобовые", "Yorma, un va dukkaklilar", "Ёрма, ун ва дуккаклилар", 60],
  nuts: ["Орехи, семена и сухофрукты", "Yongʻoqlar, urugʻlar va quruq mevalar", "Ёнғоқлар, уруғлар ва қуруқ мевалар", 66],
  oil: ["Масла и соусы", "Yogʻlar va souslar", "Ёғлар ва соуслар", 70],
  other: ["Прочее", "Boshqa", "Бошқа", 100],
} as const;

type DemoCategory = keyof typeof DEMO_CATEGORIES;

/** key → category, names (ru, uz, uzc) and icon (the ingredient's own, else its category's). */
const DEMO_INGREDIENTS: Record<string, [DemoCategory, string, string, string, string]> = {
  chicken: ["meat", "Куриное филе", "Tovuq filesi", "Товуқ филеси", "poultry"],
  turkey: ["meat", "Филе индейки", "Kurka filesi", "Курка филеси", "poultry"],
  beef: ["meat", "Говядина (мякоть)", "Mol goʻshti (suyaksiz)", "Мол гўшти (суяксиз)", "meat"],
  salmon: ["fish", "Лосось (сёмга)", "Losos (syomga)", "Лосось (сёмга)", "fish"],
  pikeperch: ["fish", "Судак", "Sudak", "Судак", "fish"],
  egg: ["dairy", "Яйцо куриное", "Tovuq tuxumi", "Товуқ тухуми", "egg"],
  milk: ["dairy", "Молоко 2,5%", "Sut 2,5%", "Сут 2,5%", "milk"],
  yogurt: ["dairy", "Йогурт натуральный", "Tabiiy yogurt", "Табиий йогурт", "yogurt"],
  tvorog: ["dairy", "Творог 5%", "Tvorog 5%", "Творог 5%", "yogurt"],
  carrot: ["veg", "Морковь", "Sabzi", "Сабзи", "vegetable"],
  onion: ["veg", "Лук репчатый", "Piyoz", "Пиёз", "vegetable"],
  tomato: ["veg", "Помидоры", "Pomidor", "Помидор", "vegetable"],
  cucumber: ["veg", "Огурцы", "Bodring", "Бодринг", "vegetable"],
  pepper: ["veg", "Перец болгарский", "Bulgor qalampiri", "Булгор қалампири", "vegetable"],
  broccoli: ["veg", "Брокколи", "Brokkoli", "Брокколи", "greens"],
  cauliflower: ["veg", "Капуста цветная", "Gulkaram", "Гулкарам", "vegetable"],
  zucchini: ["veg", "Кабачки", "Kabachok", "Кабачок", "vegetable"],
  lettuce: ["veg", "Салат листовой", "Salat bargi", "Салат барги", "salad"],
  parsley: ["veg", "Петрушка", "Petrushka", "Петрушка", "herb"],
  corn: ["veg", "Кукуруза консервированная", "Konservalangan makkajoʻxori", "Консерваланган маккажўхори", "vegetable"],
  beans: ["veg", "Зелёный горошек (замороженный)", "Koʻk noʻxat (muzlatilgan)", "Кўк нўхат (музлатилган)", "legume"],
  apple: ["fruit", "Яблоки", "Olma", "Олма", "apple"],
  pear: ["fruit", "Груши", "Nok", "Нок", "apple"],
  blueberry: ["fruit", "Черника", "Chernika", "Черника", "berry"],
  lemon: ["fruit", "Лимоны", "Limon", "Лимон", "citrus"],
  avocado: ["fruit", "Авокадо", "Avokado", "Авокадо", "apple"],
  oats: ["grain", "Овсяные хлопья", "Suli yormasi", "Сули ёрмаси", "grain"],
  rice: ["grain", "Рис белый", "Oq guruch", "Оқ гуруч", "grain"],
  buckwheat: ["grain", "Гречка", "Grechka", "Гречка", "grain"],
  bulgur: ["grain", "Булгур", "Bulgur", "Булгур", "grain"],
  quinoa: ["grain", "Киноа", "Kinoa", "Киноа", "grain"],
  lentils: ["grain", "Чечевица красная", "Qizil yasmiq", "Қизил ясмиқ", "legume"],
  chickpeas: ["grain", "Нут", "Noʻxat", "Нўхат", "legume"],
  walnut: ["nuts", "Грецкий орех", "Yongʻoq", "Ёнғоқ", "nut"],
  olive: ["oil", "Масло оливковое", "Zaytun moyi", "Зайтун мойи", "oil"],
  tahini: ["oil", "Тахини (кунжутная паста)", "Taxini (kunjut pastasi)", "Тахини (кунжут пастаси)", "sauce"],
  honey: ["other", "Мёд", "Asal", "Асал", "sweet"],
};

/** Grams per portion of the dish's default weight, made up for the demo (not verified tech cards). */
const DEMO_RECIPES: Record<string, [ingredient: string, grams: number][]> = {
  "d-oat": [["milk", 150], ["oats", 50], ["blueberry", 40], ["honey", 10]],
  "d-omelet": [["egg", 110], ["milk", 40], ["pepper", 25], ["tomato", 20], ["parsley", 5]],
  "d-syrniki": [["tvorog", 120], ["egg", 30], ["yogurt", 30]],
  "d-yogurt": [["yogurt", 140], ["oats", 25], ["walnut", 15]],
  "d-hummus": [["chickpeas", 60], ["carrot", 40], ["cucumber", 40], ["tahini", 10], ["olive", 5]],
  "d-chicken-rice": [["chicken", 130], ["rice", 110], ["broccoli", 70], ["carrot", 40]],
  "d-beef-buckwheat": [["beef", 120], ["buckwheat", 120], ["onion", 40], ["carrot", 40]],
  "d-turkey-bulgur": [["turkey", 130], ["bulgur", 110], ["zucchini", 60], ["tomato", 50]],
  "d-protein-bowl": [["chicken", 110], ["quinoa", 90], ["avocado", 50], ["corn", 40]],
  "d-cottage": [["tvorog", 120], ["apple", 45], ["pear", 35]],
  "d-salmon": [["salmon", 130], ["beans", 80], ["broccoli", 70], ["lemon", 10]],
  "d-lentil-soup": [["lentils", 60], ["carrot", 40], ["onion", 30]],
  "d-chicken-salad": [["chicken", 100], ["lettuce", 50], ["cucumber", 45], ["tomato", 45], ["olive", 10]],
  "d-fish-veg": [["pikeperch", 150], ["cauliflower", 100], ["carrot", 50]],
};

/** Levels shown without an ingredient list (see above). */
const DEMO_LEVELS_WITHOUT_INGREDIENTS = new Set(["demo-protein-2500"]);

function buildProgramIngredients(): ProgramIngredientRow[] {
  const byId = new Map(demoDishes.map((d) => [d.id, d]));
  const rows: ProgramIngredientRow[] = [];
  for (const p of demoPrograms) {
    for (const variant of p.variants) {
      if (DEMO_LEVELS_WITHOUT_INGREDIENTS.has(variant.id)) continue;
      const grams = new Map<string, number>();
      for (const item of demoMenu.filter((m) => m.variant_id === variant.id)) {
        const d = byId.get(item.dish_id)!;
        for (const [key, perPortion] of DEMO_RECIPES[d.id] ?? []) {
          grams.set(key, (grams.get(key) ?? 0) + (perPortion * item.weight_g) / d.default_weight_g);
        }
      }
      const items: ProgramIngredientRow["items"] = [];
      [...grams]
        .sort(([a, ga], [b, gb]) => gb - ga || DEMO_INGREDIENTS[a][1].localeCompare(DEMO_INGREDIENTS[b][1], "ru"))
        .forEach(([key], index) => {
          const [category, name_ru, name_uz, name_uzc, icon] = DEMO_INGREDIENTS[key];
          const [category_name_ru, category_name_uz, category_name_uzc, category_sort] = DEMO_CATEGORIES[category];
          items.push({
            ingredient_id: `demo-ing-${key}`,
            name_ru,
            name_uz,
            name_uzc,
            icon,
            category_id: `demo-cat-${category}`,
            category_name_ru,
            category_name_uz,
            category_name_uzc,
            category_sort,
            rank: index + 1,
          });
        });
      if (items.length > 0) rows.push({ variant_id: variant.id, items });
    }
  }
  return rows;
}

export const demoProgramIngredients: ProgramIngredientRow[] = buildProgramIngredients();
