# Chef's tech cards as dishes

Requested by Jasurbek on 12 December 2026: nine photos of the chef's tech cards, "add them yourself, use imagination
correctly". Data only, no code or schema change: migration `0040_chef_tech_cards.sql`.

## What was added

- **90 dishes** (the photos hold 90 cards, not 110): breakfasts 31–40, mains 1–40 (chicken, beef, turkey, fish,
  liver), salads 1–30 and the ten Uzbek-Latin salad cards. Each has a Russian, Uzbek Latin and Uzbek Cyrillic name
  (Cyrillic from `src/lib/translit.ts`), allergens from its ingredients, and a tech card with one line per ingredient.
- **7 new catalogue ingredients** the cards needed: Пита (piece 60 g), Макароны цельнозерновые, Скумбрия, Куриная
  печень, Семечки подсолнечника, Огурцы солёные, Сардины в масле (can 240 g). No price yet: fill them in on the
  price sheet.
- Every dish is on **"calculate from the tech card"**, so kcal / protein / fat / carbs follow the recipe and the
  catalogue. The chef's own numbers are kept in each card's notes.
- A dish only reaches customers when it is put on the 30-day menu (`/menu`). The dish model has no
  breakfast / lunch / salad category: the slot in the menu decides that. The chef's group and number are in the
  card notes ("Техкарта шефа (горячее № 4)…").

## Choices made

- **One card = one portion.** `batch_output_g` and `default_weight_g` are the estimated cooked portion, so a
  portion's numbers are exactly the sum of its lines. Cooked weight estimate: meat and poultry × 0.72 (beef 0.68),
  fish and liver × 0.8, vegetables cooked × 0.85, rice × 2.65, buckwheat and pearl barley × 3, bulgur × 3.5, pasta ×
  2.3, dry lentils × 2.5; salads as written; breakfasts × 0.95; soup + 250 g of water. Adjust the portion weight in
  the dish if the kitchen weighs differently: per-100 g values follow, portion totals stay.
- **Mains and breakfasts use raw weights** (as the chef's numbers confirm). **Salads use cooked weights** for meat,
  fish, grains and legumes, so those lines were converted to what is bought: chicken ÷ 0.75, beef ÷ 0.7, liver ÷
  0.85, fish ÷ 0.75, cooked buckwheat ÷ 3, bulgur ÷ 3.5, rice ÷ 2.65, lentils ÷ 2.5, chickpeas ÷ 2.2, beans ÷ 2.35.
  Beans and chickpeas in mains 18 and 39 are cooked too. Each card's notes say what was converted.
- Mapping: «Постная говядина» and «Mol goʻshti» → Говяжья вырезка; «Масло» → Масло подсолнечное (in ml, 1 g ≈
  1.09 ml); «Йогурт 2,5%» → Йогурт натуральный; «Молоко 2%» → Молоко 2,5%; «Сыр» → Сыр твёрдый; «Творог» → Творог
  5%; «Перец / Сладкий перец» → Перец болгарский; «Зелень» → Петрушка; «Лимонный сок» → Лимоны; «Кукуруза» →
  canned; «Горошек» → frozen peas; «Хлеб ц/з», «Хлеб» → Хлеб цельнозерновой (in pieces of 400 g); eggs in
  pieces of 48 g, rounded to ½; green lentils everywhere except the soup (red).
- Fixes: main 14 had «2,5% / 2%» instead of grams for yogurt and milk → 50 g each; «Вефстроганов» → Бефстроганов;
  «мястава» → мастава; «Qуриный», «Курича» → курица; main 5 got paprika 1 g (in the name, not in the list);
  breakfasts 38 and 39 and mains 24 and 35 got 5 g of oil for frying or baking (cutlets, draniki and cabbage rolls
  with no fat on the card).
- Salad names got the word «салат» where the chef's card only had the adjective («Куриный с …» → «Куриный салат с …»).

## Chef's numbers against the calculation

Average difference 4.9 %; 55 of 90 within 5 %, 81 within 10 %. Ten percent or more:

| Card | Chef kcal | Calculated | Difference |
|---|---|---|---|
| Горячее № 18 Говядина с фасолью в томатах | 570 | 493 | −13% |
| Горячее № 19 Тушёная капуста с говядиной | 499 | 382 | −23% |
| Горячее № 27 Баклажаны с курицей и булгуром | 523 | 461 | −12% |
| Горячее № 29 Говяжьи тефтели с рисом | 554 | 617 | +11% |
| Горячее № 31 Минтай с картофелем и йогуртовым соусом | 441 | 389 | −12% |
| Салат № 13 Оливье с курицей и йогуртом | 310 | 260 | −16% |
| Салат № 28 Булгур с овощами и петрушкой | 232 | 261 | +13% |
| Салат (узб.) № 1 Салат из говядины с огурцом и зеленью | 262 | 288 | +10% |
| Салат (узб.) № 2 Салат из говядины со свёклой и йогуртом | 279 | 308 | +10% |

Main 19 is the only real outlier: the chef gives 48 g of carbs, but cabbage, carrot and onion hold about 17 g, so
the chef probably counted a side (bread or potatoes) that is not on the card. Worth asking the chef.
