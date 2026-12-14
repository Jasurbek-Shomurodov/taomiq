"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { tashkentToday } from "@/lib/order/days";
import type { FormState } from "./actions";
import { requireOwner } from "./auth";
import { checkPromotion, hasPromotionErrors, promotionRow, type PromotionErrors } from "./promotion-rules";
import { listDurations, listPrograms } from "./queries";

/*
 * Promotions writes (docs/plans/promotions.md, slice 1; migration 0045), owner only: requireOwner here, and the table's
 * "owner write promotions" policy again. Each write expires the catalogue cache (the site's prices change at once) and
 * tells the search engines the price pages changed, as a change of the durations' markups does. The database audits
 * every write (promotions_audit). Database errors are logged with their code and shown as a sentence in the owner's
 * language, never raw. Placed orders keep their stored price: nothing here touches them.
 */

export type PromotionFormState = { fields?: PromotionErrors; error?: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

/** The site's prices changed: the cached catalogue is expired and the price pages are pinged. */
function pricesChanged() {
  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "durations" });
}

/** Adds (no id) or saves a promotion, then goes back to the list. */
export async function savePromotion(_prev: PromotionFormState, form: FormData): Promise<PromotionFormState> {
  const { supabase, staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale).promotions;
  const id = text(form, "id");
  if (id && !UUID_RE.test(id)) return { error: t.errors.notFound };

  // The lengths and programs that exist now: a ticked one that was removed meanwhile is refused.
  let known: { durations: number[]; programIds: string[] };
  try {
    const [durations, programs] = await Promise.all([listDurations(supabase), listPrograms(supabase)]);
    known = { durations: durations.map((d) => d.days), programIds: programs.map((p) => p.id) };
  } catch (error) {
    console.error("promotions: catalogue read failed", error instanceof Error ? error.message : error);
    return { error: t.errors.failed };
  }

  const input = {
    name: text(form, "name"),
    nameRu: text(form, "name_ru"),
    nameEn: text(form, "name_en"),
    percent: text(form, "percent"),
    startsOn: text(form, "starts_on"),
    endsOn: text(form, "ends_on"),
    durations: form.getAll("durations").map(String),
    programIds: form.getAll("program_ids").map(String),
    active: form.get("active") === "on",
  };
  const fields = checkPromotion(input, tashkentToday(), known);
  if (hasPromotionErrors(fields)) return { fields };
  const row = promotionRow(input);

  const { data, error } = id
    ? await supabase.from("promotions").update(row).eq("id", id).select("id")
    : await supabase.from("promotions").insert(row).select("id");
  if (error) {
    console.error("promotions: save failed", error.code, error.message);
    if (error.code === "42501") return { error: t.errors.denied };
    if (error.code === "23514") return { error: t.errors.invalid };
    return { error: t.errors.failed };
  }
  if (!data?.length) return { error: t.errors.notFound };

  pricesChanged();
  redirect("/promotions");
}

/** The list's switch: turns a promotion on (`active` = "on") or off. */
export async function setPromotionActive(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale).promotions;
  const id = text(form, "id");
  if (!UUID_RE.test(id)) return { error: t.errors.notFound };
  const active = form.get("active") === "on";

  const { data, error } = await supabase.from("promotions").update({ active }).eq("id", id).select("id");
  if (error) {
    console.error("promotions: switch failed", error.code, error.message);
    if (error.code === "42501") return { error: t.errors.denied };
    return { error: t.errors.failed };
  }
  if (!data?.length) return { error: t.errors.notFound };

  pricesChanged();
  refresh();
  return { ok: active ? t.switchedOn : t.switchedOff };
}
