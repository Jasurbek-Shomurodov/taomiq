import type { AdminDictionary } from "@/i18n/admin";

/**
 * Which page shows an orders row: a request (status "new") at /requests/[id], an order (every other status) at
 * /orders/[id] (docs/plans/requests-and-save-state.md, slice 2).
 */
export type OrderView = "order" | "request";

export function isOrderView(value: string): value is OrderView {
  return value === "order" || value === "request";
}

/**
 * The order page's and the edit form's words for one view. A request's pages share the order's panels, controls and
 * form, so its words are the order's with those that name the order said of a request instead (the dictionary's
 * `requests.words`). Server and client code read it alike.
 */
export function orderWords(
  t: AdminDictionary,
  view: OrderView,
): { order: AdminDictionary["order"]; orderForm: AdminDictionary["orderForm"] } {
  if (view === "order") return { order: t.order, orderForm: t.orderForm };
  const words = t.requests.words;
  return {
    order: { ...t.order, ...words.order, events: { ...t.order.events, ...words.order.events } },
    orderForm: { ...t.orderForm, ...words.orderForm, errors: { ...t.orderForm.errors, ...words.orderForm.errors } },
  };
}
