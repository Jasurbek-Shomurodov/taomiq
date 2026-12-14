import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  activePromotions,
  bestPromotion,
  parsePromotion,
  promotionPct,
  promotionRunsOn,
  promotionState,
  type Promotion,
} from "../src/lib/data/promotions";
import { pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * The promotions engine (docs/plans/promotions.md, slice 1), without a browser: pricePerDay() against the cases the
 * local migration test checks private.order_quote with (supabase/local-test/promotion_prices.json, promotions.test.sql),
 * so the site and the database price every case alike; and bestPromotion()'s rules, the same as
 * private.best_promotion's: highest percent, no stacking, ties to the one that ends soonest (no last day last), then
 * the oldest, then the id; inclusive Tashkent days; switched off, scheduled, ended and code promotions never apply.
 */

type Case = { base: number; markup: number; pct: number; regular: number; price: number };
const cases = JSON.parse(readFileSync(resolve("supabase/local-test/promotion_prices.json"), "utf8")) as Case[];

test("pricePerDay gives the database's price for every shared case", () => {
  expect(cases.length).toBeGreaterThanOrEqual(10);
  for (const c of cases) {
    expect(pricePerDay(c.base, c.markup), `regular ${JSON.stringify(c)}`).toBe(c.regular);
    expect(pricePerDay(c.base, c.markup, c.pct), `price ${JSON.stringify(c)}`).toBe(c.price);
  }
});

const TODAY = "2026-12-14";
let serial = 0;
function promo(extra: Partial<Promotion>): Promotion {
  serial += 1;
  return {
    id: `p${String(serial).padStart(2, "0")}`,
    names: { uz: `A${serial}`, ru: `А${serial}`, en: `A${serial}` },
    percentOff: 10,
    startsOn: "2026-12-01",
    endsOn: null,
    durations: [],
    programIds: [],
    active: true,
    code: null,
    oncePerPhone: false,
    createdAt: `2026-12-01T00:00:${String(serial).padStart(2, "0")}Z`,
    ...extra,
  };
}

const BALANCE = { programId: "balance", days: 2 };

test("the best percent wins and nothing stacks", () => {
  const list = [promo({ percentOff: 10 }), promo({ percentOff: 15 }), promo({ percentOff: 5 })];
  expect(bestPromotion(list, BALANCE, TODAY)?.pct).toBe(15);
  expect(promotionPct(list, "balance", 2, TODAY)).toBe(15);
  expect(promotionPct([], "balance", 2, TODAY)).toBe(0);
});

test("ties go to the one that ends soonest, then the oldest, then the id", () => {
  const open = promo({ percentOff: 20 });
  const later = promo({ percentOff: 20, endsOn: "2026-12-31" });
  const sooner = promo({ percentOff: 20, endsOn: "2026-12-20" });
  expect(bestPromotion([open, later, sooner], BALANCE, TODAY)?.id).toBe(sooner.id);
  expect(bestPromotion([open, later], BALANCE, TODAY)?.id).toBe(later.id);
  const older = promo({ percentOff: 30, createdAt: "2026-11-01T00:00:00Z" });
  const newer = promo({ percentOff: 30, createdAt: "2026-12-10T00:00:00Z" });
  expect(bestPromotion([newer, older], BALANCE, TODAY)?.id).toBe(older.id);
  const a = promo({ id: "a", percentOff: 40, createdAt: "2026-12-01T00:00:00Z" });
  const b = promo({ id: "b", percentOff: 40, createdAt: "2026-12-01T00:00:00Z" });
  expect(bestPromotion([b, a], BALANCE, TODAY)?.id).toBe("a");
});

test("a promotion covers only its programs and lengths (empty: all)", () => {
  const trialOnly = promo({ percentOff: 10, durations: [2] });
  const lightMonth = promo({ percentOff: 25, durations: [30], programIds: ["light"] });
  expect(promotionPct([trialOnly, lightMonth], "balance", 2, TODAY)).toBe(10);
  expect(promotionPct([trialOnly, lightMonth], "balance", 7, TODAY)).toBe(0);
  expect(promotionPct([trialOnly, lightMonth], "balance", 30, TODAY)).toBe(0);
  expect(promotionPct([trialOnly, lightMonth], "light", 30, TODAY)).toBe(25);
});

test("days are inclusive Tashkent days; off, scheduled, ended and code promotions never apply", () => {
  const startsToday = promo({ startsOn: TODAY });
  const endsToday = promo({ endsOn: TODAY });
  expect(promotionRunsOn(startsToday, TODAY)).toBe(true);
  expect(promotionRunsOn(endsToday, TODAY)).toBe(true);
  const scheduled = promo({ percentOff: 50, startsOn: "2026-12-15" });
  const ended = promo({ percentOff: 40, endsOn: "2026-12-13" });
  const off = promo({ percentOff: 60, active: false });
  const coded = promo({ percentOff: 70, code: "NEWYEAR" });
  const list = [scheduled, ended, off, coded];
  expect(activePromotions(list, TODAY)).toEqual([]);
  expect(bestPromotion(list, BALANCE, TODAY)).toBeNull();
  // The next day the scheduled one starts.
  expect(bestPromotion(list, BALANCE, "2026-12-15")?.pct).toBe(50);
  expect([scheduled, ended, off, coded, startsToday].map((p) => promotionState(p, TODAY))).toEqual([
    "scheduled",
    "ended",
    "off",
    "running",
    "running",
  ]);
});

test("rows that are not promotions are never applied", () => {
  const row = {
    id: "x",
    name: "Sinov",
    name_ru: "Пробные",
    name_en: "Trial",
    percent_off: 10,
    starts_on: "2026-12-01",
    ends_on: null,
    durations: [2],
    program_ids: [],
    active: true,
    code: null,
    once_per_phone: false,
    created_at: "2026-12-01T00:00:00Z",
  };
  expect(parsePromotion(row)?.percentOff).toBe(10);
  expect(parsePromotion({ ...row, percent_off: 95 })).toBeNull();
  expect(parsePromotion({ ...row, percent_off: 4 })).toBeNull();
  expect(parsePromotion({ ...row, starts_on: "2026-02-30" })).toBeNull();
  expect(parsePromotion({ ...row, durations: [0] })).toBeNull();
  expect(parsePromotion(null)).toBeNull();
});
