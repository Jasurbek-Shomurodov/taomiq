/*
 * Noor's order stages (docs/plans/noor-delivery.md, section 1): the 29 numbers its API returns in `stage`, each with a
 * key (its name in the back office's dictionaries, src/i18n/admin/*.ts → noor.stages) and a coarse group that decides
 * the badge and whether the order can still be cancelled. Pure, so it is checked without a browser or a server
 * (e2e/noor-rules.spec.ts).
 */

export const NOOR_STAGE_GROUPS = ["waiting", "searching", "assigned", "picked_up", "delivered", "cancelled", "failed"] as const;
export type NoorStageGroup = (typeof NOOR_STAGE_GROUPS)[number];

/** Stage 1 is index 0, as Noor's table lists them. */
const STAGES = [
  ["new", "waiting"],
  ["estimating", "waiting"],
  ["ready_for_payment", "waiting"],
  ["scheduled", "waiting"],
  ["performer_lookup", "searching"],
  ["performer_draft", "searching"],
  ["performer_found", "assigned"],
  ["pickup_arrived", "assigned"],
  ["pickup_confirmation", "assigned"],
  ["picked_up", "picked_up"],
  ["delivery_arrived", "picked_up"],
  ["delivery_confirmation", "picked_up"],
  ["pay_waiting", "picked_up"],
  ["delivered", "delivered"],
  ["delivered_finish", "delivered"],
  // The return flow: the food did not reach the customer.
  ["returning", "failed"],
  ["return_arrived", "failed"],
  ["return_confirmation", "failed"],
  ["returned", "failed"],
  ["returned_finish", "failed"],
  ["cancelled_by_taxi", "cancelled"],
  ["cancelled", "cancelled"],
  ["cancelled_with_payment", "cancelled"],
  ["cancelled_items_on_hand", "cancelled"],
  ["failed", "failed"],
  ["estimating_failed", "failed"],
  ["performer_not_found", "failed"],
  ["cancelled_out_of_zone", "cancelled"],
  ["cancelled_out_of_range", "cancelled"],
] as const satisfies readonly (readonly [string, NoorStageGroup])[];

export type NoorStageKey = (typeof STAGES)[number][0];

/** Every stage key, stage 1 first. */
export const NOOR_STAGE_KEYS: readonly NoorStageKey[] = STAGES.map(([key]) => key);

export type NoorStage = { stage: number; key: NoorStageKey; group: NoorStageGroup };

/** A stage number → its key and group; null for a number Noor has not documented (shown as "Stage N"). */
export function noorStage(stage: number | null | undefined): NoorStage | null {
  if (typeof stage !== "number" || !Number.isInteger(stage) || stage < 1 || stage > STAGES.length) return null;
  const [key, group] = STAGES[stage - 1];
  return { stage, key, group };
}

/** Still on its way (or not yet started): a cancel can be asked for. Noor itself decides whether it is accepted. */
export function noorStageOpen(stage: number | null | undefined): boolean {
  const known = noorStage(stage);
  return known !== null && ["waiting", "searching", "assigned", "picked_up"].includes(known.group);
}
