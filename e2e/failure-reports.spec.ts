import { deliverFailure, describeFailure, safeMessage, type FailureChannels } from "../src/lib/ops/failure";
import { renderTelegramMessage } from "../src/lib/telegram/render";
import { expect, test } from "./fixtures";

/**
 * Failure reports (docs/plans/review-high-fixes.md, slice 6): what a report may say, how its two channels are told, and
 * the group's message. No page and no network: plain function checks, like telegram-menu-changes.spec.ts. The hour's limit
 * lives in the database: supabase/local-test/failure_alerts.test.sql.
 */

/** A customer's data as it could turn up in an error. */
const PRIVATE = ["901234567", "90 123 45 67", "Азиз", "Каримов", "Чиланзар", "Aziz", "aziz@example.test", "без лука"];

test("a message goes out only when it is a known safe text", () => {
  for (const message of [
    'new row for relation "orders" violates check constraint "orders_phone_check"',
    'duplicate key value violates unique constraint "orders_request_id_key"',
    'null value in column "phone" of relation "orders" violates not-null constraint',
    "canceling statement due to statement timeout",
    "Could not find the function public.submit_order(p_address, p_comment, p_days) in the schema cache",
    "permission denied for function submit_order",
    "TypeError: fetch failed",
    "submit_order: unreadable answer",
    "record_cost_days failed: 57014",
    "telegram outbox: gave up on a message (http_403)",
  ]) {
    expect(safeMessage(message)).toBe(message);
    expect(describeFailure("order_save", { message }).error.message).toBe(message);
    // Never for the back office, whatever it says.
    expect(describeFailure("admin", { message, code: "23514" }).error.message).toBe("23514");
  }
});

test("a message that may quote a customer is left out, however it is written", () => {
  for (const message of [
    // PostgREST, quotes inside quotes: a filter with what was typed.
    `"failed to parse logic tree ((name.ilike.*Aziz "aka" Karimov*,address.ilike.*Chilonzor 5*))" (line 1, column 12)`,
    `failed to parse filter (eq."Aziz" Karimov, Chilonzor 5")`,
    'invalid input syntax for type date: "Aziz "aka" Каримов"',
    "Aziz Karimov lives at Chilonzor 5",
    "order 1234 not found",
    "Cannot read properties of undefined (reading 'aziz')",
    "bad value 'chilonzor'",
    "no row for aziz_karimov",
    "aziz_karimov",
    "Key (customer_name, phone)=(Aziz, +998901234567) already exists.",
    "no answer for +998 90 123 45 67 after 5000 ms",
    "mail to aziz@example.test bounced",
    `Unexpected token 'A', "Aziz, без лука" is not valid JSON`,
    // A safe text with something before, after or inside it.
    'duplicate key value violates unique constraint "orders_request_id_key" Aziz',
    'canceling statement due to statement timeout\nAziz',
    "Aziz: fetch failed",
    'duplicate key value violates unique constraint "Aziz Karimov"',
    "record_cost_days failed: aziz_karimov",
  ]) {
    expect(safeMessage(message), message).toBeNull();
    for (const scope of ["order_save", "admin"] as const) {
      const { error, ...rest } = describeFailure(scope, { message, code: "22007" });
      expect(rest).toEqual({ scope, code: "22007", route: null, step: null });
      expect(error.message).toBe("22007");
      expect(error.stack).toBe("Error: 22007");
      const thrown = describeFailure(scope, new Error(message));
      expect(thrown.error.message).toBe("message withheld");
      expect(String(thrown.error.stack).split("\n")[0]).toBe("Error: message withheld");
      expect(String(thrown.error.stack).toLowerCase()).not.toMatch(/aziz|chilonzor|1234|901/);
    }
  }
});

test("a hostile message is checked at once, however it repeats", () => {
  const start = performance.now();
  for (const message of [
    `Could not find the function public.f(${"p_a".repeat(60)}!`,
    `Could not find the function public.f(${"p_p_".repeat(60)}!`,
    `Could not find the function public.f(${"p_a, ".repeat(60)}!`,
    `Could not find the function public.${"a".repeat(900)}`,
  ]) {
    expect(safeMessage(message)).toBeNull();
  }
  expect(performance.now() - start).toBeLessThan(50);
  expect(safeMessage("Could not find the function public.f() in the schema cache")).not.toBeNull();
});

test("a message that looks like a stack does not pass as one", () => {
  const error = new Error("x\n    at Aziz Karimov (Chilonzor:5:12)");
  const { stack } = describeFailure("order_save", error).error;
  expect(stack).toContain("failure-reports.spec");
  expect(stack).not.toContain("Aziz");
  error.stack = "Error: other\n    at Aziz (Chilonzor:5:12)";
  expect(describeFailure("order_save", error).error.stack).toBe("Error: message withheld");
});

