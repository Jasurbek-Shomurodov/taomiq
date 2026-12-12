# Dietitian menu design and price check

Requested by Jasurbek on 12–13 December 2026: design each day's meals for every ration as a dietitian would, with
exact grams, and check the prices against GF Food and other Tashkent diet deliveries. The menu described here is in
production (`menu_items`, 870 rows). The admin can change any day in the back office.

## How the menu is built

- **Kitchen cooks six dishes a day:** one breakfast, one light vegetable salad, one grain or legume salad, one meat or
  fish salad, and two mains. The programs take different dishes from that set:

  | Slot | LIGHT | BALANCE | PROTEIN |
  |---|---|---|---|
  | Breakfast | breakfast | breakfast | breakfast |
  | Snack 1 | light vegetable salad | grain / legume salad | grain / legume salad |
  | Lunch | the heavier main | same | same |
  | Snack 2 | meat or fish salad (not at 1200: 4 meals) | light vegetable salad | meat or fish salad |
  | Dinner | the lighter main | same | same |

- **Rules for choosing the dishes of a day**
  - No dish returns within 10 days, also across day 30 → day 1.
  - Lunch and dinner never use the same protein (chicken, beef, turkey, fish, liver).
  - Dinner is the fish dish when there is one, otherwise the main with fewer carbohydrates; a meatless soup is lunch.
  - Fish (main or salad) at least three times in any seven days.
  - Liver once a week at most (days 2, 11, 18, 25), never twice in a day.
  - Not two soups in one day; not three legume dishes in one day; breakfast types alternate.
- **Grams** are calculated per ration and per day, in 5 g steps, to hit the day's calories (every day is within
  2 kcal of the target) with this share of calories per meal: breakfast 25%, snack 10%, lunch 30%, snack 12%,
  dinner 23% (four meals: 27 / 13 / 35 / 25), and a protein target per program. Limits: breakfast 150–450 g,
  salads 120–450 g, mains 200–650 g.

## Result per ration (average of 30 days)

| Ration | kcal per day | Protein | Fat | Carbs | Lowest protein day |
|---|---|---|---|---|---|
| LIGHT 1200 | 1199–1201 | 89 g (30%) | 39 g (29%) | 120 g (40%) | 76 g |
| LIGHT 1500 | 1499–1501 | 117 g (31%) | 49 g (30%) | 144 g (38%) | 96 g |
| BALANCE 1800 | 1798–1800 | 125 g (28%) | 59 g (30%) | 187 g (42%) | 107 g |
| BALANCE 2200 | 2198–2200 | 154 g (28%) | 72 g (30%) | 228 g (42%) | 127 g |
| PROTEIN 2000 | 1999–2001 | 161 g (32%) | 63 g (28%) | 192 g (38%) | 130 g |
| PROTEIN 2500 | 2499–2501 | 201 g (32%) | 80 g (29%) | 239 g (38%) | 157 g |

**Limit of the current dishes.** All of the chef's dishes are lean and protein-rich, so the three programs come out
closer than a textbook split (BALANCE would be about 20–25% protein and 45–50% carbohydrates; PROTEIN 35%). To move
them further apart the catalogue needs a few new dishes, not different grams: for BALANCE two or three
carbohydrate-led snacks (fruit and curd, a grain bowl), for PROTEIN a protein snack (curd, egg or chicken based).

## The 30 days (breakfast, light salad, grain salad, meat salad, lunch, dinner)

