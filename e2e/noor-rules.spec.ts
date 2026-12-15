import {
  EMPTY_NOOR_POINT,
  NOOR_HOT_FOOD_TYPE,
  buildNoorOrder,
  checkNoorInput,
  isNoorTestVendorId,
  noorTestVendorId,
  parseNoorEval,
  parseNoorOrder,
  readNoorConfig,
  readNoorInput,
  splitLatLng,
  tashkentToUtcIso,
  type NoorFormInput,
} from "../src/lib/delivery/noor-rules";
import { NOOR_STAGE_GROUPS, NOOR_STAGE_KEYS, noorStage, noorStageOpen } from "../src/lib/delivery/noor-stages";
import { expect, test } from "./fixtures";

/**
 * The Noor test sender's rules (docs/plans/noor-delivery.md, slice 1a), without a browser and without Noor: which
 * environment counts as connected, the Tashkent → UTC move, the checks on the form, the order body (one pickup, one
 * drop with one hot-food ration, already paid, our test id), the reading of Noor's wrapped answers, and the stages.
 */

// 15 Dec 2026, 23:05:01 in Tashkent.
const NOW = new Date("2026-12-15T18:05:01Z");

const fields = (extra: Partial<NoorFormInput>): Omit<NoorFormInput, "vendorId"> & { vendorId?: string } => ({
  pickup: { name: "Oshxona", phone: "90 123 45 67", address: "Toshkent, Chilonzor 1", lat: "41.285", lng: "69.204", comment: "" },
  destination: {
    name: "Mijoz",
    phone: "+998 93 765-43-21",
    address: "Toshkent, Yunusobod 5",
    lat: "41.364",
    lng: "69.289",
    comment: "3-qavat",
  },
  orderNumber: "1042",
  when: "at",
  day: "2026-12-16",
  time: "09:00",
  payment: "BALANCE",
  ...extra,
});

/** The form, with the vendor id the browser would make for its order number unless the test gives one. */
const form = (extra: Partial<NoorFormInput> = {}): NoorFormInput => {
  const base = fields(extra);
  const number = /^\d+$/.test(base.orderNumber) ? Number(base.orderNumber) : null;
  return { vendorId: noorTestVendorId(number, NOW), ...base };
};

test("connection: a token and an https base on noor.uz; tback is the test server", () => {
  expect(readNoorConfig("tok", "https://tback.noor.uz/api/v1")).toEqual({ base: "https://tback.noor.uz/api/v1", server: "test" });
  expect(readNoorConfig("tok", "https://back.noor.uz/api/v1/")).toEqual({ base: "https://back.noor.uz/api/v1", server: "production" });
  expect(readNoorConfig("", "https://tback.noor.uz/api/v1")).toBeNull();
  expect(readNoorConfig("  ", "https://tback.noor.uz/api/v1")).toBeNull();
  expect(readNoorConfig(undefined, undefined)).toBeNull();
  expect(readNoorConfig("tok", "")).toBeNull();
  expect(readNoorConfig("tok", "http://tback.noor.uz/api/v1"), "plain http").toBeNull();
  expect(readNoorConfig("tok", "https://noor.uz.evil.com/api/v1"), "another host").toBeNull();
  expect(readNoorConfig("tok", "https://evilnoor.uz/api/v1"), "a look-alike host").toBeNull();
  expect(readNoorConfig("tok", "https://user:pass@tback.noor.uz/api/v1"), "credentials in the URL").toBeNull();
  expect(readNoorConfig("tok", "https://tback.noor.uz:8443/api/v1"), "a port").toBeNull();
  expect(readNoorConfig("tok", "not a url")).toBeNull();
});

test("Tashkent wall-clock time is UTC+5", () => {
  expect(tashkentToUtcIso("2026-12-16", "09:00")).toBe("2026-12-16T04:00:00Z");
  expect(tashkentToUtcIso("2026-12-16", "08:00")).toBe("2026-12-16T03:00:00Z");
  // Before 05:00 in Tashkent it is still the day before in UTC.
  expect(tashkentToUtcIso("2026-12-16", "02:30")).toBe("2026-12-15T21:30:00Z");
  expect(tashkentToUtcIso("2027-01-01", "00:00")).toBe("2026-12-31T19:00:00Z");
  expect(tashkentToUtcIso("2026-02-30", "09:00")).toBeNull();
  expect(tashkentToUtcIso("2026-12-16", "24:00")).toBeNull();
  expect(tashkentToUtcIso("2026-12-16", "9:00")).toBeNull();
  expect(tashkentToUtcIso("", "")).toBeNull();
});