test("a report keeps the code and a safe message, never details, hint or cause", () => {
  const report = describeFailure("order_save", {
    code: "23514",
    message: 'new row for relation "orders" violates check constraint "orders_phone_check"',
    details: "Failing row contains (12, Азиз Каримов, +998901234567, Чиланзар 5).",
    hint: "Aziz",
  });
  expect(report).toMatchObject({ scope: "order_save", code: "23514", route: null, step: null });
  expect(report.error.message).toContain("orders_phone_check");
  expect(Object.keys(report.error).sort()).toEqual(expect.not.arrayContaining(["details", "hint", "cause"]));
  const all = JSON.stringify([report, report.error.message, report.error.stack]);
  for (const value of PRIVATE) expect(all).not.toContain(value);

  const thrown = describeFailure("order_save", new TypeError("bad name Азиз\nКаримов", { cause: new Error("Aziz") }));
  expect(thrown.code).toBe("TypeError");
  expect(thrown.error.cause).toBeUndefined();
  expect(thrown.error.stack).toContain("failure-reports.spec");
  for (const value of PRIVATE) expect(String(thrown.error.stack)).not.toContain(value);
});

test("a back-office report has the route pattern, the name and the code, no message and no stack", () => {
  const route = "/admin/(panel)/customers/[phone]/page";
  const report = describeFailure("admin", new RangeError("page out of range"), { route });
  expect(report.route).toBe(route);
  expect(report.error.name).toBe("RangeError");
  expect(report.error.message).toBe("RangeError");
  expect(report.error.stack).toBe("RangeError: RangeError");
  // An address with its values is not a route pattern.
  expect(describeFailure("admin", new Error("x"), { route: "/admin/customers?q=Азиз" }).route).toBeNull();
});

test("anything can be reported without throwing", () => {
  const hostile = {
    get message(): string {
      throw new Error("no");
    },
    code: "+998901234567",
  };
  for (const value of [undefined, null, "text", 5, hostile, { code: 23514 }, Object.create(null)]) {
    const report = describeFailure("costs_daily", value);
    expect(report.error).toBeInstanceOf(Error);
    expect(report.code).toBeNull();
  }
});

test("both channels are told; one that fails or is off never stops the other, and nothing throws", async () => {
  const report = describeFailure("order_save", new Error("x"));
  const run = async (channels: Partial<FailureChannels>) => {
    const calls: string[] = [];
    const note = (name: string) => async () => {
      calls.push(name);
    };
    await deliverFailure(report, {
      capture: note("capture"),
      queue: async () => (calls.push("queue"), true),
      drain: note("drain"),
      ...channels,
    });
    return calls;
  };
  const fail = async () => {
    throw new Error("down");
  };
  expect((await run({})).sort()).toEqual(["capture", "drain", "queue"]);
  // This hour's message is already there: nothing to deliver.
  expect(await run({ queue: async () => false })).toEqual(["capture"]);
  expect(await run({ capture: null })).toEqual(["queue", "drain"]);
  expect(await run({ queue: null })).toEqual(["capture"]);
  // No request to run after: the message waits for the next drain.
  expect((await run({ drain: null })).sort()).toEqual(["capture", "queue"]);
  expect(await run({ capture: fail })).toEqual(["queue", "drain"]);
  expect(await run({ queue: fail })).toEqual(["capture"]);
  expect((await run({ drain: fail })).sort()).toEqual(["capture", "queue"]);
});

test("the group's message: Russian, the scope first, Tashkent time, the route without its folders", () => {
  const at = "2026-12-31T09:05:00.123456+00:00";
  const order = renderTelegramMessage("change", { view: "failure", scope: "order_save", at, code: "23514" }, "uz");
  expect(order.split("\n")).toEqual([
    "⚠️ Сбой: сохранение заказа",
    "Когда: 31 дек. 2026, 14:05",
    "Код: 23514",
    "Клиент увидел ошибку при оформлении. Проверьте, есть ли заказ в разделе «Заказы».",
    "О повторах в течение часа не сообщаем.",
  ]);
  const admin = renderTelegramMessage(
    "change",
    { view: "failure", scope: "admin", at, code: "TypeError", route: "/admin/(panel)/orders/[id]/page" },
    "ru",
  );
  expect(admin).toContain("Сбой: страница админки");
  expect(admin).toContain("Раздел: /admin/orders/[id]\n");
  const daily = renderTelegramMessage("change", { view: "failure", scope: "telegram_daily", at, step: "menu" }, "ru");
  expect(daily).toContain("Этап: меню на завтра");
  expect(renderTelegramMessage("change", { view: "failure" }, "ru")).toContain("Сбой: работа сайта");
});