| Day | Breakfast | Light salad | Grain / legume salad | Meat / fish salad | Lunch | Dinner |
|---|---|---|---|---|---|---|
| 1 | Ролл с творогом и зеленью | Салат из свёклы с орехом и йогуртом | Салат с нутом, огурцом и фетой | Салат из говядины с огурцом и зеленью | Пита с курицей и овощами | Индейка с булгуром и брокколи |
| 2 | Горячие тосты с яйцом и сыром | Салат из свёклы с апельсином и семечками | Салат из нута с огурцом и йогуртом | Куриный салат с сухариками и сыром | Куриная печень с гречкой и луком | Тушёная капуста с говядиной |
| 3 | Горячий ролл с курицей и сыром | Салат из капусты с огурцом и кунжутом | Салат из чечевицы со свёклой и орехом | Тёплый куриный салат с баклажаном | Гуляш из говядины с гречкой | Хек, запечённый с картофелем и кабачками |
| 4 | Ролл с яйцом и овощами | Капустный салат с морковью и яблоком | Салат из чечевицы с овощами и зеленью | Салат с минтаем, рисом и овощами | Баклажаны с курицей и булгуром | Бефстроганов с йогуртом и пюре |
| 5 | Овсяноблин с курицей и томатами | Запечённый баклажан с томатами | Булгур с овощами и петрушкой | Куриный салат с яблоком и орехом | Суп из красной чечевицы | Говядина с фасолью в томатах |
| 6 | Сырники из творога со сметаной | Картофельный салат с горчичной заправкой | Салат из нута со свёклой и сыром | Куриный салат с фасолью и томатами | Паста с курицей в томатном соусе | Минтай в томатах с рисом |
| 7 | Овсяная каша с яблоком и грецким орехом | Салат из моркови с яблоком и изюмом | Салат из гречки с яйцом и овощами | Салат с сардиной, картофелем и огурцом | Тушёная говядина с рисом | Чечевичный суп с курицей и тостом |
| 8 | Банановые овсяные панкейки | Винегрет с фасолью | Салат из нута с морковью и перцем | Куриный салат с булгуром и зеленью | Плов с говядиной | Минтай с картофелем и йогуртовым соусом |
| 9 | Морковные оладьи с творогом | Салат из огурцов и помидоров с йогуртом | Рисовый салат с фасолью и кукурузой | Куриный салат с огурцом и яйцом | Перцы с индейкой и рисом | Говядина с перловкой и грибами |
| 10 | Овсяноблин с творогом и яблоком | Салат из кабачка с морковью и чесноком | Салат из фасоли с томатами и перцем | Куриный салат с морковью и кунжутом | Куриный шашлычок с рисом и салатом | Скумбрия с картофелем и овощами |
| 11 | Чечевичные котлетки с йогуртом | Салат ачичук с зеленью | Салат с нутом, огурцом и фетой | Куриный салат с капустой и кукурузой | Куриные котлеты с овощным рисом | Печень в йогуртовом соусе с рисом |
| 12 | Запечённые драники с творожным соусом | Салат из свёклы с апельсином и семечками | Салат из нута с огурцом и йогуртом | Куриный салат со свёклой и огурцом | Говядина с овощами и рисом | Котлеты из индейки с рисом |
| 13 | Горячие тосты с яйцом и сыром | Салат из капусты с огурцом и кунжутом | Салат из чечевицы со свёклой и орехом | Оливье с курицей и йогуртом | Говяжьи тефтели с рисом | Рыбные котлеты с рисом |
| 14 | Ролл с творогом и зеленью | Капустный салат с морковью и яблоком | Салат из чечевицы с овощами и зеленью | Салат из говядины с капустой и морковью | Индейка с булгуром и брокколи | Куриный рулет с овощами и пюре |
| 15 | Горячий ролл с курицей и сыром | Запечённый баклажан с томатами | Булгур с овощами и петрушкой | Салат с тунцом, фасолью и огурцом | Пита с курицей и овощами | Говядина с чечевицей и морковью |
| 16 | Сырники из творога со сметаной | Картофельный салат с горчичной заправкой | Салат из нута со свёклой и сыром | Тёплый салат из говядины с фасолью | Куриные зразы с яйцом и гречкой | Хек, запечённый с картофелем и кабачками |
| 17 | Овсяная каша с яблоком и грецким орехом | Салат из моркови с яблоком и изюмом | Салат из гречки с яйцом и овощами | Салат со скумбрией, свёклой и картофелем | Рагу из курицы с нутом | Картофельная запеканка с говядиной |
| 18 | Банановые овсяные панкейки | Винегрет с фасолью | Салат из нута с морковью и перцем | Тёплый салат из печени со свёклой и яблоком | Ленивые голубцы с индейкой | Картофельные лодочки с курицей |
| 19 | Морковные оладьи с творогом | Салат из огурцов и помидоров с йогуртом | Рисовый салат с фасолью и кукурузой | Салат из говядины с огурцом и зеленью | Перцы с индейкой и рисом | Куриный гуляш с картофельным пюре |
| 20 | Овсяноблин с творогом и яблоком | Салат из кабачка с морковью и чесноком | Салат из фасоли с томатами и перцем | Куриный салат с морковью и кунжутом | Куриное филе на гриле с гречкой и овощами | Хек с булгуром и кабачком |
| 21 | Омлет с помидорами и зеленью | Салат из свёклы с орехом и йогуртом | Салат с нутом, огурцом и фетой | Тёплый куриный салат с баклажаном | Куриный шашлычок с рисом и салатом | Дымляма с говядиной |
| 22 | Чечевичные котлетки с йогуртом | Салат ачичук с зеленью | Салат из нута с огурцом и йогуртом | Салат с сардиной, картофелем и огурцом | Плов с курицей | Тушёная говядина с рисом |
| 23 | Ролл с яйцом и овощами | Салат из капусты с огурцом и кунжутом | Салат из чечевицы со свёклой и орехом | Салат из говядины со свёклой и йогуртом | Паста с курицей в томатном соусе | Карп с гречкой и капустным салатом |
| 24 | Запечённые драники с творожным соусом | Капустный салат с морковью и яблоком | Салат из чечевицы с овощами и зеленью | Оливье с курицей и йогуртом | Котлеты из индейки с рисом | Говядина с перловкой и грибами |
| 25 | Овсяноблин с курицей и томатами | Запечённый баклажан с томатами | Булгур с овощами и петрушкой | Салат из печени с морковью и огурцом | Машхурда | Курица с чечевицей и овощами |
| 26 | Сырники из творога со сметаной | Картофельный салат с горчичной заправкой | Салат из нута со свёклой и сыром | Куриный салат с огурцом и яйцом | Курица с паприкой и перловкой | Рыбные котлеты с рисом |
| 27 | Овсяная каша с яблоком и грецким орехом | Салат из моркови с яблоком и изюмом | Салат из гречки с яйцом и овощами | Куриный салат с капустой и кукурузой | Рагу из курицы с нутом | Говядина с чечевицей и морковью |
| 28 | Банановые овсяные панкейки | Винегрет с фасолью | Салат из нута с морковью и перцем | Куриный салат с булгуром и зеленью | Тефтели из индейки с пастой | Скумбрия с картофелем и овощами |
| 29 | Морковные оладьи с творогом | Салат из огурцов и помидоров с йогуртом | Рисовый салат с фасолью и кукурузой | Салат с тунцом, фасолью и огурцом | Густая мастава с говядиной | Курица с булгуром и ачичуком |
| 30 | Овсяноблин с творогом и яблоком | Салат из кабачка с морковью и чесноком | Салат из фасоли с томатами и перцем | Тёплый салат из говядины с фасолью | Ленивые голубцы с индейкой | Куриное бедро с гречкой и грибами |
## Price check (read live on 12 December 2026)

