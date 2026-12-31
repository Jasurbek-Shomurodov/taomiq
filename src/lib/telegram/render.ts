import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, plural, type Locale } from "@/i18n/config";
import { formatDate, formatDateTime, formatDay, formatMonth } from "@/lib/dates";
import { formatPhone } from "@/lib/admin/orders";
import type { OutboxKind } from "./rules";

/*
 * The text of an owner-group message (docs/plans/zarkebab-feature-port.md, slice 9a): an outbox row's facts (payload,
 * migration 0026) in the language the owner chose. Pure. Plain text, sent without parse_mode, so a staff name with
 * "*", "_" or "<" can never break the formatting. Labels the back office already has (statuses, categories, payment
 * methods, payroll kinds, roles, order fields) come from the admin dictionaries; the message phrases are below.
 *
 * The payloads carry no customer name, phone, address, comment or exclusions and no free text typed by staff; where
 * such text exists, the message says where to read it.
 */

type Payload = Record<string, unknown>;

/** The longest text Telegram accepts in one message. */
const MAX_LENGTH = 4096;

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item !== "") : [];

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** "25 noy. 2026" from "2026-11-25" in the message's language (lib/dates.ts); "—" for anything else. */
export function formatMessageDay(value: unknown, locale: Locale): string {
  const match = typeof value === "string" ? DAY_RE.exec(value) : null;
  return match ? formatDate(match[0], locale) : "—";
}

type Texts = {
  currency: string;
  kcal: string;
  daysShort: (n: number) => string;
  by: (name: string) => string;
  join: (items: string[]) => string;
  seeOrders: string;
  seeFinance: string;
  seePayroll: string;
  finance: {
    expense: Record<"added" | "deleted" | "changed", string>;
    income: Record<"added" | "deleted" | "changed", string>;
    changedFields: (fields: string) => string;
    fieldNames: Record<string, string>;
  };
  investor: Record<"added" | "deleted" | "changed", string>;
  seeInvestor: string;
  purchase: {
    added: string;
    changed: string;
    deleted: string;
    lines: (n: number) => string;
    buyer: (name: string) => string;
    changedFields: (fields: string) => string;
    fieldNames: Record<string, string>;
  };
  order: {
    paid: (number: string) => string;
    cancelled: (number: string) => string;
    wasStatus: (status: string) => string;
    edited: (number: string) => string;
    method: (number: string) => string;
    noMethod: string;
    seeReason: string;
  };
  payroll: {
    event: Record<"added" | "deleted" | "changed", string>;
    rate: Record<"added" | "deleted" | "changed", string>;
    rateFrom: (amount: string, unit: string, day: string) => string;
    employee: Record<"added" | "deleted" | "changed" | "ended" | "resumed" | "renamed", string>;
    firstDay: (day: string) => string;
    lastDay: (day: string) => string;
    fieldNames: Record<string, string>;
    changedFields: (fields: string) => string;
    perUnit: Record<"monthly" | "daily", string>;
  };
  close: {
    closed: (month: string) => string;
    reopened: (month: string) => string;
    result: (amount: string) => string;
  };
  team: {
    approved: string;
    added: string;
    removed: string;
    declined: string;
    roleChanged: string;
    unnamed: string;
  };
  digest: {
    title: (day: string) => string;
    rations: (n: number) => string;
    deliveries: (n: number) => string;
    nothingToday: string;
    newOrders: (n: number) => string;
    more: (n: number) => string;
    ending: (n: number, next: string | null) => string;
    yesterday: string;
    placed: (n: number) => string;
    paid: (n: number, sum: string) => string;
    cancelled: (n: number) => string;
    expenses: (sum: string) => string;
    purchases: (sum: string) => string;
    investor: (sum: string) => string;
  };
  test: string;
};

