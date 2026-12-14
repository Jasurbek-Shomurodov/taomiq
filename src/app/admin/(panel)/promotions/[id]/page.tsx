import type { Metadata } from "next";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOwner, requireStaff } from "@/lib/admin/auth";
import { TopBarBack, TopBarTitle } from "../../../shell/TopBarSlot";
import { PromotionEditor, PromotionTitle } from "../PromotionEditor";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).promotions.title };
}

/**
 * `/promotions/new` adds a promotion; `/promotions/<id>` edits one (owner only). This is the full page, for a direct
 * load or a reload of the address; opened from the list, the same form comes up in a dialog over it
 * (../@modal/(.)[id]/page.tsx).
 */
export default async function PromotionPage({ params }: PageProps<"/admin/promotions/[id]">) {
  const { id } = await params;
  const { staff } = await requireOwner();
  const tp = getAdminDictionary(staff.locale).promotions;

  return (
    <div className="adm-page adm-page-form">
      <TopBarBack href="/promotions" label={tp.back} />
      <TopBarTitle>
        <span className="adm-truncate">
          <PromotionTitle id={id} />
        </span>
      </TopBarTitle>
      <PromotionEditor id={id} variant="page" />
    </div>
  );
}
