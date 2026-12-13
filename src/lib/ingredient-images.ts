import type { IngredientIconKey } from "./ingredient-icons";

/*
 * The generic product pictures of the public ingredient cards (the program page's «Из чего готовим» and the strip on
 * /order and /menu): a tomato shows a tomato, a carrot a carrot. They are Microsoft Fluent Emoji in the "3D" style (MIT,
 * public/ingredients/LICENSE.txt), resized to 128 × 128 WebP in public/ingredients/<image>.webp. Not the kitchen's own
 * photos: a later slice may give an ingredient its own photo, which the data layer would then prefer over this
 * (src/lib/data/program-ingredients.ts sets `image`).
 *
 * Pure and server-side: the data layer picks the picture from the Russian name, else from the icon key, and sends
 * only the path to the page, so none of this ships to the browser. No picture fits → null, and the card keeps its
 * line icon (src/lib/ingredient-icons.ts). The back office keeps the line icons.
 */

/** Image key → the Fluent Emoji asset it was made from (assets/<Name>/3D/<name>_3d.png). */
export const INGREDIENT_IMAGES = {
  tomato: "Tomato",
  cucumber: "Cucumber",
  carrot: "Carrot",
  potato: "Potato",
  onion: "Onion",
  garlic: "Garlic",
  "bell-pepper": "Bell pepper",
  "hot-pepper": "Hot pepper",
  eggplant: "Eggplant",
  broccoli: "Broccoli",
  "leafy-green": "Leafy green",
  salad: "Green salad",
  herb: "Herb",
  corn: "Ear of corn",
  mushroom: "Brown mushroom",
  peas: "Pea pod",
  beans: "Beans",
  ginger: "Ginger root",
  lemon: "Lemon",
  orange: "Tangerine",
  apple: "Red apple",
  pear: "Pear",
  banana: "Banana",
  blueberries: "Blueberries",
  strawberry: "Strawberry",
  grapes: "Grapes",
  avocado: "Avocado",
  kiwi: "Kiwi fruit",
  rice: "Cooked rice",
  grain: "Sheaf of rice",
  bowl: "Bowl with spoon",
  bread: "Bread",
  flatbread: "Flatbread",
  pasta: "Spaghetti",
  cheese: "Cheese wedge",
  butter: "Butter",
  milk: "Glass of milk",
  egg: "Egg",
  poultry: "Poultry leg",
  meat: "Cut of meat",
  fish: "Fish",
  shrimp: "Shrimp",
  nuts: "Peanuts",
  honey: "Honey pot",
  olive: "Olive",
  salt: "Salt",
  candy: "Candy",
  cookie: "Cookie",
  coffee: "Hot beverage",
} as const;

export type IngredientImage = keyof typeof INGREDIENT_IMAGES;

/** The picture of an icon key when the name says nothing more specific; null: no food picture fits (packaging…). */
const KEY_DEFAULTS: Record<IngredientIconKey, IngredientImage | null> = {
  poultry: "poultry",
  meat: "meat",
  fish: "fish",
  seafood: "shrimp",
  egg: "egg",
  milk: "milk",
  yogurt: "bowl",
  vegetable: "carrot",
  greens: "leafy-green",
  salad: "salad",
  herb: "herb",
  apple: "apple",
  banana: "banana",
  berry: "strawberry",
  citrus: "orange",
  grape: "grapes",
  grain: "grain",
  legume: "beans",
  nut: "nuts",
  bread: "bread",
  oil: "olive",
  sauce: null,
  drop: null,
  water: null,
  spice: "salt",
  sweet: "candy",
  cookie: "cookie",
  coffee: "coffee",
  package: null,
  label: null,
  bag: null,
  utensils: null,
  basket: null,
};

/**
 * Name rules, first match wins. A rule matches when each of its patterns matches the start of some word of the
 * lower-cased Russian name (ё read as е). `null`: the product has no fitting picture, so it keeps its icon even when
 * its icon key has a default (tahini, mustard). Specific before general: the egg before the chicken ("Яйцо куриное"),
 * liver before poultry ("Куриная печень"), poultry before meat ("Фарш куриный"), tomato paste before pasta. A product
 * the rules do not name (zucchini, beetroot: no Fluent picture) shows its icon key's picture.
 */