const ru: Texts = {
  currency: "сум",
  kcal: "ккал",
  daysShort: (n) => `${n} дн.`,
  by: (name) => `Кто: ${name}`,
  join: (items) => items.join(", "),
  seeOrders: "Клиент и контакты — в админке, раздел «Заказы».",
  seeFinance: "Контрагент и комментарий — в админке, раздел «Финансы».",
  seePayroll: "Комментарий — в админке, раздел «Финансы» → «Зарплаты».",
  finance: {
    expense: { added: "Расход записан", deleted: "Расход удалён", changed: "Расход изменён" },
    income: { added: "Доход записан", deleted: "Доход удалён", changed: "Доход изменён" },
    changedFields: (fields) => `Изменено: ${fields}`,
    fieldNames: {
      entry_type: "тип",
      entry_date: "дата",
      category: "категория",
      payment_method: "способ оплаты",
      amount: "сумма",
      counterparty: "контрагент",
    },
  },
  investor: {
    added: "Деньги инвестора получены",
    deleted: "Запись о деньгах инвестора удалена",
    changed: "Запись о деньгах инвестора изменена",
  },
  seeInvestor: "Имя инвестора — в админке, раздел «Финансы».",
  purchase: {
    added: "Закупка",
    changed: "Закупка изменена",
    deleted: "Закупка удалена",
    lines: (n) => `${n} ${plural(n, ["позиция", "позиции", "позиций"])}`,
    buyer: (name) => `Покупал: ${name}`,
    changedFields: (fields) => `Изменено: ${fields}`,
    fieldNames: {
      entry_date: "дата",
      amount: "сумма",
      payment_method: "способ оплаты",
      buyer_name: "кто покупал",
      lines: "позиции",
      note: "комментарий",
    },
  },
  order: {
    paid: (number) => `Заказ № ${number} оплачен`,
    cancelled: (number) => `Заказ № ${number} отменён`,
    wasStatus: (status) => `Был: ${status.toLocaleLowerCase("ru")}`,
    edited: (number) => `Заказ № ${number} изменён`,
    method: (number) => `Заказ № ${number}: способ оплаты изменён`,
    noMethod: "не указан",
    seeReason: "Причина — в админке, в истории заказа.",
  },
  payroll: {
    event: { added: "Записано в зарплаты", deleted: "Удалено из зарплат", changed: "Изменено в зарплатах" },
    rate: { added: "Новая ставка", deleted: "Ставка удалена", changed: "Ставка изменена" },
    rateFrom: (amount, unit, day) => `${amount} ${unit} с ${day}`,
    employee: {
      added: "Новый сотрудник",
      deleted: "Сотрудник удалён",
      changed: "Данные сотрудника изменены",
      ended: "Сотрудник ушёл",
      resumed: "Уход сотрудника отменён",
      renamed: "Сотрудник переименован",
    },
    firstDay: (day) => `Первый день: ${day}`,
    lastDay: (day) => `Последний день: ${day}`,
    fieldNames: {
      job_title: "должность",
      joined_at: "первый день",
      ended_at: "последний день",
      employee_id: "сотрудник",
      kind: "тип",
      event_date: "дата",
      amount: "сумма",
      payment_method: "способ оплаты",
      effective_from: "с какого дня",
      rate_unit: "за что",
    },
    changedFields: (fields) => `Изменено: ${fields}`,
    perUnit: { monthly: "в месяц", daily: "в день" },
  },
  close: {
    closed: (month) => `Месяц закрыт: ${month}`,
    reopened: (month) => `Месяц снова открыт: ${month}`,
    result: (amount) => `Итог месяца: ${amount}`,
  },
  team: {
    approved: "Доступ к админке выдан",
    added: "Добавлен в команду",
    removed: "Доступ к админке закрыт",
    declined: "Заявка на доступ отклонена",
    roleChanged: "Роль в команде изменена",
    unnamed: "сотрудник без имени",
  },
  digest: {
    title: (day) => `Сводка на ${day}`,
    rations: (n) => `Готовим: ${n} ${plural(n, ["рацион", "рациона", "рационов"])}`,
    deliveries: (n) => `Доставок: ${n}`,
    nothingToday: "Сегодня рационов нет.",
    newOrders: (n) => `Ждут звонка: ${n}`,
    more: (n) => `  и ещё ${n} — в админке, «Заявки»`,
    ending: (n, next) => `Заканчиваются за 3 дня: ${n}${next ? ` (первый ${next})` : ""}`,
    yesterday: "Вчера",
    placed: (n) => `заказов ${n}`,
    paid: (n, sum) => `оплачено ${n} на ${sum}`,
    cancelled: (n) => `отменено ${n}`,
    expenses: (sum) => `расходы ${sum}`,
    purchases: (sum) => `закупки ${sum}`,
    investor: (sum) => `инвестор ${sum}`,
  },
  test: "Проверка связи: сюда будут приходить сообщения Taomiq. Какие сообщения присылать — в админке, «Настройки» → «Telegram».",
};

const uz: Texts = {
  currency: "soʻm",
  kcal: "kkal",
  daysShort: (n) => `${n} kun`,
  by: (name) => `Kim: ${name}`,
  join: (items) => items.join(", "),
  seeOrders: "Mijoz va aloqa maʼlumotlari — panelda, «Buyurtmalar» boʻlimida.",
  seeFinance: "Kontragent va izoh — panelda, «Moliya» boʻlimida.",
  seePayroll: "Izoh — panelda, «Moliya» → «Maoshlar» boʻlimida.",
  finance: {
    expense: { added: "Xarajat yozildi", deleted: "Xarajat oʻchirildi", changed: "Xarajat oʻzgartirildi" },
    income: { added: "Daromad yozildi", deleted: "Daromad oʻchirildi", changed: "Daromad oʻzgartirildi" },
    changedFields: (fields) => `Oʻzgardi: ${fields}`,
    fieldNames: {
      entry_type: "turi",
      entry_date: "sana",
      category: "toifa",
      payment_method: "toʻlov usuli",
      amount: "summa",
      counterparty: "kontragent",
    },
  },
  investor: {
    added: "Investor puli olindi",
    deleted: "Investor puli yozuvi oʻchirildi",
    changed: "Investor puli yozuvi oʻzgartirildi",
  },
  seeInvestor: "Investor ismi — panelda, «Moliya» boʻlimida.",
  purchase: {
    added: "Xarid",
    changed: "Xarid oʻzgartirildi",
    deleted: "Xarid oʻchirildi",
    lines: (n) => `${n} ta pozitsiya`,
    buyer: (name) => `Xarid qilgan: ${name}`,
    changedFields: (fields) => `Oʻzgardi: ${fields}`,
    fieldNames: {
      entry_date: "sana",
      amount: "summa",
      payment_method: "toʻlov usuli",
      buyer_name: "kim xarid qilgan",
      lines: "pozitsiyalar",
      note: "izoh",
    },
  },
  order: {
    paid: (number) => `Buyurtma № ${number} toʻlandi`,
    cancelled: (number) => `Buyurtma № ${number} bekor qilindi`,
    wasStatus: (status) => `Avval: ${status.toLocaleLowerCase("uz")}`,
    edited: (number) => `Buyurtma № ${number} oʻzgartirildi`,
    method: (number) => `Buyurtma № ${number}: toʻlov usuli oʻzgardi`,
    noMethod: "koʻrsatilmagan",
    seeReason: "Sababi — panelda, buyurtma tarixida.",
  },
  payroll: {
    event: { added: "Maoshlarga yozildi", deleted: "Maoshlardan oʻchirildi", changed: "Maoshlarda oʻzgartirildi" },
    rate: { added: "Yangi stavka", deleted: "Stavka oʻchirildi", changed: "Stavka oʻzgartirildi" },
    rateFrom: (amount, unit, day) => `${amount} ${unit}, ${day} dan`,
    employee: {
      added: "Yangi xodim",
      deleted: "Xodim oʻchirildi",
      changed: "Xodim maʼlumotlari oʻzgartirildi",
      ended: "Xodim ishdan ketdi",
      resumed: "Xodimning ketishi bekor qilindi",
      renamed: "Xodim ismi oʻzgartirildi",
    },
    firstDay: (day) => `Birinchi kun: ${day}`,
    lastDay: (day) => `Oxirgi kun: ${day}`,
    fieldNames: {
      job_title: "lavozim",
      joined_at: "birinchi kun",
      ended_at: "oxirgi kun",
      employee_id: "xodim",
      kind: "turi",
      event_date: "sana",
      amount: "summa",
      payment_method: "toʻlov usuli",
      effective_from: "qaysi kundan",
      rate_unit: "nima uchun",
    },
    changedFields: (fields) => `Oʻzgardi: ${fields}`,
    perUnit: { monthly: "oyiga", daily: "kuniga" },
  },
  close: {
    closed: (month) => `Oy yopildi: ${month}`,
    reopened: (month) => `Oy qayta ochildi: ${month}`,
    result: (amount) => `Oy natijasi: ${amount}`,
  },
  team: {
    approved: "Panelga kirish berildi",
    added: "Jamoaga qoʻshildi",
    removed: "Panelga kirish yopildi",
    declined: "Kirish soʻrovi rad etildi",
    roleChanged: "Jamoadagi rol oʻzgardi",
    unnamed: "ismsiz xodim",
  },
  digest: {
    title: (day) => `Hisobot · ${day}`,
    rations: (n) => `Tayyorlaymiz: ${n} ta ratsion`,
    deliveries: (n) => `Yetkazishlar: ${n}`,
    nothingToday: "Bugun ratsion yoʻq.",
    newOrders: (n) => `Qoʻngʻiroq kutmoqda: ${n}`,
    more: (n) => `  yana ${n} ta — panelda, «Arizalar»`,
    ending: (n, next) => `3 kunda tugaydi: ${n}${next ? ` (birinchisi ${next})` : ""}`,
    yesterday: "Kecha",
    placed: (n) => `buyurtmalar ${n}`,
    paid: (n, sum) => `toʻlandi ${n}, ${sum}`,
    cancelled: (n) => `bekor ${n}`,
    expenses: (sum) => `xarajatlar ${sum}`,
    purchases: (sum) => `xaridlar ${sum}`,
    investor: (sum) => `investor ${sum}`,
  },
  test: "Aloqa tekshiruvi: Taomiq xabarlari shu yerga keladi. Til va qaysi xabarlar kelishi — panelda, «Sozlamalar» → «Telegram».",
};

