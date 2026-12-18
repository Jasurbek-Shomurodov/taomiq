const ru = {
  meta: {
    title: "Доставка правильного питания в Ташкенте — TAOMIQ",
    description:
      "Доставка здорового питания в Ташкенте: рационы на день с подсчитанными калориями и БЖУ каждое утро у вашей двери. Программы LIGHT, BALANCE и PROTEIN.",
  },
  nav: {
    programs: "Программы",
    menu: "Меню",
    how: "Как это работает",
    faq: "Вопросы",
    calculator: "Калькулятор",
    delivery: "Доставка",
    prices: "Цены",
    cta: "Выбрать рацион",
    sections: "Разделы",
    close: "Закрыть",
    /** Breadcrumbs: the first crumb, and the name of the breadcrumb navigation for screen readers. */
    home: "Главная",
    breadcrumbs: "Навигационная цепочка",
  },
  /** The light/dark switch (components/ThemeToggle.tsx): its name, and the tooltip saying what a press does. */
  theme: {
    dark: "Тёмная тема",
    toDark: "Включить тёмную тему",
    toLight: "Включить светлую тему",
  },
  hero: {
    /** The brand tagline sits above the h1; the h1 says what the visitor gets (docs/plans/landing-conversion.md). */
    eyebrow: "TAOMIQ · Умное питание. Каждый день.",
    title: "Готовая еда на весь день.",
    titleAccent: "Каждое утро у вашей двери.",
    subtitle: "Доставка правильного питания по Ташкенту: калории и БЖУ посчитаны, готовим ночью, привозим к утру.",
    /** Only facts the site states elsewhere: halal (FAQ), delivery in the price (Included, prices), the open menu. */
    chips: ["Халяль", "Доставка включена", "Меню на {days} {dayWord} открыто"],
    /** {days}: the trial length with its word ("2 дня"); {price}: the lowest trial price per day. */
    trialOffer: "Попробуйте {days} — от {price} сум в день",
    /** After trialOffer while a promotion covers the trial (docs/plans/promotions.md); {pct}: the percent off. */
    trialDeal: "Пробные дни сейчас на {pct}% дешевле",
    /** The final call to action's button when a trial exists; opens the order form on the trial. */
    trialCta: "Попробовать {days}",
    cta: "Выбрать рацион",
    secondary: "Посмотреть меню",
    from: "от",
    perDay: "сум в день",
  },
  pillars: [
    { title: "Вкус", text: "Ресторанное качество и меню на {days} {dayWord} без повторов." },
    { title: "Баланс", text: "Калории, белки, жиры и углеводы посчитаны в каждом блюде." },
    { title: "Забота", text: "Доставка каждое утро в удобное для вас окно." },
    { title: "Доверие", text: "Прозрачный состав и одна честная цена без доплат." },
  ],
  how: {
    title: "Как это работает",
    steps: [
      { title: "Выберите программу", text: "Под вашу цель и калорийность. Не уверены — поможем подобрать." },
      { title: "Мы готовим ночью", text: "Свежие продукты и проверенные КБЖУ." },
      { title: "Утром рацион у двери", text: "Набор на весь день в фирменном пакете. Разогрейте и ешьте." },
    ],
  },
  programs: {
    title: "Программы питания",
    lead: "Одна система, три программы. Калорийность выбирается внутри каждой.",
    levels: "Калорийность",
    /** plural(): 1 приём пищи, 4 приёма пищи, 5 приёмов пищи. */
    mealForms: ["приём пищи", "приёма пищи", "приёмов пищи"],
    viewMenu: "Меню программы",
    details: "Подробнее",
    priceNote: "Цена за один день. Чем дольше заказ, тем ниже цена дня.",
    kcal: "ккал",
    /** Name of the ration label figure in the hero (RationLabel), for screen readers. */
    rationLabel: "Этикетка рациона",
    /** /programs: the overview page with every program and a comparison. Its h1 is `title`; its lead is answer.programs. */
    metaTitle: "Программы питания LIGHT, BALANCE, PROTEIN в Ташкенте",
    metaDescription:
      "Сравните программы TAOMIQ: калорийность, приёмы пищи, белок и цена в день. Рационы для похудения, баланса и тренировок с доставкой по Ташкенту.",
    compareTitle: "Сравните программы",
    compare: {
      meals: "Приёмов пищи в день",
      protein: "Белок",
      price: "Цена",
      audience: "Для кого",
    },
    choose: "Выбрать",
    /** Program page: the sibling programs. */
    others: "Другие программы",
    /** Per program slug, for the comparison; a program added later in admin shows its tagline instead. */
    profile: {
      light: { protein: "Умеренный", audience: "Тем, кто снижает вес без чувства голода" },
      balance: { protein: "Сбалансированный", audience: "Тем, кто хочет питаться правильно каждый день без готовки" },
      protein: { protein: "Высокий, в каждом приёме пищи", audience: "Тем, кто тренируется и набирает или сохраняет мышцы" },
    } as Record<string, { protein: string; audience: string } | undefined>,
    /** Per program slug: title after the program name, meta description. */
    seo: {
      light: {
        title: "питание для похудения с доставкой",
        description:
          "Питание для похудения без чувства голода: лёгкие и сытные блюда с подсчитанными калориями и БЖУ в каждом. Привозим рацион на день каждое утро по Ташкенту.",
      },
      balance: {
        title: "сбалансированный рацион питания на день",
        description:
          "Сбалансированное питание с доставкой: рацион на день и на неделю с подсчитанными калориями и БЖУ в каждом блюде. Привозим каждое утро по Ташкенту.",
      },
      protein: {
        title: "высокобелковое питание с доставкой",
        description:
          "Высокобелковое питание для тех, кто тренируется: рацион на день с подсчитанными калориями и БЖУ в каждом блюде. Привозим каждое утро по Ташкенту.",
      },
    } as Record<string, { title: string; description: string } | undefined>,
  },
  /**
   * Program page: «Из чего готовим», the ingredient cards of each calorie level (components/ProgramIngredients.tsx). The
   * list comes from the dishes' tech cards on the days of the level's menu cycle, so the copy claims nothing more than that.
   */
  ingredients: {
    title: "Из чего готовим",
    lead: "Продукты, из которых кухня готовит блюда этой калорийности. В каждой группе первым идёт то, чего в меню больше.",
    /** {n}: the number of cards shown; {products}: plural(n, productForms); {days} {dayWord}: the menu cycle (withCycleDays). */
    count: "{n} {products} в меню на {days} {dayWord}",
    productForms: ["продукт", "продукта", "продуктов"],
    /** The strip on /order and /menu (components/IngredientStrip.tsx): the level's most used products. */
    stripAll: "Все продукты",
    /** The strip's row, for screen readers. {level}: "LIGHT 1500 ккал". */
    stripRegion: "{level}: продукты, которых в меню больше всего",
    demoNote: "Это демонстрационный список. Настоящий появится вместе с технологическими картами блюд.",
  },
  menu: {
    metaTitle: "Меню правильного питания на неделю и месяц",
    metaDescription:
      "Меню правильного питания на каждый день: блюда, калории и БЖУ. Посмотрите меню программ LIGHT, BALANCE и PROTEIN на каждый день до заказа.",
    title: "Меню",
    today: "Сегодня в меню",
    day: "День",
    /** The day picker's label: the menu is a cycle of days (settings.cycle_days), not the calendar. */
    cycleDay: "День меню",
    /** {n}: the menu day, {total}: the days in the cycle; {dayWord}: plural(total, dayForms) (withCycleDays). */
    dayOf: "День меню {n} из {total}",
    cycleHint: "Меню повторяется каждые {total} {dayWord}: это номер дня меню, а не число месяца.",
    dayForms: ["день", "дня", "дней"],
    /** After dayOf, when the shown day is the one the kitchen cooks today. */
    todayMark: "готовим сегодня",
    program: "Программа",
    level: "Калорийность",
    total: "Итого за день",
    target: "цель",
    /** After the day total's target: the drinks counted in it. {kcal}: their calories. */
    drinksIncluded: "вкл. напитки 2×250 мл · {kcal} ккал",
    empty: "Меню на этот день готовится. Скоро оно появится здесь.",
    weight: "г",
    protein: "Б",
    fat: "Ж",
    carbs: "У",
    proteinFull: "Белки",
    fatFull: "Жиры",
    carbsFull: "Углеводы",
    ingredients: "Состав",
    allergens: "Аллергены",
    demoNote: "Показано демонстрационное меню. Финальные блюда и значения появятся после проверки технологических карт.",
    full: "Всё меню на {days} {dayWord}",
    /** The home page's week on a curve (components/WeekCarousel.tsx). */
    week: {
      title: "Что вы будете есть на неделе",
      lead: "Каждый день новое меню. Здесь блюда ближайших дней: нажмите на карточку, чтобы открыть день целиком.",
      region: "Меню ближайших дней",
      pause: "Пауза",
      play: "Продолжить",
    },
    prevDay: "Предыдущий день",
    nextDay: "Следующий день",
    /** /menu, when the chosen calorie level has no dishes on any day yet. */
    unpublished: "Меню публикуется перед запуском",
    unpublishedText: "Рацион можно выбрать уже сейчас. О блюдах и составе расскажем в Telegram.",
    /** Dish badges, from the portion's own numbers (src/lib/data/badges.ts). {kcal}: the threshold. */
    badges: { highProtein: "Много белка", light: "До {kcal} ккал" },
  },
  /** Allergen chips at order and the menu's allergen filter (docs/plans/allergen-exclusions.md). Names: src/lib/allergens.ts. */
  allergens: {
    /** Order form, above the chips. */
    title: "Что исключить из рациона?",
    /**
     * The swap rule (the plan's Decision, 27 Nov 2026): under the order chips and under a filtered menu day. One sentence,
     * so it is easy to change if the kitchen works differently.
     */
    swapNote: "Блюдо с исключённым продуктом мы заменим другим, без него.",
    traces: "На кухне мы работаем со всеми этими продуктами, поэтому не можем гарантировать, что их следов нет совсем.",
    /** The menu's chip row. */
    filter: "Аллергены",
    filterHint: "Отметьте, что вам нельзя: блюда с этими продуктами выделим.",
    /** Phones: the menu's allergen chips sit in a closed row with this title; {n}: how many are chosen. */
    toggle: "Есть аллергия?",
    chosen: "Выбрано: {n}",
    clear: "Сбросить",
    /** Under a filtered day. {names}: "молоко, орехи"; {n} {dishes}: "2 блюдах". */
    dayCount: "{names} — в {n} {dishes} этого дня.",
    dishForms: ["блюде", "блюдах", "блюдах"],
    dayNone: "В блюдах этого дня нет: {names}.",
    /** On an outlined dish card. */
    contains: "Содержит: {names}",
  },
  slots: {
    breakfast: "Завтрак",
    breakfast2: "Второй завтрак",
    snack1: "Перекус",
    lunch: "Обед",
    snack2: "Полдник",
    lunch2: "Второй обед",
    dinner: "Ужин",
    snack3: "Вечерний перекус",
  },
  included: {
    title: "Уже включено в цену",
    /** {hour}: the order cutoff hour from the settings (ServiceSections.tsx → Included). */
    items: [
      "Доставка каждое утро, 7 дней в неделю",
      "До трёх исключений — отмечаем в заказе",
      "Блюдо с исключённым ингредиентом заменяем другим",
      "Цена на сайте равна цене при оплате",
    ],
    /** The pause line, shown fourth: in the account when customer sign-in is on, else by message (ServiceSections.tsx). */
    pause: "Пауза или перенос дней в личном кабинете до {hour}:00 накануне — оплаченные дни сохраняются",
    pauseByMessage: "Пауза или перенос дней по сообщению до {hour}:00 накануне — оплаченные дни сохраняются",
  },
  durations: {
    title: "Стоимость",
    /** plural(): 1 день, 2 дня, 5 дней. */
    dayForms: ["день", "дня", "дней"],
    trial: "Пробные",
    /** Shown where a trial is offered at the same price per day as a week (trialAtWeekPrice). */
    trialSamePrice: "Пробные дни стоят столько же в день, сколько при заказе на неделю.",
    /**
     * A promotion (docs/plans/promotions.md): the order summary's line, and the rule shown with the price rules (where
     * trialSamePrice would be when it covers the trial). {name}: the promotion's name; {pct}: the percent off;
     * promoRuleUntil adds {until}, the last day ("31 дек").
     */
    promoLine: "{name} −{pct}%",
    promoRule: "Акция «{name}»: −{pct}% к цене за день.",
    promoRuleUntil: "Акция «{name}»: −{pct}% к цене за день — до {until} включительно.",
    /** Read before a struck-through price by screen readers. */
    regularPrice: "Обычная цена",
    /**
     * Orders of any length with length discounts (docs/plans/any-length-orders.md): the rule where prices are stated
     * (anyLength, then lengthRules with one lengthRule per discount, lowest first), and the order summary's line (its
     * percent is shown beside it).
     * {min}, {max}: the shortest and longest length; {pct}: the percent off; {range}: the lengths it covers, built from
     * the ranges the owner set with dayForms ("7–13 дней", "14+ дней"; lib/data/length-words.ts rangeWords).
     */
    anyLength: "Любой срок — от {min} до {max} дней.",
    lengthRules: "Скидка за срок: {list}.",
    lengthRule: "−{pct}% за {range}",
    lengthLine: "Скидка за срок {range}",
    /** The order summary: the level's price per day before any discount. */
    basePrice: "Базовая цена в день",
    perDay: "в день",
    total: "всего",
    /** The price tables: a range's total, for the range's first length. {sum}: "1 197 000"; {days}: "7 дней". */
    totalFor: "{sum} за {days}",
  },
  /** /prices: every program, calorie level and order length. */
  prices: {
    metaTitle: "Цены на рационы питания в Ташкенте",
    metaDescription:
      "Цены на рационы питания TAOMIQ в Ташкенте: LIGHT, BALANCE и PROTEIN по калорийности и срокам — цена за день и сумма за весь срок. Доставка включена.",
    title: "Цены на рационы питания",
    /** Shown with order.daysNote and delivery.priceText: the price rules the site states elsewhere. */
    perDayRule: "Цена указана за один день рациона, рядом — сумма за весь срок.",
    samePrice: "Цена на сайте равна цене при оплате.",
  },
  faq: {
    title: "Частые вопросы",
    metaTitle: "Частые вопросы о доставке рационов и оплате",
    metaDescription:
      "Когда привозят рацион, можно ли поставить питание на паузу, халяль ли еда, как выбрать калорийность и как оплатить — ответы на частые вопросы о TAOMIQ.",
    lead: "Коротко о доставке, паузе, еде и оплате.",
    /** Link from the home FAQ section to /faq. */
    all: "Все вопросы",
    more: "Не нашли ответа на свой вопрос?",
    /** Headings on /faq, in this order; each item names its topic. */
    topics: { delivery: "Доставка и пауза", food: "Еда и калорийность", order: "Заказ и оплата" },
    items: [
      { id: "when", topic: "delivery", q: "Когда привозят рацион?", a: "Каждое утро с 08:00 до 11:00. Вечером накануне мы напомним о доставке." },
      { id: "pause", topic: "delivery", q: "Можно ли поставить питание на паузу?", a: "Да. Напишите нам до 14:00 накануне — поставим паузу или перенесём дни на удобные даты. Оплаченные дни сохраняются." },
      { id: "halal", topic: "food", q: "Еда халяль?", a: "Да. Мы не используем свинину и алкоголь, продукты закупаем у проверенных поставщиков." },
      { id: "kcal", topic: "food", q: "Как выбрать калорийность?", a: "Воспользуйтесь калькулятором на сайте: он оценит дневную норму по полу, возрасту, росту, весу, активности и цели и подскажет подходящий рацион. Сомневаетесь — напишите нам, поможем подобрать." },
      { id: "pay", topic: "order", q: "Как оплатить?", a: "Оформите заказ на сайте — менеджер свяжется с вами, подтвердит заказ и подскажет, как оплатить. Онлайн-оплата через Payme и Click подключается." },
    ] as { id: string; topic: "delivery" | "food" | "order"; q: string; a: string }[],
  },
  cta: {
    title: "Больше времени для важного",
    text: "Питание под ваш ритм жизни. Начните с двух пробных дней.",
    button: "Выбрать рацион",
    telegram: "Написать в Telegram",
  },
  footer: {
    tagline: "Премиальные ежедневные рационы",
    /** The name of the footer's link column for menu, prices, the tools, delivery and FAQ (screen readers). */
    nav: "О сервисе",
    rights: "Все права защищены.",
    privacy: "Политика конфиденциальности",
    legal: "Публичная оферта публикуется перед запуском.",
  },
  order: {
    title: "Оформление заказа",
    lead: "Соберите рацион, укажите адрес и телефон. Мы свяжемся с вами, чтобы подтвердить заказ и оплату.",
    empty: "Программы скоро появятся. А пока напишите нам в Telegram — подберём рацион и оформим заказ.",
    sections: { plan: "Рацион", delivery: "Доставка", contact: "Контакты" },
    program: "Программа",
    level: "Калорийность",
    kcal: "ккал",
    meals: "приёмов пищи",
    duration: "Срок",
    trial: "Пробный",
    dayForms: ["день", "дня", "дней"],
    perDay: "в день",
    schedule: "Дни доставки",
    everyDay: "Каждый день",
    everyDayHint: "7 дней в неделю",
    weekdays: "Только будни",
    weekdaysHint: "Пн–Пт, без выходных",
    daysNote: "Срок — это количество дней с доставкой.",
    /** The length chips' last choice: any number of days, typed in a field (docs/plans/any-length-orders.md). */
    otherDays: "Другой",
    otherDaysHint: "любое число дней",
    daysInput: "Количество дней",
    daysLess: "На день меньше",
    daysMore: "На день больше",
    start: "Первая доставка",
    startHint: "Заказ до {hour}:00 — доставка уже со следующего утра.",
    weekdayNames: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
    address: "Адрес доставки",
    addressHint: "Улица, дом, подъезд, этаж, квартира и ориентир.",
    /**
     * "Share my location" (docs/plans/customer-site-improvements.md, round 1, item 7): optional, beside the address.
     * {m}: the fix's accuracy in metres.
     */
    location: {
      share: "Поделиться местоположением",
      hint: "Необязательно: так курьеру проще вас найти. Адрес всё равно нужен.",
      locating: "Определяем местоположение…",
      added: "Местоположение добавлено ✓ (±{m} м)",
      remove: "Убрать",
      removeLabel: "Убрать местоположение",
      denied: "Нет доступа к местоположению. Его можно разрешить в настройках браузера, но достаточно и адреса с ориентиром.",
      unavailable: "Не удалось определить местоположение. Укажите адрес и ориентир — этого достаточно.",
      outside: "Похоже, вы сейчас не в Ташкенте, поэтому местоположение не добавлено. Укажите адрес доставки текстом.",
      rough: "Местоположение определилось слишком неточно (±{m} м), поэтому мы его не добавили. Укажите адрес и ориентир.",
    },
    window: "Время доставки",
    comment: "Комментарий для курьера",
    commentPlaceholder: "Например: не звонить, оставить у двери",
    /** Saved delivery details and repeat (docs/plans/saved-address-repeat-order.md). {n}: order number. */
    saveDelivery: "Сохранить для следующих заказов",
    saveDeliveryHint: "Адрес, время и комментарий для курьера сохранятся в личном кабинете. Удалить их можно там же.",
    clearDelivery: "Очистить",
    clearDeliveryLabel: "Очистить адрес, время и комментарий",
    /** Resume an unfinished order: the plan choices saved on this device (src/lib/order/draft.ts), never personal details. */
    resume: {
      title: "Продолжить заказ?",
      continue: "Продолжить",
      startOver: "Начать заново",
    },
    repeatFrom: "Заполнили по заказу №{n}. Проверьте данные: первая доставка стоит на ближайший день.",
    repeatLevel: "Калорийности {from} ккал больше нет — выбрали ближайшую, {to} ккал.",
    repeatProgram: "Этой программы больше нет — выберите другую.",
    repeatFailed: "Не получилось загрузить заказ №{n}. Заполните форму, пожалуйста.",
    /** On a repeat, the saved address and courier note are used; said when the order had another address. */
    repeatSavedAddress: "Подставили ваш сохранённый адрес — в заказе был другой.",
    optional: "необязательно",
    name: "Имя",
    phone: "Телефон",
    phoneHint: "Позвоним или напишем в Telegram, чтобы подтвердить заказ.",
    /** Under the phone when its first two digits are not a known mobile operator code: a hint, never an error. */
    phoneCodeHint: "Проверьте код — это мобильный номер?",
    exclusions: "Что-то ещё (до трёх продуктов)",
    exclusionsPlaceholder: "Например: лук, болгарский перец",
    consentBefore: "Я согласен(на) на обработку моих данных в соответствии с ",
    consentLink: "политикой конфиденциальности",
    consentAfter: ".",
    summary: "Ваш заказ",
    weekdaysShort: "только будни",
    total: "Итого",
    payNote: "Оплата — после подтверждения заказа менеджером. Онлайн-оплата через Payme и Click скоро появится.",
    submit: "Оформить заказ",
    pending: "Отправляем…",
    /** Under the order button after 8 s without an answer. */
    stillSending: "Всё ещё отправляем… Не закрывайте страницу.",
    /** Next to the order button: three short true lines (Telegram is the help line). Online payment is not live: never say it is. */
    reassure: {
      pay: "Оплата — после подтверждения менеджером",
      pauseAccount: "Пауза и перенос дней — в личном кабинете",
      pauseMessage: "Пауза и перенос дней — по сообщению менеджеру",
    },
    next: "Продолжить",
    back: "Назад",
    step: "Шаг {n} из {total}",
    currency: "сум",
    errors: {
      plan: "Выберите программу и калорийность.",
      duration: "Выберите срок от 1 до 60 дней.",
      start: "Выберите дату из списка.",
      startMoved: "Пока страница была открыта, ближайшая дата доставки сдвинулась. Первая доставка теперь — {date}. Проверьте и отправьте заказ ещё раз.",
      address: "Укажите адрес: улицу, дом и квартиру.",
      window: "Выберите время доставки.",
      name: "Укажите имя.",
      phone: "Введите 9 цифр номера после +998.",
      consent: "Нужно согласие на обработку данных.",
      tooLong: "Слишком длинный текст. Сократите, пожалуйста.",
    },
    general: {
      failed: "Не получилось отправить заказ. Попробуйте ещё раз или напишите нам в Telegram — оформим вручную.",
      rate_limited: "С этого номера уже есть несколько новых заказов. Мы скоро свяжемся с вами; если нужно что-то изменить, напишите в Telegram.",
      demo: "Онлайн-оформление откроется совсем скоро. А пока напишите нам в Telegram — оформим заказ вручную.",
      captcha: "Не удалось проверить, что вы не робот. Проверьте интернет, подождите пару секунд и нажмите кнопку ещё раз; если появится проверка, отметьте её. Не получается — напишите нам в Telegram.",
      /** Sent nothing, or got no answer: no connection. The same request id is sent again on the next tap. */
      offline: "Нет соединения. Ваши ответы сохранены — нажмите кнопку ещё раз, когда интернет вернётся.",
    },
    /** Under each step heading (phones) and under the summary (desktop). */
    help: "Есть вопросы?",
    helpLink: "Спросите в Telegram",
    telegram: "Написать в Telegram",
    success: {
      title: "Заказ принят",
      number: "Номер заказа",
      text: "Мы свяжемся с вами в рабочее время, чтобы подтвердить заказ, время доставки и оплату.",
      telegram: "Написать в Telegram",
      home: "На главную",
      /** Next steps after the order number: `text`, then the menu (when it has dishes), then Telegram. */
      nextTitle: "Что дальше",
      menu: "А пока посмотрите меню",
      join: "Присоединяйтесь к нам в Telegram",
    },
  },
  privacy: {
    title: "Политика конфиденциальности",
    lead: "Какие данные TAOMIQ получает через сайт, зачем и где они хранятся.",
    /** The search snippet (140–160 characters); the lead above is the on-page line. */
    metaDescription:
      "Политика конфиденциальности TAOMIQ: какие данные мы получаем через сайт, зачем, где они хранятся, кто их видит и как узнать, исправить или удалить их.",
    updated: "Обновлено 28 ноября 2026",
    sections: [
      {
        title: "Какие данные мы получаем",
        items: [
          "Имя и номер телефона.",
          "Адрес доставки и комментарий для курьера.",
          "Точку на карте мы сохраняем, только если вы нажали «Поделиться местоположением» в форме заказа; она нужна только для доставки, и по вашей просьбе мы её удалим.",
          "Состав заказа: программа, калорийность, срок, дни и время доставки, дата начала.",
          "Продукты, которые вы просите исключить из рациона.",
          "Время оформления заказа и рекламный источник перехода на сайт (UTM-метки), если он есть.",
          "Технический отпечаток подключения — хеш IP-адреса, по которому нельзя восстановить сам адрес. IP-адрес мы не храним.",
        ],
      },
      {
        title: "Чего мы не собираем",
        items: [
          "Биометрические данные, паспортные данные и данные банковских карт.",
          "Пожалуйста, не пишите в заказе медицинские диагнозы — достаточно перечислить продукты, которые нужно исключить.",
        ],
      },
      {
        title: "Зачем",
        items: [
          "Чтобы подтвердить заказ по телефону или в Telegram.",
          "Чтобы приготовить рацион с учётом исключений и доставить его по адресу в выбранное время.",
          "Чтобы связаться с вами по вопросам заказа.",
          "Отпечаток подключения — только чтобы защищать форму заказа от злоупотреблений и массовых ложных заказов.",
          "Мы не продаём ваши данные и не передаём их для рекламы.",
        ],
      },
      {
        title: "Где хранятся данные и кто их видит",
        items: [
          "Данные хранятся в базе данных Supabase на серверах во Франкфурте (Германия).",
          "Заказы с контактными данными видит только владелец TAOMIQ. Сотрудники кухни контактные данные не видят.",
        ],
      },
      {
        title: "Аккаунт на сайте",
        items: [
          "Входить на сайт не обязательно: заказать можно и без аккаунта.",
          "Войти можно через Telegram, Google или по коду на электронную почту. Пароли мы не получаем и не храним.",
          "Для аккаунта мы храним имя, адрес электронной почты, номер телефона (если Telegram им поделился) и идентификатор Telegram.",
          "Эти данные нужны, чтобы показывать ваши заказы и заполнять форму заказа за вас.",
          "Адрес доставки, время и комментарий для курьера сохраняются в аккаунте, только если вы сами это выберете: отметите «Сохранить для следующих заказов» при заказе или добавите их в личном кабинете, в разделе «Данные доставки». Там же их можно удалить в любой момент.",
        ],
      },
      {
        title: "Статистика сайта и ошибки",
        items: [
          "Чтобы понимать, как пользуются сайтом, и находить ошибки, мы используем сервис PostHog. Его данные хранятся в Евросоюзе, на серверах во Франкфурте (Германия).",
          "PostHog получает: какие страницы вы открыли и что нажали, тип устройства и браузер, примерное местоположение (город или страна), а также ошибки, которые произошли на странице.",
          "Записи сеансов показывают, как вы перемещались по странице. Всё, что вы вводите в поля, и ваши личные данные (имя, телефон, адрес) в записи скрыты.",
          "Если вы вошли в аккаунт, статистика привязывается только к идентификатору аккаунта — не к имени, телефону или почте.",
          "Если в браузере включён запрет отслеживания (Do Not Track), статистика посещений и записи сеансов не собираются.",
          "Мы не продаём эти данные и не используем их для рекламы.",
        ],
      },
      {
        title: "Как узнать, исправить или удалить свои данные",
        items: [
          "Напишите нам в Telegram — расскажем, какие данные о вас хранятся, исправим или удалим их.",
        ],
      },
    ],
    contact: "Написать в Telegram",
  },
  calculator: {
    metaTitle: "Калькулятор калорий и КБЖУ: расчёт нормы на день",
    metaDescription:
      "Бесплатный расчёт КБЖУ онлайн: калории, белки, жиры и углеводы, вода, ИМТ, клетчатка и витамины на день — по полу, возрасту, росту, весу, активности и цели.",
    title: "Калькулятор калорий и БЖУ",
    sex: "Пол",
    female: "Женщина",
    male: "Мужчина",
    age: "Возраст",
    ageUnit: "лет",
    height: "Рост",
    heightUnit: "см",
    weight: "Вес",
    weightUnit: "кг",
    rangeError: "Введите число от {min} до {max}.",
    activity: "Активность",
    activities: {
      low: { title: "Низкая", hint: "Сидячая работа, почти без тренировок" },
      light: { title: "Лёгкая", hint: "1–3 тренировки или долгие прогулки в неделю" },
      moderate: { title: "Средняя", hint: "3–5 тренировок в неделю" },
      high: { title: "Высокая", hint: "6–7 тренировок в неделю или физическая работа" },
    },
    goal: "Цель",
    goals: {
      lose: { title: "Снизить вес", hint: "Умеренный дефицит — около 15% от расхода" },
      maintain: { title: "Сохранить вес", hint: "Столько калорий, сколько вы тратите" },
      gain: { title: "Набрать мышечную массу", hint: "Небольшой профицит — около 10%" },
    },
    resultLabel: "Ваша норма в день",
    kcal: "ккал",
    grams: "г",
    protein: "Белки",
    fat: "Жиры",
    carbs: "Углеводы",
    floored: "Рационы ниже {min} ккал мы не предлагаем: более низкую калорийность подбирают только вместе с врачом.",
    planLabel: "Подходящий рацион",
    planNote: "Ближайший уровень к вашей норме. При заказе можно выбрать другой.",
    from: "от",
    perDay: "сум в день",
    order: "Заказать этот рацион",
    orderShort: "Заказать",
    menu: "Посмотреть меню",
    noPlan: "Подобрать рацион поможем в Telegram.",
    telegram: "Написать в Telegram",
    howTitle: "Как мы считаем",
    how: [
      "Сначала оцениваем, сколько энергии тело тратит в покое, по формуле Миффлина — Сан Жеора. Она учитывает пол, возраст, рост и вес.",
      "Затем умножаем результат на коэффициент активности: от 1,2 при сидячем образе жизни до 1,725 при ежедневных тренировках.",
      "Для снижения веса убираем около 15%, для набора массы добавляем около 10%. Белок — 2,0 г на кг веса при снижении и 1,6 г при сохранении и наборе, причём вес выше ИМТ 25 не учитываем; жиры — 0,8 г/кг в пределах 25–35% калорий, углеводы — остальное.",
    ],
    disclaimer:
      "Это ориентировочный расчёт для выбора рациона, а не медицинская рекомендация. Калькулятор рассчитан на взрослых. Если у вас есть заболевания, вы беременны или кормите грудью, обсудите питание с врачом.",
  },
  /** /calculator: the one calculator (src/lib/body-goal.ts). Field, activity and plan labels come from `calculator`. */
  bodyGoal: {
    now: "Сейчас",
    goal: "Цель",
    /** Under each figure; {fat} is a whole number. */
    fat: "≈ {fat}% жира",
    shapes: {
      lean: "Худощавая фигура",
      fit: "Подтянутая фигура",
      average: "Средняя фигура",
      soft: "Плотная фигура",
      heavy: "Полная фигура",
      athletic: "Спортивная фигура",
      muscular: "Мускулистая фигура",
    },
    nowTitle: "Вы сейчас",
    goalTitle: "Ваша цель",
    muscularity: "Сколько мышц сейчас",
    goalMuscularity: "Сколько мышц в цели",
    muscularityLevels: {
      low: { title: "Мало", hint: "Почти не тренируюсь" },
      average: { title: "Средне", hint: "Обычный уровень, иногда спорт" },
      athletic: { title: "Спортивно", hint: "Силовые 2–4 раза в неделю" },
      muscular: { title: "Много", hint: "Годы силовых тренировок" },
    },
    goalWeight: "Вес в цели",
    /** Shown when the goal weight slider is at its lowest stop. */
    goalMin: "Ниже {min} кг не предлагаем: при вашем росте это ИМТ 18,5 — нижняя граница нормального веса по ВОЗ.",
    /** The − / + buttons' accessible names: "Вес: меньше". */
    less: "{label}: меньше",
    more: "{label}: больше",
    resultLabel: "Ваша норма в день",
    /** Above the form: the fields open with an example, so the result shows at once. */
    example: "Цифры ниже — пример, чтобы результат был виден сразу. Замените их на свои.",
    /** Under the age slider, always. */
    ageNote: "Калькулятор рассчитан на взрослых от {min} до {max} лет.",
    /** Under the height or weight slider at either end of its range; {unit}: см / кг. */
    rangeNote: "Калькулятор считает от {min} до {max} {unit}.",
    bmi: "ИМТ",
    /** WHO adult classes. */
    bmiCategories: {
      under: "Недостаточный вес",
      normal: "Нормальный вес",
      over: "Избыточный вес",
      obese: "Ожирение",
    },
    bmiNormal: "Нормальный вес при вашем росте (ВОЗ): {min}–{max} кг",
    /** In place of the plan note when the norm is 1,000+ kcal above the largest ration; {gap} and {max} in kcal. */
    aboveLargest:
      "Ваша норма на {gap} ккал выше нашего самого калорийного рациона ({max} ккал). Одного рациона будет мало — напишите нам в Telegram, подскажем, чем дополнить.",
    direction: "Направление",
    directions: {
      lose: "Снизить вес",
      tone: "Подтянуть фигуру при том же весе",
      keep: "Сохранить вес",
      gain: "Набрать вес",
    },
    /** {kg} with a decimal comma. */
    pace: "≈ {kg} кг в неделю",
    timeline: "Около {min}–{max} мес. до {goal} кг при ровном темпе",
    timelineOne: "Около {min} мес. до {goal} кг при ровном темпе",
    toneNote: "Вес почти не меняется: небольшой дефицит, больше белка и силовые тренировки.",
    keepNote: "Столько калорий, сколько вы тратите.",
    /** When the formula gave less than the floor: per direction. */
    flooredLose: "Ниже {min} ккал в день не опускаемся, поэтому темп медленнее. Ускорить его лучше движением, а не урезанием еды.",
    flooredGain: "Меньше {min} ккал в день мы не предлагаем, поэтому норма поднята до этого минимума.",
    flooredKeep: "Меньше {min} ккал в день мы не предлагаем — это наш минимум, даже если по формуле выходит меньше.",
    /** {ref}: the lower of today's and the goal weight, at most the BMI 25 weight. */
    proteinPerKg: "Белок — {value} г на кг расчётного веса ({ref} кг)",
    fibre: "Клетчатка",
    water: "Вода",
    litres: "л",
    /** Under the water range when it is held at the calculator's 4-litre cap. */
    waterCapNote: "Больше этого — только по рекомендации врача.",
    vitaminsTitle: "Витамины и минералы в день",
    vitaminsLead: "Нормы для взрослых вашего пола и возраста — они не зависят от цели. Рядом — привычные продукты, где их много.",
    units: { mg: "мг", mcg: "мкг" },
    /** Before a limit's number (sodium). */
    limit: "не больше",
    /** Read out after a value marked * (screen readers only). */
    aiLabel: "(адекватное потребление)",
    nutrients: {
      vitaminA: { name: "Витамин A", foods: "морковь (в плове!), тыква, яйца" },
      vitaminC: { name: "Витамин C", foods: "болгарский перец, зелень, гранат" },
      vitaminD: { name: "Витамин D", foods: "солнечный свет, яйца, рыба" },
      vitaminE: { name: "Витамин E", foods: "семечки подсолнуха, грецкие орехи, подсолнечное масло" },
      vitaminK: { name: "Витамин K", foods: "укроп, петрушка, капуста" },
      vitaminB12: { name: "Витамин B12", foods: "говядина, баранина, катык" },
      folate: { name: "Фолат (B9)", foods: "маш, нут, зелень" },
      calcium: { name: "Кальций", foods: "катык, сузьма, курт" },
      iron: { name: "Железо", foods: "говядина, печень, маш" },
      magnesium: { name: "Магний", foods: "орехи, гречка, фасоль" },
      zinc: { name: "Цинк", foods: "говядина, баранина, тыквенные семечки" },
      potassium: { name: "Калий", foods: "урюк и курага, картофель, фасоль" },
      sodium: { name: "Натрий", foods: "больше всего в соли, хлебе и соленьях" },
      iodine: { name: "Йод", foods: "йодированная соль, рыба, яйца" },
    },
    driNote:
      "Нормы — рекомендуемое суточное потребление (RDA) из Dietary Reference Intakes Национальных академий США; * — адекватное потребление (AI), где RDA не установлено. Натрий — верхний ориентир для снижения риска хронических болезней. Витамин A — в мкг эквивалента активности ретинола (RAE), фолат — в мкг пищевого фолатного эквивалента (DFE).",
    healthNote:
      "Фигура — условная иллюстрация, а цифры — ориентир для здоровых взрослых, а не диета. При беременности, кормлении грудью, болезнях или приёме лекарств обсудите питание и добавки с врачом.",
    how: [
      "Долю жира оцениваем по формуле Deurenberg (1991) из ИМТ, возраста и пола и поправляем на мышцы: +2 пункта, если мышц мало, −4 при спортивном и −7 при мускулистом телосложении. Так же — для веса и мышц в цели.",
      "Расход энергии в покое — среднее двух формул: Mifflin — St Jeor (пол, возраст, рост, вес) и Katch — McArdle (по массе тела без жира). Умножаем на коэффициент активности: от 1,2 до 1,725.",
      "Для снижения веса — дефицит около 0,5% веса в неделю, но не больше 25% расхода; подтянуть фигуру при том же весе — минус 10%; набор — плюс 10% (плюс 15% для мускулистой цели из худощавой или подтянутой фигуры). Минимум — 1200 ккал для женщин и 1500 для мужчин. Срок — диапазон при ровном темпе, а не обещание.",
      "Белок — на килограмм расчётного веса: меньшего из сегодняшнего и целевого, но не больше веса при ИМТ 25. 1,6 г для сохранения и набора, 2,0 г при дефиците, плюс 0,2 г для мускулистой цели, но не больше 2,0 г (Morton и соавт., 2018; Helms и соавт., 2014). Жиры — 0,8 г/кг в пределах 25–35% калорий, углеводы — остальное. Клетчатка — 14 г на 1000 ккал.",
      "Витамины и минералы — нормы для взрослых по полу и возрасту из Dietary Reference Intakes Национальных академий США (на них опираются справки NIH). Вода — 30–35 мл на килограмм веса плюс тренировки. ИМТ — вес в килограммах, делённый на квадрат роста в метрах; категории — по классификации ВОЗ.",
    ],
  },
  /** /quiz: the program finder. Goal, activity, sex and the number fields come from `calculator`. */
  quiz: {
    metaTitle: "Подбор рациона: какая программа питания вам подходит",
    metaDescription:
      "Ответьте на три вопроса — о цели, активности и о себе — и узнайте, какая программа TAOMIQ вам подходит, с какой калорийностью и по какой цене в день.",
    title: "Подбор рациона: какая программа питания вам подходит",
    lead: "Три коротких вопроса — и вы увидите подходящую программу, калорийность и цену за день.",
    /** Links in the menu sheet, footer and goal pages; the breadcrumb. */
    short: "Подбор рациона",
    /** Home hero: the question, then the link. */
    teaser: "Не знаете, какая программа подойдёт?",
    teaserLink: "Пройдите тест за 1 минуту",
    step: "Шаг {n} из {total}",
    goal: "Какая у вас цель?",
    activity: "Насколько вы активны?",
    body: "Расскажите о себе",
    bodyHint: "Пол, возраст, рост и вес нужны, чтобы оценить вашу дневную норму калорий.",
    next: "Продолжить",
    showResult: "Показать результат",
    back: "Назад",
    resultTitle: "Ваш результат",
    kcalLabel: "Ваша норма в день",
    restart: "Пройти заново",
    note: "Это ориентировочный расчёт для выбора рациона, а не медицинская рекомендация.",
  },
  /** /goals/[goal]: landing pages by goal (src/lib/goal-pages.ts). */
  goals: {
    /** Footer heading. */
    label: "Питание по цели",
    /** Program page: the goals the program serves. */
    forProgram: "Эта программа подходит для",
    programTitle: "Программа для этой цели",
    programsTitle: "Выберите программу",
    sampleTitle: "Пример меню на день",
    faqTitle: "Вопросы и ответы",
    moreTitle: "Смотрите также",
    allPrograms: "Все программы",
    pages: {
      "weight-loss": {
        short: "Для похудения",
        metaTitle: "Питание для похудения с доставкой в Ташкенте",
        metaDescription:
          "Рацион для похудения с доставкой по Ташкенту: лёгкие и сытные блюда, калории и БЖУ посчитаны в каждом. Привозим еду на весь день каждое утро.",
        title: "Питание для похудения с доставкой в Ташкенте",
        faq: [
          {
            q: "Какую калорийность выбрать, чтобы снижать вес?",
            a: "Посчитайте норму в калькуляторе: для снижения веса он убирает около 15% от дневного расхода и подсказывает ближайший уровень программы. Рационы ниже 1200 ккал мы не предлагаем — более низкую калорийность подбирают только вместе с врачом.",
          },
          {
            q: "Где посмотреть калории и БЖУ?",
            a: "В меню: у каждого блюда указаны калории, белки, жиры и углеводы, а внизу — итог за день. Меню на каждый день можно посмотреть до заказа.",
          },
          {
            q: "Можно ли исключить продукты, которые я не ем?",
            a: "Да. Укажите при заказе до трёх ингредиентов: блюдо, в котором они есть, заменим другим. Это уже включено в цену.",
          },
        ],
      },
      "high-protein": {
        short: "Высокобелковое питание",
        metaTitle: "Высокобелковое питание с доставкой в Ташкенте",
        metaDescription:
          "Высокобелковый рацион для тех, кто тренируется: больше белка в каждом приёме пищи, калории и БЖУ посчитаны. Доставка каждое утро по Ташкенту.",
        title: "Высокобелковое питание с доставкой в Ташкенте",
        faq: [
          {
            q: "Сколько белка мне нужно в день?",
            a: "Оцените в калькуляторе белка: он считает диапазон в граммах по весу, активности и цели. Это ориентир для выбора рациона, а не медицинская рекомендация.",
          },
          {
            q: "Где посмотреть, сколько белка в рационе?",
            a: "В меню: у каждого блюда указаны калории, белки, жиры и углеводы, а внизу — итог за день. Меню на все дни открыто до заказа.",
          },
        ],
      },
      balanced: {
        short: "Сбалансированное питание",
        metaTitle: "Сбалансированное питание с доставкой в Ташкенте",
        metaDescription:
          "Сбалансированный рацион на каждый день: калории, белки, жиры и углеводы посчитаны в каждом блюде. Меню на каждый день, доставка каждое утро по Ташкенту.",
        title: "Сбалансированное питание с доставкой в Ташкенте",
        faq: [
          {
            q: "Что входит в рацион на день?",
            a: "Все приёмы пищи на день — от завтрака до ужина; их число указано у каждого уровня калорийности. Утром курьер передаёт набор на весь день в фирменном пакете.",
          },
          {
            q: "Можно ли получать рацион только по будням?",
            a: "Да. При заказе выберите «Только будни» — доставка с понедельника по пятницу. Срок заказа — это количество дней с доставкой.",
          },
        ],
      },
      halal: {
        short: "Халяль",
        metaTitle: "Халяль-рационы питания с доставкой в Ташкенте",
        metaDescription:
          "Халяль-рационы с доставкой по Ташкенту: без свинины и алкоголя, калории и БЖУ посчитаны в каждом блюде. Привозим рацион на весь день каждое утро.",
        title: "Халяль-рационы с доставкой в Ташкенте",
        faq: [
          {
            q: "Это касается всех программ?",
            a: "Да. Свинину и алкоголь мы не используем ни в одной программе и ни на одном уровне калорийности.",
          },
          {
            q: "Где посмотреть состав блюд?",
            a: "В меню: у каждого блюда указаны состав, аллергены, калории и БЖУ. Меню на все дни открыто до заказа.",
          },
        ],
      },
    },
  },
  delivery: {
    metaTitle: "Доставка рационов по Ташкенту: зона и время",
    metaDescription:
      "Привозим рацион на весь день каждое утро с 08:00 до 11:00, в пределах Ташкентской кольцевой дороги. Доставка уже включена в цену рациона.",
    title: "Доставка",
    areaTitle: "Куда",
    areaText:
      "В пределах Ташкентской кольцевой автодороги (ТКАД). Живёте за кольцевой — напишите нам, проверим, сможем ли доставить.",
    windowsTitle: "Когда",
    windowsText: "Каждое утро, 7 дней в неделю или только по будням. Время доставки:",
    cutoffTitle: "До какого времени заказать",
    cutoffText: "Заказ до {hour}:00 — первая доставка уже на следующее утро. Позже — через день.",
    priceTitle: "Сколько стоит",
    priceText: "Доставка включена в цену рациона, доплачивать за неё не нужно.",
    handoverTitle: "Как проходит доставка",
    steps: [
      { title: "Напоминаем накануне", text: "Вечером перед доставкой напомним о ней." },
      { title: "Готовим ночью", text: "Рацион готовят в ночь перед доставкой и утром собирают в фирменный пакет." },
      {
        title: "Курьер приезжает в ваше окно",
        text: "Передаёт пакет с набором на весь день. Если удобнее оставить у двери — напишите об этом в комментарии к заказу.",
      },
      { title: "Храните в холодильнике", text: "Уберите блюда в холодильник и разогревайте перед едой." },
    ],
    questions: "Остались вопросы о доставке? Напишите нам в Telegram.",
  },
  /**
   * The short direct answer each key page opens with, as its hero lead (docs/plans/findability-and-growth.md, slice 2):
   * first what it is and where, then the "from" price per day from the catalogue and how to order (orderWithPrice, or
   * orderNoPrice when the catalogue cannot be read). Search snippets and AI answers quote such a passage, so it states
   * only what the site shows: no phone number, no reviews, no menu claims while the menu is empty (menuSoon).
   * {brand}: "TAOMIQ" or "TAOMIQ LIGHT, BALANCE и PROTEIN"; {price}: the lowest price per day; {kind}: a program's kind
   * (programKinds by slug, else programKind); {levels}: its calorie levels; {kcal}: the unit.
   */
  answer: {
    and: "и",
    or: "или",
    /** Phones (components/IntroAnswer.tsx): the page intro shows three lines and this control opens the rest. */
    more: "Читать полностью",
    less: "Свернуть",
    orderWithPrice:
      "Цена — от {price} сум в день с доставкой: заказ оформляется онлайн на сайте, а менеджер подтверждает его по телефону или в Telegram.",
    orderNoPrice: "Заказ оформляется онлайн на сайте, а менеджер подтверждает его по телефону или в Telegram.",
    home: "{brand} — доставка готовых рационов правильного питания по Ташкенту: еду на весь день с подсчитанными калориями и БЖУ мы готовим ночью и привозим каждое утро.",
    programs:
      "Программы питания {brand} с доставкой по Ташкенту: калорийность выбирается внутри каждой, а рацион на весь день мы привозим каждое утро.",
    program: "{brand} — {kind} с доставкой по Ташкенту: {levels} {kcal} в день, рацион на весь день мы привозим каждое утро.",
    programKinds: {
      light: "питание для похудения",
      balance: "сбалансированное питание на каждый день",
      protein: "высокобелковое питание для тренировок",
    } as Record<string, string | undefined>,
    programKind: "программа питания",
    prices:
      "Цены на рационы {brand} с доставкой по Ташкенту указаны за один день, а рядом — сумма за весь срок заказа для каждой программы и калорийности.",
    menu: "Меню на {days} {dayWord} для программ {brand} с доставкой по Ташкенту: у каждого блюда указаны калории и БЖУ, и вы видите его до оплаты.",
    menuSoon:
      "Меню на {days} {dayWord} для программ {brand} с доставкой по Ташкенту мы публикуем перед запуском — с калориями и БЖУ каждого блюда.",
    delivery:
      "{brand} привозит рацион на весь день каждое утро в пределах Ташкентской кольцевой автодороги (ТКАД) — с 08:00 до 11:00, 7 дней в неделю или только по будням.",
    calculator:
      "Бесплатный калькулятор {brand} считает дневную норму калорий и БЖУ, воду и ИМТ по полу, возрасту, росту, весу, активности и цели и подсказывает ближайший рацион с доставкой по Ташкенту.",
    goals: {
      "weight-loss":
        "{brand} — рацион для похудения с доставкой по Ташкенту: еда на весь день с подсчитанными калориями и БЖУ, без взвешивания и готовки, каждое утро.",
      "high-protein":
        "{brand} — высокобелковый рацион с доставкой по Ташкенту для тех, кто тренируется: больше белка в каждом приёме пищи и еда на весь день каждое утро.",
      balanced:
        "{brand} — сбалансированный рацион с доставкой по Ташкенту: еда на весь день с подсчитанными калориями, белками, жирами и углеводами, каждое утро.",
      halal:
        "Рационы {brand} с доставкой по Ташкенту — халяль: ни в одной программе нет свинины и алкоголя, а еду на весь день мы привозим каждое утро.",
    },
  },
  notFound: {
    metaTitle: "Страница не найдена",
    metaDescription:
      "По этому адресу страницы нет: ссылка устарела или в адресе опечатка. Начните с главной страницы TAOMIQ или перейдите к программам питания и меню.",
    title: "Такой страницы нет",
    text: "Возможно, ссылка устарела или в адресе опечатка. Начните с главной или выберите раздел:",
    home: "На главную",
  },
  account: {
    login: "Войти",
    account: "Кабинет",
    loginTitle: "Вход",
    loginLead: "Войдите, чтобы видеть свои заказы и не вводить контакты заново. Заказать можно и без входа.",
    telegram: "Войти через Telegram",
    google: "Войти через Google",
    redirecting: "Переходим…",
    or: "или по почте",
    email: "Электронная почта",
    sendCode: "Получить код",
    sending: "Отправляем…",
    codeSent: "Мы отправили 6-значный код на {email}. Введите его ниже.",
    code: "Код из письма",
    verify: "Войти",
    verifying: "Проверяем…",
    resend: "Отправить код ещё раз",
    resendIn: "Отправить ещё раз через {s} с",
    changeEmail: "Изменить почту",
    errors: {
      email: "Введите адрес электронной почты.",
      code: "Введите 6 цифр из письма.",
      wrongCode: "Код не подошёл или устарел. Проверьте письмо или запросите новый код.",
      rateLimited: "Слишком много попыток. Подождите несколько минут и попробуйте ещё раз.",
      failed: "Не получилось войти. Попробуйте ещё раз или выберите другой способ.",
      cancelled: "Вход отменён. Выберите способ входа ещё раз.",
      captcha: "Не удалось проверить, что вы не робот. Проверьте интернет, подождите пару секунд и попробуйте ещё раз; если появится проверка, отметьте её. Или войдите другим способом.",
    },
    title: "Личный кабинет",
    lead: "Ваш профиль, заказы и способы входа.",
    profile: "Профиль",
    name: "Имя",
    save: "Сохранить",
    saving: "Сохраняем…",
    saved: "Сохранено.",
    nameTooLong: "Имя — не длиннее 80 символов.",
    saveFailed: "Не получилось сохранить. Попробуйте ещё раз.",
    phone: "Телефон",
    phoneVerified: "подтверждён через Telegram",
    emailLabel: "Почта",
    none: "Не указано",
    methods: "Способы входа",
    methodNames: { telegram: "Telegram", google: "Google", email: "Электронная почта" },
    orderCta: "Оформить заказ",
    signOut: "Выйти",
    signingOut: "Выходим…",
    myOrders: "Мои заказы",
    orderNumber: "Заказ №{n}",
    orderStart: "Начало",
    orderTotal: "Итого",
    ordersEmpty: "Заказов пока нет. Оформите первый — он появится здесь.",
    ordersFailed: "Не получилось загрузить заказы. Обновите страницу.",
    ordersNote: "Заказы, оформленные без входа, появятся здесь, когда вы войдёте через Telegram с тем же номером.",
    /** Status line of an order card (src/lib/account/order-status.ts). {date}: "3 дек"; {n} of {days}: delivery days. */
    progressStarts: "Начнётся {date}",
    progressRunning: "День {n} из {days} · закончится {date}",
    progressEnded: "Закончился {date}",
    /** Gold button on an order that ends within 2 days: the order form with its program and level. */
    renew: "Продлить",
    /** Opens the order form filled in from the newest order (order form ?repeat=). */
    repeat: "Повторить заказ",
    delivery: {
      title: "Данные доставки",
      hint: "Подставляем их в форму заказа. В уже оформленных заказах ничего не меняется.",
      empty: "Сохранённого адреса пока нет. Отметьте «Сохранить для следующих заказов» при заказе или добавьте адрес здесь.",
      address: "Адрес",
      window: "Время доставки",
      anyWindow: "Не выбрано",
      note: "Комментарий для курьера",
      add: "Добавить адрес",
      edit: "Изменить",
      remove: "Удалить",
      removing: "Удаляем…",
      save: "Сохранить",
      saving: "Сохраняем…",
      cancel: "Отмена",
      saved: "Сохранено. Подставим в следующий заказ.",
      removed: "Адрес удалён из кабинета. В уже оформленных заказах он не изменился.",
      readFailed: "Не получилось загрузить данные доставки. Обновите страницу.",
      errors: {
        address: "Укажите адрес: от 5 до 300 символов.",
        window: "Выберите время из списка.",
        tooLong: "Комментарий — не длиннее 500 символов.",
        signIn: "Войдите снова, чтобы изменить данные.",
        failed: "Не получилось сохранить. Попробуйте ещё раз.",
      },
    },
    /** Pauses in the account (docs/plans/pause-and-skip-days.md, slice 3). {hour}: the order cutoff hour. */
    pause: {
      open: "Пауза или пропуск дней",
      title: "Пауза доставки",
      rule: "Выберите дни, когда доставка не нужна. Изменения принимаются до {hour}:00 накануне, поэтому ближайший день — {date}. Оплаченные дни не пропадают: заказ закончится позже.",
      hint: "Нажмите на первый день, затем на последний. Один день — одно нажатие.",
      calendar: "Дни доставки заказа",
      paused: "на паузе",
      endsInstead: "Закончится {end} вместо {was}",
      moved: "Переносим в конец: {n} {days}",
      confirm: "Поставить на паузу",
      saving: "Сохраняем…",
      close: "Закрыть",
      list: "Паузы заказа",
      none: "Пауз пока нет.",
      remove: "Убрать",
      removing: "Убираем…",
      locked: "уже не изменить",
      byStaff: "поставили мы",
      saved: "Пауза {range} сохранена. Последняя доставка — {date}.",
      savedNoDate: "Пауза {range} сохранена.",
      removed: "Пауза убрана. Последняя доставка — {date}.",
      removedNoDate: "Пауза убрана.",
      cardLine: "Пауза: {ranges}",
      errors: {
        bad_range: "Проверьте даты: пауза не длиннее 93 дней, последний день не раньше первого.",
        pause_too_soon: "Этот день уже не изменить: изменения принимаются до {hour}:00 накануне.",
        not_pausable: "Паузу можно поставить, пока заказ подтверждён, оплачен или доставляется.",
        no_delivery_days: "В эти дни у заказа нет доставок (или они уже на паузе).",
        pause_limit: "На паузе может быть не больше {max} {days} доставки за заказ.",
        too_many_changes: "Слишком много изменений за сутки. Напишите нам в Telegram — поможем.",
        staff_pause: "Эту паузу поставили мы. Чтобы убрать её, напишите нам.",
        already_cancelled: "Эта пауза уже убрана.",
        pause_locked: "Пауза начинается слишком скоро: убрать её можно до {hour}:00 накануне.",
        not_found: "Заказ или пауза не найдены. Обновите страницу.",
        not_allowed: "Войдите снова, чтобы изменить заказ.",
        failed: "Не удалось сохранить. Попробуйте ещё раз.",
      },
    },
    statuses: {
      new: "Принят",
      confirmed: "Подтверждён",
      paid: "Оплачен",
      active: "Доставляем",
      completed: "Завершён",
      cancelled: "Отменён",
    },
  },
};

export default ru;
export type Dictionary = typeof ru;