test("the form: required fields, phones, Tashkent points, payment and a future time", () => {
  const ok = checkNoorInput(form(), NOW);
  expect(ok.errors).toEqual({});
  expect(ok.value?.pickup.phone).toBe("+998901234567");
  expect(ok.value?.destination.phone).toBe("+998937654321");
  expect(ok.value?.orderNumber).toBe(1042);
  expect(ok.value?.delivery).toEqual({ type: "DELAYED", time: "2026-12-16T04:00:00Z" });

  const empty = checkNoorInput(readNoorInput({}), NOW);
  expect(empty.value).toBeNull();
  expect(empty.errors).toMatchObject({
    pickup_name: "required",
    pickup_phone: "required",
    pickup_address: "required",
    pickup_point: "required",
    destination_name: "required",
    destination_point: "required",
    payment: "invalid",
  });
  // An empty "readNoorInput" is "now": no time to check.
  expect(empty.errors.when).toBeUndefined();

  const bad = checkNoorInput(
    form({
      pickup: { ...EMPTY_NOOR_POINT, name: "K", phone: "12345", address: "A", lat: "39.65", lng: "66.96" },
      orderNumber: "12a",
      payment: "PAYME",
      time: "08:00",
      day: "2026-12-15",
    }),
    NOW,
  );
  expect(bad.value).toBeNull();
  expect(bad.errors).toMatchObject({ pickup_phone: "phone", pickup_point: "point", order_number: "invalid", payment: "invalid", when: "past" });
  expect(checkNoorInput(form({ day: "2027-03-01" }), NOW).errors.when, "more than 60 days ahead").toBe("invalid");
  expect(checkNoorInput(form({ time: "" }), NOW).errors.when).toBe("required");
  expect(checkNoorInput(form({ destination: { ...form().destination, name: "x".repeat(256) } }), NOW).errors.destination_name).toBe("too_long");

  // "Now" ignores the day and time fields; a typed destination has no order number.
  const now = checkNoorInput(form({ when: "now", day: "", time: "", orderNumber: "" }), NOW);
  expect(now.errors).toEqual({});
  expect(now.value?.delivery).toEqual({ type: "EXPRESS" });
  expect(now.value?.orderNumber).toBeNull();
});

test("the order body: one pickup, one drop with one hot-food ration, paid, our test id", () => {
  const { value } = checkNoorInput(form(), NOW);
  const body = buildNoorOrder(value!);
  expect(body.vendor_order_id).toBe("taomiq-test-1042-20261215180501");
  expect(body.vendor_order_id.length).toBeLessThanOrEqual(255);
  expect(body.payment_type).toBe("BALANCE");
  expect(body.is_integration).toBe(true);
  expect(body.delivery).toEqual({ product_paid: true, send_link: false, door_to_door: true, type: "DELAYED", time: "2026-12-16T04:00:00Z" });
  expect(body.origin).toEqual([
    { location: { lat: 41.285, long: 69.204 }, client: { name: "Oshxona", phone: "+998901234567" }, order: 1, address: "Toshkent, Chilonzor 1" },
  ]);
  expect(body.destination).toEqual([
    {
      location: { lat: 41.364, long: 69.289 },
      client: { name: "Mijoz", phone: "+998937654321" },
      order: 1,
      address: "Toshkent, Yunusobod 5",
      comment: "3-qavat",
      products: { type_id: NOOR_HOT_FOOD_TYPE, items: [{ name: "TaomIQ ratsion", quantity: 1 }] },
    },
  ]);
  expect(NOOR_HOT_FOOD_TYPE).toBe(2);

  const express = buildNoorOrder(checkNoorInput(form({ when: "now", orderNumber: "" }), NOW).value!);
  expect(express.delivery).toEqual({ product_paid: true, send_link: false, door_to_door: true, type: "EXPRESS" });
  expect("time" in express.delivery).toBe(false);
  expect(express.vendor_order_id).toBe("taomiq-test-manual-20261215180501");
  expect(noorTestVendorId(7, new Date("2027-01-02T03:04:05.678Z"))).toBe("taomiq-test-7-20270102030405");
});

test("the vendor id: made once per form, checked on the server against the form's order number", () => {
  expect(isNoorTestVendorId("taomiq-test-1042-20261215180501", 1042)).toBe(true);
  expect(isNoorTestVendorId("taomiq-test-manual-20261215180501", null)).toBe(true);
  expect(isNoorTestVendorId("taomiq-test-1042-20261215180501", 1043), "another order's id").toBe(false);
  expect(isNoorTestVendorId("taomiq-test-manual-20261215180501", 1042), "manual for an order").toBe(false);
  expect(isNoorTestVendorId("taomiq-test-1042-20261215180501", null), "an order's id for a typed destination").toBe(false);
  expect(isNoorTestVendorId("taomiq-test-1042-2026121518050", 1042), "13 digits").toBe(false);
  expect(isNoorTestVendorId("taomiq-1042-20261215180501", 1042), "not a test id").toBe(false);
  expect(isNoorTestVendorId("taomiq-test-01042-20261215180501", 1042), "a leading zero").toBe(false);
  expect(isNoorTestVendorId(" taomiq-test-1042-20261215180501", 1042)).toBe(false);
  expect(isNoorTestVendorId(`taomiq-test-1042-20261215180501${"x".repeat(40)}`, 1042)).toBe(false);
  expect(isNoorTestVendorId("", null)).toBe(false);

  // The form refuses a missing or foreign id; the body carries the form's own id as it is.
  expect(checkNoorInput(form({ vendorId: "" }), NOW).errors).toEqual({ vendor_id: "invalid" });
  expect(checkNoorInput(form({ vendorId: "taomiq-test-7-20261215180501" }), NOW).errors).toEqual({ vendor_id: "invalid" });
  const kept = checkNoorInput(form({ vendorId: "taomiq-test-1042-20261214090000" }), NOW).value!;
  expect(buildNoorOrder(kept).vendor_order_id).toBe("taomiq-test-1042-20261214090000");
});

