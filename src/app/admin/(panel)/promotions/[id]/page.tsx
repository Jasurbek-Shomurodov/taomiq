import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOwner, requireStaff } from "@/lib/admin/auth";
import { getPromotion } from "@/lib/admin/promotion-queries";
import { listDurations, listPrograms } from "@/lib/admin/queries";
import type { Promotion } from "@/lib/data/promotions";
import type { Duration, Program } from "@/lib/data/types";
import { tashkentToday } from "@/lib/order/days";
import { Notice } from "../../../kit/Notice";
import { TopBarBack, TopBarTitle } from "../../../shell/TopBarSlot";
import { PromotionForm } from "../PromotionForm";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).promotions.title };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `/promotions/new` adds a promotion; `/promotions/<id>` edits one (owner only). */
export default async function PromotionPage({ params }: PageProps<"/admin/promotions/[id]">) {
  const { id } = await params;
  const { supabase, staff } = await requireOwner();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const tp = t.promotions;
  if (id !== "new" && !UUID_RE.test(id)) notFound();
  const today = tashkentToday();

  let data: { promotion: Promotion | null; durations: Duration[]; programs: Program[] } | null = null;
  try {
    const [promotion, durations, programs] = await Promise.all([
      id === "new" ? null : getPromotion(supabase, id),
      listDurations(supabase),
      listPrograms(supabase),
    ]);
    data = { promotion, durations, programs };
  } catch (error) {
    console.error("promotion load failed", error instanceof Error ? error.message : error);
  }
  if (data && id !== "new" && !data.promotion) notFound();

  return (
    <div className="adm-page adm-page-form">
      <TopBarBack href="/promotions" label={tp.back} />
      <TopBarTitle>
        <span className="adm-truncate">{data?.promotion ? data.promotion.names[locale] : tp.newTitle}</span>
      </TopBarTitle>
      {!data ? (
        <Notice tone="negative" retry={{ href: `/promotions/${id}`, label: t.common.retry }}>
          {tp.loadFailed}
        </Notice>
      ) : (
        <PromotionForm
          promotion={data.promotion}
          durations={data.durations.map((d) => ({ days: d.days, trial: d.is_trial }))}
          programs={data.programs.map((p) => ({ id: p.id, name: p.name, active: p.active }))}
          today={today}
          locale={locale}
        />
      )}
    </div>
  );
}