const en: Texts = {
  currency: "sum",
  kcal: "kcal",
  daysShort: (n) => `${n} d`,
  by: (name) => `By: ${name}`,
  join: (items) => items.join(", "),
  seeOrders: "Customer and contacts: in the admin, Orders.",
  seeFinance: "Counterparty and comment: in the admin, Finance.",
  seePayroll: "Comment: in the admin, Finance → Payroll.",
  finance: {
    expense: { added: "Expense recorded", deleted: "Expense deleted", changed: "Expense changed" },
    income: { added: "Income recorded", deleted: "Income deleted", changed: "Income changed" },
    changedFields: (fields) => `Changed: ${fields}`,
    fieldNames: {
      entry_type: "type",
      entry_date: "date",
      category: "category",
      payment_method: "payment method",
      amount: "amount",
      counterparty: "counterparty",
    },
  },
  investor: {
    added: "Investor money received",
    deleted: "Investor money record deleted",
    changed: "Investor money record changed",
  },
  seeInvestor: "Investor's name: in the admin, Finance.",
  purchase: {
    added: "Purchase",
    changed: "Purchase changed",
    deleted: "Purchase deleted",
    lines: (n) => `${n} ${plural(n, ["item", "items"], "en")}`,
    buyer: (name) => `Bought by: ${name}`,
    changedFields: (fields) => `Changed: ${fields}`,
    fieldNames: {
      entry_date: "date",
      amount: "amount",
      payment_method: "payment method",
      buyer_name: "buyer",
      lines: "items",
      note: "comment",
    },
  },
  order: {
    paid: (number) => `Order no. ${number} paid`,
    cancelled: (number) => `Order no. ${number} cancelled`,
    wasStatus: (status) => `Was: ${status.toLocaleLowerCase("en")}`,
    edited: (number) => `Order no. ${number} changed`,
    method: (number) => `Order no. ${number}: payment method changed`,
    noMethod: "not set",
    seeReason: "Reason: in the admin, in the order's history.",
  },
  payroll: {
    event: { added: "Added to payroll", deleted: "Deleted from payroll", changed: "Changed in payroll" },
    rate: { added: "New rate", deleted: "Rate deleted", changed: "Rate changed" },
    rateFrom: (amount, unit, day) => `${amount} ${unit} from ${day}`,
    employee: {
      added: "New employee",
      deleted: "Employee deleted",
      changed: "Employee details changed",
      ended: "Employee left",
      resumed: "Employee's leaving cancelled",
      renamed: "Employee renamed",
    },
    firstDay: (day) => `First day: ${day}`,
    lastDay: (day) => `Last day: ${day}`,
    fieldNames: {
      job_title: "job title",
      joined_at: "first day",
      ended_at: "last day",
      employee_id: "employee",
      kind: "type",
      event_date: "date",
      amount: "amount",
      payment_method: "payment method",
      effective_from: "from which day",
      rate_unit: "paid per",
    },
    changedFields: (fields) => `Changed: ${fields}`,
    perUnit: { monthly: "a month", daily: "a day" },
  },
  close: {
    closed: (month) => `Month closed: ${month}`,
    reopened: (month) => `Month reopened: ${month}`,
    result: (amount) => `Month result: ${amount}`,
  },
  team: {
    approved: "Admin access granted",
    added: "Added to the team",
    removed: "Admin access removed",
    declined: "Access request declined",
    roleChanged: "Team role changed",
    unnamed: "unnamed staff member",
  },
  digest: {
    title: (day) => `Summary for ${day}`,
    rations: (n) => `To cook: ${n} ${plural(n, ["ration", "rations"], "en")}`,
    deliveries: (n) => `Deliveries: ${n}`,
    nothingToday: "No rations today.",
    newOrders: (n) => `Waiting for a call: ${n}`,
    more: (n) => `  and ${n} more: in the admin, Requests`,
    ending: (n, next) => `Ending within 3 days: ${n}${next ? ` (first ${next})` : ""}`,
    yesterday: "Yesterday",
    placed: (n) => `orders ${n}`,
    paid: (n, sum) => `paid ${n}, ${sum}`,
    cancelled: (n) => `cancelled ${n}`,
    expenses: (sum) => `expenses ${sum}`,
    purchases: (sum) => `purchases ${sum}`,
    investor: (sum) => `investor ${sum}`,
  },
  test: "Connection check: Taomiq messages will arrive here. Which messages to send: in the admin, Settings → Telegram.",
};