test("a pasted coordinate pair splits into latitude and longitude", () => {
  expect(splitLatLng("41.311081, 69.240562")).toEqual({ lat: "41.311081", lng: "69.240562" });
  expect(splitLatLng(" 41.311081 69.240562 ")).toEqual({ lat: "41.311081", lng: "69.240562" });
  expect(splitLatLng("41.311081")).toBeNull();
  expect(splitLatLng("abc, def")).toBeNull();
});

test("Noor's answers: wrapped nullable fields become plain values", () => {
  expect(
    parseNoorEval({
      total_delivery_price: 18000,
      order_distance: 7400,
      eta_to_pu: { string: "2026-12-16T03:20:00Z", valid: true },
      eta_to_del: { string: "", valid: false },
      out_of_zone_points: [1, "x", 2],
    }),
  ).toEqual({ price: 18000, distance: 7400, etaPickup: "2026-12-16T03:20:00Z", etaDelivery: null, outOfZone: [1, 2] });
  expect(parseNoorEval(null)).toEqual({ price: null, distance: null, etaPickup: null, etaDelivery: null, outOfZone: [] });

  const order = parseNoorOrder({
    id: 501,
    display_id: 90017,
    stage: 7,
    link: { string: "https://track.noor.uz/abc", valid: true },
    pricing: { total: 18000 },
    courier: { valid: true, value: { first_name: { string: "Ali", valid: true }, last_name: { string: "", valid: false }, phone: { string: "+998901112233", valid: true } } },
    destination: [{ eta: "2026-12-16T03:50:00Z" }],
    delivery: { type: "DELAYED", time: { time: "2026-12-16T03:00:00Z", valid: true } },
    reason: { string: "", valid: false },
  });
  expect(order).toEqual({
    id: 501,
    displayId: 90017,
    stage: 7,
    price: 18000,
    link: "https://track.noor.uz/abc",
    courier: { name: "Ali", phone: "+998901112233" },
    eta: "2026-12-16T03:50:00Z",
    time: "2026-12-16T03:00:00Z",
    type: "DELAYED",
    reason: null,
  });
  // No courier yet, and a link that is not https is not offered as a link.
  const waiting = parseNoorOrder({ id: 502, stage: 5, courier: { valid: false }, link: { string: "javascript:alert(1)", valid: true } });
  expect(waiting?.courier).toBeNull();
  expect(waiting?.link).toBeNull();
  expect(parseNoorOrder({ display_id: 1 }), "no id").toBeNull();
});

test("stages: all 29 named, grouped, and which can still be cancelled", () => {
  expect(NOOR_STAGE_KEYS).toHaveLength(29);
  expect(new Set(NOOR_STAGE_KEYS).size).toBe(29);
  for (let stage = 1; stage <= 29; stage++) expect(NOOR_STAGE_GROUPS).toContain(noorStage(stage)!.group);
  expect(noorStage(1)).toEqual({ stage: 1, key: "new", group: "waiting" });
  expect(noorStage(4)?.group).toBe("waiting");
  expect(noorStage(5)).toEqual({ stage: 5, key: "performer_lookup", group: "searching" });
  expect(noorStage(7)?.group).toBe("assigned");
  expect(noorStage(10)?.group).toBe("picked_up");
  expect(noorStage(14)).toEqual({ stage: 14, key: "delivered", group: "delivered" });
  expect(noorStage(15)?.group).toBe("delivered");
  expect(noorStage(19)?.group).toBe("failed");
  expect(noorStage(22)).toEqual({ stage: 22, key: "cancelled", group: "cancelled" });
  expect(noorStage(27)).toEqual({ stage: 27, key: "performer_not_found", group: "failed" });
  expect(noorStage(29)).toEqual({ stage: 29, key: "cancelled_out_of_range", group: "cancelled" });
  expect(noorStage(0)).toBeNull();
  expect(noorStage(30)).toBeNull();
  expect(noorStage(null)).toBeNull();
  expect(noorStageOpen(5)).toBe(true);
  expect(noorStageOpen(10)).toBe(true);
  expect(noorStageOpen(14)).toBe(false);
  expect(noorStageOpen(22)).toBe(false);
  expect(noorStageOpen(99)).toBe(false);
});
