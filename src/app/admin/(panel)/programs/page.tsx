import { Layers } from "lucide-react";
import type { Metadata } from "next";
import { getAdminDictionary } from "@/i18n/admin";
import { requireProgramsPage } from "@/lib/admin/auth";
import { listDurations, listPrograms } from "@/lib/admin/queries";
import { loadRationCosts } from "@/lib/admin/tech-card-queries";
import type { AdminProgram } from "@/lib/admin/queries";
import type { Locale } from "@/i18n/config";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { Panel } from "../../kit/Panel";
import type { Duration } from "@/lib/data/types";
import { DurationsForm, ProgramForm, type LevelCost, type LevelUsage } from "./Forms";
import { ProgramLevels } from "./Levels";

export async function generateMetadata(): Promise<Metadata> {
  const { staff, isOwner, levels } = await requireProgramsPage();
  const t = getAdminDictionary(staff.locale);
  return { title: isOwner ? t.programs.title : levels ? t.levels.navManager : t.programs.durations };
}

/**
 * Programs and prices (owner): one flush panel per program, each saved on its own (the length discounts are on the
 * Promotions tab). The programs are cards in the wide kit (docs/plans/warm-wide-motion.md, slice 9): side by side
 * where the window has room for two (admin.css, .adm-program-grid; each still a form's readable 72 rem at most), one
 * above the other at 1440 and on a phone, rising in one after another when the page is painted. A manager, while
 * the owner lets managers work on calorie levels (docs/plans/calorie-levels.md, slice 2), sees each program's levels: no
 * prices, costs, "On the site", program texts or photo (ManagerPrograms). Every manager sees the length discounts here
 * and edits them (docs/plans/any-length-orders.md, slice 3); the owner has them on the Promotions tab.
 */
export default async function ProgramsAdminPage() {
  const { supabase, staff, isOwner, levels } = await requireProgramsPage();
  const t = getAdminDictionary(staff.locale);
  if (!isOwner) return <ManagerPrograms supabase={supabase} locale={staff.locale} levels={levels} />;

  let programs: AdminProgram[];
  // What refers to each level (live orders, any order, cost history: migration 0046): whether Archive and Delete are
  // offered. A failed read keeps both off and says so; the rest of the page works.
  const usageRead = loadLevelUsage(supabase);
  try {
    programs = await listPrograms(supabase, { archived: true });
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
  // (public.ration_costs: the menu cycle's days, the tech cards, today's usual ingredient prices). A failed read leaves the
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
          cycleDays: level.cycleDays,
        },
      ]),
    );
  } catch (error) {
    console.error("programs: ration costs failed", error instanceof Error ? error.message : error);
  }

  const usage = await usageRead;

  return (
    <div className="adm-page">
      <div className="grid w-full gap-5">
        <PageIntro>{t.programs.lead}</PageIntro>
        {programs.length > 0 && (costs ? <p className="adm-caption -mt-2">{t.programs.cost.hint}</p> : <Notice tone="caution">{t.programs.cost.failed}</Notice>)}
        {programs.length > 0 && !usage && <Notice tone="caution">{t.levels.usageFailed}</Notice>}

        {programs.length === 0 ? (
          <Panel>
            <EmptyState icon={Layers}>{t.programs.empty}</EmptyState>
          </Panel>
        ) : (
          <div className="adm-program-grid motion-stagger">
            {programs.map((program) => (
              <ProgramForm key={program.id} program={program} costs={costs} usage={usage} locale={staff.locale} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type Client = Awaited<ReturnType<typeof requireProgramsPage>>["supabase"];

/**
 * The manager's page: the length discounts (every manager; docs/plans/any-length-orders.md, slice 3), and while the
 * owner lets managers work on calorie levels (`levels`), each program's levels with their actions above them. The
 * program reads only what it shows (name, colour, slug, levels' calories and meals); prices are in the rows the
 * database returns to staff, but never leave the server here.
 */
async function ManagerPrograms({ supabase, locale, levels }: { supabase: Client; locale: Locale; levels: boolean }) {
  const t = getAdminDictionary(locale);
  const durationsRead = listDurations(supabase).then(
    (rows): Duration[] | null => rows,
    (error: unknown) => {
      console.error("programs: durations failed", error instanceof Error ? error.message : error);
      return null;
    },
  );
  const discounts = (durations: Duration[] | null) =>
    durations === null ? (
      <Notice tone="negative" retry={{ href: "/programs", label: t.common.retry }}>
        {t.programs.loadFailed}
      </Notice>
    ) : (
      <div className="grid w-full max-w-[72rem]">
        <DurationsForm durations={durations} locale={locale} />
      </div>
    );

  if (!levels) {
    const durations = await durationsRead;
    return <div className="adm-page">{discounts(durations)}</div>;
  }

  const usageRead = loadLevelUsage(supabase);
  let programs: AdminProgram[];
  try {
    programs = await listPrograms(supabase, { archived: true });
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
  const [usage, durations] = await Promise.all([usageRead, durationsRead]);
  return (
    <div className="adm-page">
      <div className="grid w-full gap-5">
        <PageIntro>{t.levels.managerLead}</PageIntro>
        {programs.length > 0 && !usage && <Notice tone="caution">{t.levels.usageFailed}</Notice>}
        {programs.length === 0 ? (
          <Panel>
            <EmptyState icon={Layers}>{t.programs.empty}</EmptyState>
          </Panel>
        ) : (
          <div className="adm-program-grid motion-stagger">
            {programs.map((program) => (
              <ProgramLevels
                key={program.id}
                program={{
                  id: program.id,
                  slug: program.slug,
                  name: program.name,
                  color: program.tag_color,
                  levels: program.variants.map((variant) => ({
                    id: variant.id,
                    kcal: variant.kcal,
                    meals: variant.meals_per_day,
                    archivedAt: variant.archived_at ?? null,
                    usage: usage ? (usage[variant.id] ?? { live: 0, orders: 0, costDays: 0 }) : null,
                    onSite: variant.active,
                  })),
                }}
                locale={locale}
              />
            ))}
          </div>
        )}
        {discounts(durations)}
      </div>
    </div>
  );
}

/** public.program_level_usage (migration 0046) by level, or null when it could not be read. */
async function loadLevelUsage(supabase: Client): Promise<Record<string, LevelUsage> | null> {
  const { data, error } = await supabase.rpc("program_level_usage");
  if (error || !Array.isArray(data)) {
    console.error("programs: level usage failed", error?.code ?? "no rows");
    return null;
  }
  return Object.fromEntries(
    (data as { variant_id: string; live_orders: number; orders: number; cost_days: number }[]).map((row) => [
      row.variant_id,
      { live: Number(row.live_orders), orders: Number(row.orders), costDays: Number(row.cost_days) },
    ]),
  );
}