const TEXTS: Record<Locale, Texts> = { ru, uz, en };

/** The message phrases of a language (exported for the Settings list's one-line descriptions). */
export function telegramTexts(locale: Locale): Texts {
  return TEXTS[locale];
}

function money(value: unknown, x: Texts): string {
  const n = num(value);
  return n === null ? "—" : `${formatSum(n)} ${x.currency}`;
}

function label<K extends string>(map: Record<K, string>, key: unknown): string | null {
  return typeof key === "string" && key in map ? map[key as K] : null;
}

function fieldList(fields: string[], names: Record<string, string>, x: Texts): string | null {
  const named = fields.map((field) => names[field] ?? field);
  return named.length > 0 ? x.join(named) : null;
}

function action(value: unknown): "added" | "deleted" | "changed" {
  return value === "deleted" ? "deleted" : value === "changed" ? "changed" : "added";
}

/** The parts as lines; null, false and undefined are left out, "" is a blank line. */
function lines(...parts: (string | null | false | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === "string").join("\n");
}

function dot(...parts: (string | null | false | undefined)[]): string | null {
  const kept = parts.filter((part): part is string => typeof part === "string" && part !== "");
  return kept.length > 0 ? kept.join(" · ") : null;
}

function monthName(value: unknown, locale: Locale): string {
  const match = typeof value === "string" ? DAY_RE.exec(value) : null;
  return match ? formatMonth(match[0], locale) : "—";
}

function renderFinance(p: Payload, locale: Locale, investor: boolean): string {
  const x = TEXTS[locale];
  const t = getAdminDictionary(locale);
  const act = action(p.action);
  const actor = str(p.actor);
  const fields = fieldList(list(p.fields), x.finance.fieldNames, x);
  if (investor) {
    return lines(
      `${x.investor[act]}: ${money(p.amount, x)}`,
      dot(label(t.finance.methods, p.payment_method), formatMessageDay(p.entry_date, locale)),
      fields && x.finance.changedFields(fields),
      actor && x.by(actor),
      x.seeInvestor,
    );
  }
  const heading = p.entry_type === "income" ? x.finance.income[act] : x.finance.expense[act];
  return lines(
    `${heading}: ${money(p.amount, x)}`,
    dot(label(t.finance.categories, p.category), label(t.finance.methods, p.payment_method), formatMessageDay(p.entry_date, locale)),
    fields && x.finance.changedFields(fields),
    actor && x.by(actor),
    x.seeFinance,
  );
}

function renderPurchase(p: Payload, locale: Locale): string {
  const x = TEXTS[locale];
  const t = getAdminDictionary(locale);
  const count = num(p.lines);
  const buyer = str(p.buyer);
  const actor = str(p.actor);
  const fields = fieldList(list(p.fields), x.purchase.fieldNames, x);
  return lines(
    `${x.purchase[action(p.action)]}: ${money(p.amount, x)}`,
    dot(count !== null && x.purchase.lines(count), label(t.finance.methods, p.payment_method), formatMessageDay(p.day, locale)),
    buyer && x.purchase.buyer(buyer),
    fields && x.purchase.changedFields(fields),
    actor && x.by(actor),
  );
}

function renderOrder(p: Payload, locale: Locale): string {
  const x = TEXTS[locale];
  const t = getAdminDictionary(locale);
  const number = num(p.number);
  const no = number === null ? "—" : String(number);
  const kcal = num(p.kcal);
  const days = num(p.days);
  const plan = dot(
    [str(p.program), kcal !== null ? `${kcal} ${x.kcal}` : null].filter(Boolean).join(" / ") || null,
    days !== null && x.daysShort(days),
    money(p.total, x),
  );
  const actor = str(p.actor);
  const method = (value: unknown) => label(t.finance.methods, value) ?? x.order.noMethod;

  switch (p.event) {
    case "paid":
      return lines(x.order.paid(no), dot(plan, label(t.finance.methods, p.payment_method)), actor && x.by(actor), x.seeOrders);
    case "cancelled": {
      const was = label(t.orders.statuses, p.from_status);
      return lines(x.order.cancelled(no), plan, was && x.order.wasStatus(was), x.order.seeReason, actor && x.by(actor));
    }
    case "payment_method":
      return lines(x.order.method(no), `${method(p.method_from)} → ${method(p.method_to)}`, plan, actor && x.by(actor));
    default: {
      // A pause added or removed (0028), with its days, source and new end since 0029: which days, the last delivery,
      // and for a customer's own pause that the customer did it in the account (no staff name to show).
      const pause = p.pause && typeof p.pause === "object" ? (p.pause as Payload) : null;
      if (pause && str(pause.from) && str(pause.to)) {
        const e = t.order.pauses.events;
        const range = t.order.pauses.range(formatMessageDay(pause.from, locale), formatMessageDay(pause.to, locale));
        const byCustomer = pause.source === "customer";
        return lines(
          `${x.order.edited(no)}: ${t.order.pauses.field.toLocaleLowerCase(locale)}`,
          pause.action === "cancelled" ? e.cancelled(range) : e.added(range),
          str(pause.end) && e.end(formatMessageDay(pause.end, locale)),
          plan,
          byCustomer ? e.byCustomer : actor && x.by(actor),
          x.seeOrders,
        );
      }
      const fields = fieldList(list(p.fields), { ...t.order.fields, pause: t.order.pauses.field }, x);
      return lines(
        fields ? `${x.order.edited(no)}: ${fields.toLocaleLowerCase(locale)}` : x.order.edited(no),
        plan,
        actor && x.by(actor),
        x.seeOrders,
      );
    }
  }
}

