import { notFound } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOwner } from "@/lib/admin/auth";
import { tashkentToday } from "@/lib/order/days";
import { Notice } from "../../kit/Notice";
import { PromotionForm } from "./PromotionForm";
import { loadPromotion } from "./promotion-data";

/**
 * The promotion form for `/promotions/new` or `/promotions/<id>`, or the failed-load notice with a retry: the body of
 * the full page ([id]/page.tsx) and of the dialog over the list (@modal/(.)[id]/page.tsx). An unknown id is a 404.
 */
export async function PromotionEditor({ id, variant }: { id: string; variant: "page" | "dialog" }) {
  const { staff } = await requireOwner();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const data = await loadPromotion(id);
  if (data.status === "notFound") notFound();
  if (data.status === "failed") {
    const notice = (
      <Notice tone="negative" retry={{ href: `/promotions/${id}`, label: t.common.retry }}>
        {t.promotions.loadFailed}
      </Notice>
    );
    // The dialog's body has no padding at its foot (a form's footer sits there): the notice keeps its own.
    return variant === "dialog" ? <div className="pb-5">{notice}</div> : notice;
  }
  return (
    <PromotionForm
      // The form keeps its fields in state, seeded once: a promotion saved since (the router can show a route it kept
      // before the fresh one arrives) starts the form again from the saved values.
      key={data.promotion ? JSON.stringify(data.promotion) : "new"}
      promotion={data.promotion}
      durations={data.durations.map((d) => ({ days: d.days, trial: d.is_trial }))}
      programs={data.programs.map((p) => ({ id: p.id, name: p.name, active: p.active }))}
      today={tashkentToday()}
      locale={locale}
      variant={variant}
    />
  );
}

/** The heading over the form: the promotion's name in the panel's language, or "New promotion". */
export async function PromotionTitle({ id }: { id: string }) {
  const { staff } = await requireOwner();
  const tp = getAdminDictionary(staff.locale).promotions;
  if (id === "new") return tp.newTitle;
  const data = await loadPromotion(id);
  return data.status === "ok" && data.promotion ? data.promotion.names[staff.locale] : tp.title;
}