const NAME_RULES: [patterns: RegExp[], image: IngredientImage | null][] = [
  // No picture fits.
  [[/^тахини/], null],
  [[/^горчиц/], null],
  // Bread and cookies first: their names often name a grain or a fruit too ("Хлеб овсяный", "Печенье яблочное").
  [[/^(пита|питы)$/], "flatbread"],
  [[/^(лаваш|лепешк|тортиль)/], "flatbread"],
  [[/^(хлеб|батон|тост|багет)/], "bread"],
  [[/^печень[еяю]/], "cookie"],
  // Vegetables.
  [[/^(помидор|томат)/], "tomato"],
  [[/^огур/], "cucumber"],
  [[/^морков/], "carrot"],
  [[/^карто[фш]/], "potato"],
  [[/^чесно[кч]/], "garlic"],
  [[/^лук$/, /^зелен/], "herb"],
  [[/^(лук|шалот|порей)/], "onion"],
  [[/^(перец|перц)/, /^(болгар|сладк)/], "bell-pepper"],
  [[/^(перец|перц)/, /^(чили|остр|халапен)/], "hot-pepper"],
  [[/^баклажан/], "eggplant"],
  [[/^брокколи/], "broccoli"],
  [[/^капуст/, /^цветн/], "broccoli"],
  [[/^капуст/], "leafy-green"],
  [[/^(шпинат|щавел|руккол|салат|айсберг|ромэн|романо)/], "leafy-green"],
  [[/^(петрушк|укроп|кинз|базилик|мят|кориандр|розмарин|тимьян|орегано|райхон|рейхан)/], "herb"],
  [[/^зелень$/], "herb"],
  [[/^кукуруз/], "corn"],
  [[/^(шампиньон|гриб|вешенк)/], "mushroom"],
  [[/^горо[шх]/], "peas"],
  [[/^(фасол|чечевиц|боб)/], "beans"],
  [[/^(нут|нута|маш|соя)$/], "beans"],
  [[/^имбир/], "ginger"],
  // Fruit.
  [[/^(лимон|лайм)/], "lemon"],
  [[/^(апельсин|мандарин)/], "orange"],
  [[/^ябло[кч]/], "apple"],
  [[/^груш/], "pear"],
  [[/^банан/], "banana"],
  [[/^(черник|голубик)/], "blueberries"],
  [[/^(клубник|земляник)/], "strawberry"],
  [[/^(виноград|изюм)/], "grapes"],
  [[/^авокадо/], "avocado"],
  [[/^киви$/], "kiwi"],
  // Eggs and dairy.
  [[/^(яйц|яиц|яичн)/], "egg"],
  [[/^масл/, /^сливочн/], "butter"],
  [[/^(оливк|маслин)/], "olive"],
  [[/^(сыр|сыра|сыры)$/], "cheese"],
  [[/^(сырок|фета|феты|моцарелл|пармезан|брынз|сулугун)/], "cheese"],
  [[/^(йогурт|творог|творож|сметан|сузьм|сузма|катык)/], "bowl"],
  [[/^(кефир|ряженк|молок|молоч|сливк)/], "milk"],
  // Grains. Flour before the cereals ("Мука пшеничная" is flour, not millet).
  [[/^(мука|муки)$/], "grain"],
  [[/^отруб/], "grain"],
  [[/^(овсян|овес|гранол|мюсли|каш)/], "bowl"],
  [[/^(рис|риса)$/], "rice"],
  [[/^рисов/], "rice"],
  [[/^(гречк|гречнев|булгур|перлов|киноа|пшен|кускус|ячнев)/], "rice"],
  // Meat and fish.
  [[/^(печень|печени)$/], "meat"],
  [[/^(курин|куриц|цыпл|индейк|индюш|утк|утин)/], "poultry"],
  [[/^(говя|телят|баран|ягнят|мяс|фарш|вырезк|конин)/], "meat"],
  [[/^(рыб|лосос|семг|форел|судак|минта|скумбри|сардин|треск|горбуш|сельд|дорад|сибас|тилапи|пангасиус)/], "fish"],
  [[/^(карп|карпа|хек|хека|тунец|тунца|кета|кеты)$/], "fish"],
  [[/^(кревет|кальмар|мидии|мидий|морепродукт)/], "shrimp"],
  // Nuts and seeds (before pasta: "арахисовая паста").
  [[/^(орех|арахис|миндал|кешью|фундук|фисташ|семечк|семен|семя|кунжут|льнян)/], "nuts"],
  [[/^(лен|чиа)$/], "nuts"],
  [[/^(макарон|спагетти|лапш|паста)/], "pasta"],
  // The rest.
  [[/^(мед|меда)$/], "honey"],
  [[/^медов/], "honey"],
  [[/^(соль|соли)$/], "salt"],
  [[/^(кофе|какао)/], "coffee"],
];

function words(nameRu: string): string[] {
  return nameRu
    .toLowerCase()
    .replace(/ё/g, "е")
    .split(/[^a-zа-я]+/)
    .filter(Boolean);
}

/** Which picture a product gets: by its Russian name, else by its icon key; null when none fits. */
export function ingredientImageKey(nameRu: string, icon: IngredientIconKey): IngredientImage | null {
  const list = words(nameRu);
  for (const [patterns, image] of NAME_RULES) {
    if (patterns.every((pattern) => list.some((word) => pattern.test(word)))) return image;
  }
  return KEY_DEFAULTS[icon];
}

export function ingredientImagePath(image: IngredientImage): string {
  return `/ingredients/${image}.webp`;
}

/** The public path of a product's picture (/ingredients/tomato.webp), or null to keep its line icon. */
export function ingredientImage(nameRu: string, icon: IngredientIconKey): string | null {
  const image = ingredientImageKey(nameRu, icon);
  return image ? ingredientImagePath(image) : null;
}