function renderPayroll(p: Payload, locale: Locale): string {
  const x = TEXTS[locale];
  const t = getAdminDictionary(locale);
  const name = str(p.employee_name);
  const actor = str(p.actor);
  const fields = fieldList(list(p.fields), x.payroll.fieldNames, x);
  const act = action(p.action);

  if (p.record === "rate") {
    const unit = label(x.payroll.perUnit, p.rate_unit) ?? "";
    return lines(
      name ? `${x.payroll.rate[act]}: ${name}` : x.payroll.rate[act],
      x.payroll.rateFrom(money(p.amount, x), unit, formatMessageDay(p.effective_from, locale)),
      fields && x.payroll.changedFields(fields),
      actor && x.by(actor),
    );
  }

  if (p.record === "employee") {
    const kind = typeof p.action === "string" && p.action in x.payroll.employee ? (p.action as keyof Texts["payroll"]["employee"]) : act;
    return lines(
      name ? `${x.payroll.employee[kind]}: ${name}` : x.payroll.employee[kind],
      str(p.joined_at) && kind === "added" ? x.payroll.firstDay(formatMessageDay(p.joined_at, locale)) : null,
      str(p.ended_at) && (kind === "ended" || kind === "resumed") ? x.payroll.lastDay(formatMessageDay(p.ended_at, locale)) : null,
      fields && x.payroll.changedFields(fields),
      actor && x.by(actor),
    );
  }

  const kind = label(t.finance.payroll.kinds, p.event_kind);
  const amount = num(p.amount) !== null ? money(p.amount, x) : null;
  return lines(
    `${x.payroll.event[act]}: ${dot(kind, name) ?? "—"}`,
    dot(amount, label(t.finance.methods, p.payment_method), formatMessageDay(p.event_date, locale)),
    fields && x.payroll.changedFields(fields),
    actor && x.by(actor),
    (p.event_kind === "bonus" || p.event_kind === "fine") && x.seePayroll,
  );
}

function renderClose(p: Payload, locale: Locale): string {
  const x = TEXTS[locale];
  const month = monthName(p.month_start, locale);
  const actor = str(p.actor);
  return lines(
    p.action === "reopened" ? x.close.reopened(month) : x.close.closed(month),
    x.close.result(money(p.result, x)),
    actor && x.by(actor),
  );
}

function renderTeam(p: Payload, locale: Locale): string {
  const x = TEXTS[locale];
  const t = getAdminDictionary(locale);
  const name = str(p.name) ?? x.team.unnamed;
  const actor = str(p.actor);
  const role = (value: unknown) => label(t.roles, value);
  switch (p.action) {
    case "role_changed":
      return lines(`${x.team.roleChanged}: ${name}`, `${role(p.from_role) ?? "—"} → ${role(p.to_role) ?? "—"}`, actor && x.by(actor));
    case "removed":
      return lines(`${x.team.removed}: ${name}`, role(p.role), actor && x.by(actor));
    case "declined":
      return lines(`${x.team.declined}: ${name}`, actor && x.by(actor));
    case "approved":
      return lines(`${x.team.approved}: ${name}`, role(p.role), actor && x.by(actor));
    default:
      return lines(`${x.team.added}: ${name}`, role(p.role), actor && x.by(actor));
  }
}

