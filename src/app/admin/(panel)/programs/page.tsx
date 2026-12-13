import { Layers } from "lucide-react";
import type { Metadata } from "next";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOwner, requireStaff } from "@/lib/admin/auth";
import { listDurations, listPrograms } from "@/lib/admin/queries";
import { loadRationCosts } from "@/lib/admin/tech-card-queries";
import type { Duration, Program } from "@/lib/data/types";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { Panel } from "../../kit/Panel";
import { DurationsForm, ProgramForm, type LevelCost } from "./Forms";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).programs.title };
}

/** Programs and prices (owner only): one flush panel per program, then the durations, each saved on its own. */
export default async function ProgramsAdminPage() {
  const { supabase, staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale);

  let programs: Program[];
  let durations: Duration[];
  try {
    [programs, durations] = await Promise.all([listPrograms(supabase), listDurations(supabase)]);
  } catch (error) {
    console.error("programs failed", error instanceof Error ? error.message : error);
    return (
      <div className="adm-page adm-page-form">
        <Notice tone="negative" retry={{ href: "/programs", label: t.common.retry }}>
          {t.programs.loadFailed}
        </Notice>
      </div>
    );
  }

  // What a day of each calorie level really costs, beside its price: the same figures as Finance's ration cost panel
  // (public.ration_costs: the 30-day menu, the tech cards, today's usual ingredient prices). A failed read leaves the
  // prices editable and says so; it never blocks the page.
  let costs: Record<string, LevelCost> | null = null;
  try {
    costs = Object.fromEntries(
      (await loadRationCosts(supabase)).map((level) => [
        level.variantId,
        {
          avgCost: level.avgCost,
          avgMargin: level.avgMargin,
          avgMarginPct: level.avgMarginPct,
          daysComplete: level.daysComplete,
          daysNotFull: level.daysNotFull,
          daysNoCost: level.daysNoCost,
        },
      ]),
    );
  } catch (error) {
    console.error("programs: ration costs failed", error instanceof Error ? error.message : error);
  }

  return (
    <div className="adm-page adm-page-form">
      <div className="grid w-full gap-5">
        <PageIntro>{t.programs.lead}</PageIntro>
        {programs.length > 0 && (costs ? <p className="adm-caption -mt-2">{t.programs.cost.hint}</p> : <Notice tone="caution">{t.programs.cost.failed}</Notice>)}

        {programs.length === 0 ? (
          <Panel>
            <EmptyState icon={Layers}>{t.programs.empty}</EmptyState>
          </Panel>
        ) : (
          programs.map((program) => <ProgramForm key={program.id} program={program} costs={costs} locale={staff.locale} />)
        )}

        {durations.length === 0 ? (
          <Panel title={t.programs.durations}>
            <p className="adm-muted">{t.programs.noDurations}</p>
          </Panel>
        ) : (
          <DurationsForm durations={durations.map((d) => ({ ...d, markup_pct: Number(d.markup_pct) }))} locale={staff.locale} />
        )}
      </div>
    </div>
  );
}