| Service | Calories | UZS per day | Trial |
|---|---|---|---|
| GF Food / Good Food (gfdiet.uz) | 800 · 900–1000 · 1000–1200 · 1500–1600 · sport | 95,000 · 110,000 · 140,000 · 145,000 · 145,000 | 10% off two trial days; cashback 5% from 5 days, 10% from 10 |
| Healthy Food (healthyfood.uz) | 800–1000 … 1800–2000 | 145,000 … 200,000 | 10% off the first three days; 15% off 30 days |
| Food Star (foodstar.uz) | 800 · 1000 · 1200 · 1500 · 2000 · 2500 | 129,000 · 149,000 · 155,000 · 165,000 · 188,000 · 225,000 (21+ days; 3–7 days about 15% more) | up to 3 days about 11% below the short-order price |
| **TAOMIQ** | 1200 · 1500 · 1800 · 2200 · 2000 · 2500 | 215,000 · 235,000 · 255,000 · 285,000 · 295,000 · 340,000 (30 days; 7 days and trial +10%) | same as 7 days |

- TAOMIQ is 1.4–1.6 times Food Star and 1.5–2 times GF Food at the same calories: the premium position chosen in
  `docs/03-product-strategy.md`. Protein per day is well above Food Star's (their 2000 kcal day shows 113 g; ours 161 g).
- **Food cost cannot be confirmed yet:** 33 ingredients used in the tech cards have no price in the catalogue,
  among them beef, turkey, all fish, liver, yogurt and bulgur (about a quarter of the food by weight, and the
  expensive part). The priced three quarters cost 17,000–35,000 UZS per day. Once the admin enters the missing
  prices, Finance shows the real food cost per ration; the target is at most 35–40% of the price.
- **Open decisions for the owner**
  1. PROTEIN 2000 (295,000) costs more than BALANCE 2200 (285,000) while it now gets less food and about the same
     protein. Either price PROTEIN on the calorie ladder (about 270,000 and 310,000) or keep the premium and add
     protein snacks to the program.
  2. Every competitor discounts the trial by about 10%. The trial deal setting (docs/plans/trial-deals.md) covers
     this: 10–15% matches the market.