function renderDigest(p: Payload, locale: Locale): string {
  const x = TEXTS[locale];
  const d = x.digest;
  const y = (p.yesterday && typeof p.yesterday === "object" ? p.yesterday : {}) as Payload;
  const today = (p.today && typeof p.today === "object" ? p.today : {}) as Payload;
  const n = (value: unknown) => num(value) ?? 0;

  // Only what someone acts on today, then yesterday in one line; a zero is never written (Jasurbek, 17 Dec 2026).
  const levels = Array.isArray(today.levels) ? (today.levels as Payload[]) : [];
  const windows = (Array.isArray(today.windows) ? (today.windows as Payload[]) : []).filter((w) => n(w?.count) > 0);
  const rations = levels.reduce((sum, level) => sum + n(level?.rations), 0);
  const deliveries = n(today.deliveries);
  const ending = n(p.ending);
  const waiting = n(p.new_orders);
  // Who is waiting (read by the drain at send time and never stored in the outbox: see drain.ts): "№ 123 · Имя · +998 …".
  const callList = (Array.isArray(p.waiting) ? (p.waiting as Payload[]) : []).map((order) =>
    dot(`  № ${n(order?.number)}`, str(order?.name)?.replace(/\s+/g, " "), str(order?.phone) && formatPhone(str(order?.phone)!)),
  );

  // "BALANCE: 1200 × 1, 1500 × 2", one line per program, in the payload's order.
  const programs = new Map<string, string[]>();
  for (const level of levels) {
    if (n(level?.rations) <= 0) continue;
    const program = str(level?.program) ?? "—";
    programs.set(program, [...(programs.get(program) ?? []), `${n(level?.kcal)} × ${n(level?.rations)}`]);
  }
  const deliveryLine =
    deliveries > 0 &&
    (windows.length === 1
      ? `${d.deliveries(deliveries)} (${str(windows[0]?.window) ?? "—"})`
      : [d.deliveries(deliveries), ...windows.map((w) => `  ${str(w?.window) ?? "—"}: ${n(w?.count)}`)].join("\n"));

  const yesterday = [
    n(y.placed) > 0 && d.placed(n(y.placed)),
    n(y.paid) > 0 && d.paid(n(y.paid), money(n(y.paid_sum), x)),
    n(y.cancelled) > 0 && d.cancelled(n(y.cancelled)),
    n(y.expenses_sum) > 0 && d.expenses(money(n(y.expenses_sum), x)),
    n(y.purchases_sum) > 0 && d.purchases(money(n(y.purchases_sum), x)),
    n(y.investor_sum) > 0 && d.investor(money(n(y.investor_sum), x)),
  ].filter((part): part is string => typeof part === "string");

  return lines(
    d.title(formatMessageDay(p.day, locale)),
    "",
    rations > 0 ? d.rations(rations) : deliveries === 0 && d.nothingToday,
    ...[...programs].map(([program, items]) => `  ${program}: ${items.join(", ")}`),
    deliveryLine,
    (waiting > 0 || ending > 0) && "",
    waiting > 0 && d.newOrders(waiting),
    ...(waiting > 0 ? callList : []),
    waiting > callList.length && callList.length > 0 && d.more(waiting - callList.length),
    ending > 0 && d.ending(ending, str(p.ending_next) ? formatMessageDay(p.ending_next, locale) : null),
    yesterday.length > 0 && "",
    yesterday.length > 0 && `${d.yesterday}: ${yesterday.join(", ")}`,
  );
}

// ---------- change (migration 0042, docs/plans/telegram-menu-and-changes.md) ----------
// Russian only: since 0042 every owner-group message is sent in Russian (the drain renders with "ru"). The other
// languages reuse these texts (the Settings list shows a row's first line in the staff member's language).

type ChangeAction = "added" | "changed" | "deleted" | "archived" | "restored" | "counted";

/** What the change is about, and the heading per action ("Блюдо изменено"). */
type ChangeSubject = { headings: Partial<Record<ChangeAction, string>> & { changed: string }; item?: (item: string) => string };

const neuter = (noun: string) => ({
  added: `${noun} добавлено`,
  changed: `${noun} изменено`,
  deleted: `${noun} удалено`,
  archived: `${noun} убрано в архив`,
  restored: `${noun} возвращено из архива`,
});
const feminine = (noun: string) => ({
  added: `${noun} добавлена`,
  changed: `${noun} изменена`,
  deleted: `${noun} удалена`,
  archived: `${noun} убрана в архив`,
  restored: `${noun} возвращена из архива`,
});
const masculine = (noun: string) => ({
  added: `${noun} добавлен`,
  changed: `${noun} изменён`,
  deleted: `${noun} удалён`,
  archived: `${noun} убран в архив`,
  restored: `${noun} возвращён из архива`,
});

/** The Settings keys by their names on the Settings screen. */
const SETTING_NAMES: Record<string, string> = {
  order_cutoff_hour: "час, до которого принимаются заказы на завтра",
  delivery_windows: "окна доставки",
  cycle_anchor: "начало цикла меню",
  cycle_days: "дней в цикле меню",
  contact_phone: "телефон для связи",
  contact_telegram: "Telegram для связи",
  levels_managers: "менеджеры могут менять калорийности",
  trial_deal: "скидка на пробные дни",
  pause_max_days: "сколько дней можно поставить на паузу",
  finance_monthly_rent: "аренда в месяц",
  finance_break_even_daily: "точка безубыточности в день",
  finance_tax_rate_pct: "налог, %",
  finance_backdate_days: "сколько дней назад можно записывать",
  telegram_owner_kinds: "Telegram: какие сообщения присылать",
  telegram_owner_locale: "Telegram: язык сообщений",
};

const CHANGE_SUBJECTS: Record<string, ChangeSubject> = {
  dishes: { headings: neuter("Блюдо") },
  menu_items: { headings: { changed: "Меню изменено" } },
  tech_cards: { headings: feminine("Техкарта") },
  ingredients: { headings: masculine("Продукт") },
  ingredient_categories: { headings: feminine("Категория продуктов") },
  equipment: { headings: { ...masculine("Инвентарь"), counted: "Инвентарь пересчитан, количество подтверждено" } },
  customer_notes: { headings: feminine("Заметка о клиенте") },
  settings: { headings: { ...feminine("Настройка"), added: "Настройка задана" }, item: (key) => SETTING_NAMES[key] ?? key },
  finance_fee_rates: { headings: feminine("Ставка комиссии") },
  programs: { headings: feminine("Программа") },
  program_variants: { headings: masculine("Уровень калорий"), item: (item) => `${item} ккал` },
  durations: { headings: masculine("Срок"), item: (days) => {
    const n = Number(days);
    return Number.isSafeInteger(n) ? `${n} ${plural(n, ["день", "дня", "дней"])}` : days;
  } },
};

/** Column names of the tables above, as the back office calls them. */
const CHANGE_FIELDS: Record<string, string> = {
  name: "название",
  name_ru: "название",
  name_uz: "название на узбекском",
  name_uzc: "название на узбекском (кириллица)",
  name_en: "название на английском",
  photo_url: "фото",
  default_weight_g: "вес порции",
  kcal_100: "ккал на 100 г",
  protein_100: "белки на 100 г",
  fat_100: "жиры на 100 г",
  carbs_100: "углеводы на 100 г",
  ingredients_ru: "состав",
  ingredients_uz: "состав на узбекском",
  ingredients_uzc: "состав на узбекском (кириллица)",
  ingredients_en: "состав на английском",
  allergens: "аллергены",
  verified: "техкарта проверена",
  active: "показывать на сайте",
  nutrition_from_card: "КБЖУ по техкарте",
  batch_output_g: "выход партии",
  method: "технология",
  notes: "примечания",
  usual_price: "обычная цена",
  unit: "единица",
  pieces_per_unit: "штук в единице",
  piece_weight_g: "вес штуки",
  loss_pct: "потери при чистке",
  show_on_site: "показывать на сайте",
  category_id: "категория",
  icon: "значок",
  sort: "порядок",
  is_food: "это еда",
  count: "количество",
  note: "примечание",
  price_per_day: "цена в день",
  meals_per_day: "приёмов пищи",
  kcal: "калорийность",
  markup_pct: "цена за срок",
  is_trial: "пробный срок",
  max_days: "по какой день",
  days: "дней",
  status: "статус",
  value: "значение",
};

const MONEY_FIELDS = new Set(["usual_price", "price_per_day"]);
const GRAM_FIELDS = new Set(["default_weight_g", "batch_output_g", "piece_weight_g"]);
const UNIT_NAMES: Record<string, string> = { kg: "кг", l: "л", pcs: "шт.", pack: "упаковка" };

const decimal = (n: number) => String(n).replace(".", ",");

/** One quoted value, as the back office shows it; "—" for none. */
function changeValue(field: string, value: unknown): string {
  // A length-discount range with no last day (durations.max_days, migration 0054): logged as 0 (the outbox strips nulls).
  if (field === "max_days" && (value === null || value === 0)) return "и дольше";
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "да" : "нет";
  if (field === "status") return label(getAdminDictionary("ru").orders.statuses, value) ?? String(value);
  if (field === "unit") return label(UNIT_NAMES, value) ?? String(value);
  if (Array.isArray(value)) return value.map((v) => String(v)).join(", ") || "—";
  const n = num(value);
  if (n !== null && typeof value !== "string") {
    if (MONEY_FIELDS.has(field)) return `${formatSum(n)} сум`;
    if (GRAM_FIELDS.has(field)) return `${formatSum(n)} г`;
    if (field === "kcal") return `${formatSum(n)} ккал`;
    // A length tier's change since docs/plans/any-length-orders.md: negative is a discount ("−5 %").
    if (field === "markup_pct") return `${n < 0 ? "−" : n > 0 ? "+" : ""}${decimal(Math.abs(n))} %`;
    return decimal(n);
  }
  if (typeof value === "string" && field === "cycle_anchor") return formatMessageDay(value, "ru");
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** The action a notice is headed by: the one action of the row, else "changed". */
function changeAction(actions: string[]): ChangeAction {
  const kept = [...new Set(actions.filter((a) => a !== "lines"))];
  if (kept.length === 1 && ["added", "changed", "deleted", "archived", "restored", "counted"].includes(kept[0])) {
    return kept[0] as ChangeAction;
  }
  return "changed";
}

function changeHeading(table: string, actions: string[]): string {
  if (table === "orders") {
    if (actions.includes("added")) return "Заказ создан в админке";
    if (actions.includes("status")) return "Статус заказа изменён";
    return "Заметка к заказу изменена";
  }
  const subject = CHANGE_SUBJECTS[table];
  if (!subject) return "Изменение в админке";
  const action = changeAction(actions);
  return subject.headings[action] ?? subject.headings.changed;
}

function changeEmoji(table: string, actions: string[]): string {
  const action = table === "orders" ? (actions.includes("added") ? "added" : "changed") : changeAction(actions);
  if (action === "added") return "➕";
  if (action === "deleted") return "🗑";
  if (action === "archived") return "📦";
  return "✏️";
}

/** "день 14 · BALANCE 1800, день 15 · BALANCE 1800 и ещё 2": at most three items. */
function changeItems(table: string, items: string[], more: number): string | null {
  if (items.length === 0) return null;
  const show = CHANGE_SUBJECTS[table]?.item ?? ((item: string) => item);
  const shown = items.slice(0, 3).map(show);
  const rest = items.length - shown.length + more;
  return rest > 0 ? `${shown.join(", ")} и ещё ${rest}` : shown.join(", ");
}

/**
 * A calorie level's archive and restore (migration 0046) reach the audit log as a change of archived_at: from empty to a
 * time is "archived", back to empty "restored". Null for anything else.
 */
function levelArchiveAction(table: string, changes: Record<string, unknown>): ChangeAction | null {
  if (table !== "program_variants" || !changes.archived_at || typeof changes.archived_at !== "object") return null;
  const change = changes.archived_at as Payload;
  return change.to ? "archived" : "restored";
}

function renderChange(p: Payload): string {
  const table = str(p.table) ?? "";
  const items = list(p.items);
  const more = Math.max(num(p.items_more) ?? 0, 0);
  const actor = str(p.actor);
  const detail = (p.detail && typeof p.detail === "object" && !Array.isArray(p.detail) ? p.detail : {}) as Payload;
  const changes = (detail.changes && typeof detail.changes === "object" && !Array.isArray(detail.changes)
    ? detail.changes
    : {}) as Record<string, unknown>;
  const archive = levelArchiveAction(table, changes);
  const actions = archive ? [archive] : list(p.actions);

  // Old → new of the quoted fields (a setting's value is named by the setting itself), then the other changed fields.
  // A level's archived_at is said by the heading ("убран в архив"), never quoted as a time.
  const quoted = Object.entries(changes)
    .filter(([field]) => !(archive && field === "archived_at"))
    .slice(0, 4)
    .map(([field, value]) => {
      const change = (value && typeof value === "object" ? value : {}) as Payload;
      const from = changeValue(table === "settings" ? items[0] ?? field : field, change.from);
      const to = changeValue(table === "settings" ? items[0] ?? field : field, change.to);
      const name = table === "settings" ? null : CHANGE_FIELDS[field] ?? null;
      return name ? `${name[0].toLocaleUpperCase("ru")}${name.slice(1)}: ${from} → ${to}` : `${from} → ${to}`;
    });
  const others = [...new Set(list(detail.fields).filter((field) => !(field in changes)).map((field) => CHANGE_FIELDS[field] ?? null))]
    .filter((name): name is string => name !== null);

  const fee =
    table === "finance_fee_rates"
      ? dot(
          num(detail.rate_bp) !== null ? `${decimal((num(detail.rate_bp) ?? 0) / 100)} %` : null,
          str(detail.since) && `с ${formatMessageDay(detail.since, "ru")}`,
        )
      : null;
  const shownItems =
    table === "finance_fee_rates"
      ? items.map((method) => label(getAdminDictionary("ru").finance.methods, method) ?? method)
      : items;

  return lines(
    `${changeEmoji(table, actions)} ${dot(changeHeading(table, actions), changeItems(table, shownItems, more), actor) ?? ""}`,
    table === "orders" && actions.includes("note") && !actions.every((a) => a === "note") && "Заметка к заказу изменена",
    ...quoted,
    others.length > 0 && `Изменено: ${others.join(", ")}`,
    fee,
    table === "orders" && "Клиент и контакты — в админке, раздел «Заказы».",
    table === "customer_notes" && "Текст заметки — в админке, раздел «Клиенты».",
  );
}

// ---------- failure (migration 0057, docs/plans/review-high-fixes.md, slice 6) ----------
// A 'change' row with view = 'failure'. The first line names what failed (the Settings list shows only that line).

const FAILURES: Record<string, { what: string; effect?: string }> = {
  order_save: {
    what: "сохранение заказа",
    effect: "Клиент увидел ошибку при оформлении. Проверьте, есть ли заказ в разделе «Заказы».",
  },
  telegram_daily: { what: "утренняя рассылка в Telegram" },
  costs_daily: {
    what: "ночная запись себестоимости",
    effect: "Вчерашний день не записан. Его допишет следующий запуск.",
  },
  telegram_outbox: {
    what: "отправка сообщений в Telegram",
    effect: "Часть сообщений могла не дойти. Список — в админке, «Настройки», Telegram.",
  },
  admin: { what: "страница админки" },
};

const FAILURE_STEPS: Record<string, string> = {
  expire: "очистка старых сообщений",
  digest: "утренняя сводка",
  menu: "меню на завтра",
  send: "отправка",
  database: "база данных",
};

/** "/admin/orders/[id]" from the route's file path "/admin/(panel)/orders/[id]/page". */
const routeLabel = (route: string) => route.replace(/\/\([^/]*\)/g, "").replace(/\/(?:page|route)$/, "") || "/";

function renderFailure(p: Payload): string {
  const failure = FAILURES[str(p.scope) ?? ""];
  const at = str(p.at);
  const route = str(p.route);
  const step = str(p.step);
  const code = str(p.code);
  return lines(
    `⚠️ Сбой: ${failure?.what ?? "работа сайта"}`,
    at && `Когда: ${formatDateTime(at, "ru")}`,
    route && `Раздел: ${routeLabel(route)}`,
    step && FAILURE_STEPS[step] && `Этап: ${FAILURE_STEPS[step]}`,
    code && `Код: ${code}`,
    failure?.effect,
    "О повторах в течение часа не сообщаем.",
  );
}

/** "пн, 14 дек. 2026" for a Tashkent calendar day "YYYY-MM-DD" (lib/dates.ts); "—" when it is not one. */
export function menuDayLabel(day: unknown): string {
  const match = typeof day === "string" ? DAY_RE.exec(day) : null;
  return match ? formatDay(match[0], "ru") : "—";
}

/**
 * The menu row's text when the day's menu cannot be read (the drain sends the picture, or the menu as text, otherwise),
 * or, with `empty`, when no level has a dish that day any more.
 */
function renderMenu(p: Payload): string {
  const cycle = num(p.cycle_day);
  return lines(
    dot(`Меню на ${menuDayLabel(p.day)}`, cycle !== null && `день цикла ${cycle}`) ?? "Меню",
    p.empty === true
      ? "На этот день в меню нет блюд. Заполнить — в админке, раздел «Меню»."
      : "Картинку меню собрать не удалось. Блюда и граммы дня — в админке, раздел «Меню».",
  );
}

/**
 * The message for one outbox row. Never throws: an unexpected payload gives a shorter text with "—" for what is
 * missing.
 */
export function renderTelegramMessage(kind: OutboxKind | string, payload: unknown, locale: Locale): string {
  const p = (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}) as Payload;
  let text: string;
  switch (kind) {
    case "finance":
      text = renderFinance(p, locale, false);
      break;
    case "investor":
      text = renderFinance(p, locale, true);
      break;
    case "purchase":
      text = renderPurchase(p, locale);
      break;
    case "order":
      text = renderOrder(p, locale);
      break;
    case "payroll":
      text = renderPayroll(p, locale);
      break;
    case "close":
      text = renderClose(p, locale);
      break;
    case "team":
      text = renderTeam(p, locale);
      break;
    case "digest":
      text = renderDigest(p, locale);
      break;
    case "change":
      text = p.view === "failure" ? renderFailure(p) : renderChange(p);
      break;
    case "menu":
      text = renderMenu(p);
      break;
    default:
      text = TEXTS[locale].test;
  }
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text;
}
