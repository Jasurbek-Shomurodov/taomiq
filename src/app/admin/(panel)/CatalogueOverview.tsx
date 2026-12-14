import { CameraOff, ClipboardList, Eye, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { requireStaff } from "@/lib/admin/auth";
import { dishesHref, matchesDishStatus } from "@/lib/admin/dish-status";
import { isLevelCopy } from "@/lib/admin/level-copies";
import { listDishes, listPrograms, menuCounts, readMenuCycle } from "@/lib/admin/queries";
import { EmptyState } from "../kit/EmptyState";
import { Notice } from "../kit/Notice";
import { Panel } from "../kit/Panel";
import { StatTile } from "../kit/StatTile";

/** A read that fails on its own: logged, and null to the page, which prints "—" and a notice for it. */
async function settle<T>(what: string, read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    console.error(`overview: ${what} failed`, error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * What every staff member sees: the dish tiles (each opens the dishes list with the matching ?status= filter, so the
 * tile's number is the list's length; the figures roll into place: docs/plans/warm-wide-motion.md, slice 9) and the
 * menu readiness per calorie level over the cycle's days (settings.cycle_days). The two fail independently; a figure
 * that could not be read is "—", never a made-up 0.
 */
export async function CatalogueOverview({ locale }: { locale: Locale }) {
  const { supabase } = await requireStaff();
  const t = getAdminDictionary(locale);
  const [dishes, programs, menu] = await Promise.all([
    // A calorie level's recipe copy is not a dish of the catalogue (the dishes list leaves it out too).
    settle("dishes", listDishes(supabase).then((all) => all.filter((dish) => !isLevelCopy(dish)))),
    settle("programs", listPrograms(supabase)),
    // The days 1..length of the menu cycle: a day kept past it (a shortened cycle) is not counted.
    settle(
      "menu counts",
      readMenuCycle(supabase).then(async ({ days }) => ({ days, counts: await menuCounts(supabase, days) })),
    ),
  ]);
  const counts = menu?.counts ?? null;
  const cycleDays = menu?.days ?? 0;

  const count = (filter: Parameters<typeof matchesDishStatus>[1]) =>
    dishes ? dishes.filter((dish) => matchesDishStatus(dish, filter)).length : null;
  const visible = count("visible");
  const hidden = count("hidden");
  const noCard = count("no-card");
  const noPhoto = count("no-photo");
  // Archived dishes are not in the catalogue the tiles count (the dishes list leaves them out of "all" too).
  const all = count(null);
  const retry = { href: "/", label: t.common.retry };
  const variants = programs?.flatMap((program) => program.variants.map((variant) => ({ program, variant }))) ?? [];

  return (
    <>
      {!dishes && (
        <Notice tone="negative" retry={retry}>
          {t.home.dishesFailed}
        </Notice>
      )}
      <div className="adm-stat-grid">
        <StatTile label={t.home.dishes} numeric={{ value: all }} icon={UtensilsCrossed} href={dishesHref()} />
        <StatTile
          label={t.home.visible}
          numeric={{ value: visible }}
          icon={Eye}
          href={dishesHref("visible")}
          footer={hidden ? <span>{t.home.hiddenCount(hidden)}</span> : undefined}
        />
        <StatTile
          label={t.home.unverified}
          numeric={{ value: noCard }}
          icon={ClipboardList}
          href={dishesHref("no-card")}
          tone={(noCard ?? 0) > 0 ? "caution" : "accent"}
        />
        <StatTile
          label={t.home.noPhoto}
          numeric={{ value: noPhoto }}
          icon={CameraOff}
          href={dishesHref("no-photo")}
          tone={(noPhoto ?? 0) > 0 ? "caution" : "accent"}
        />
      </div>

      <Panel flush title={t.home.menuTitle} description={menu ? t.home.menuLead(cycleDays) : undefined}>
        {!programs || !counts ? (
          <div className="p-5">
            <Notice tone="negative" retry={retry}>
              {t.home.menuFailed}
            </Notice>
          </div>
        ) : variants.length === 0 ? (
          <EmptyState icon={UtensilsCrossed}>{t.menu.noVariant}</EmptyState>
        ) : (
          variants.map(({ program, variant }) => {
            const done = counts.get(variant.id)?.days ?? 0;
            return (
              <Link
                key={variant.id}
                href={`/menu?variant=${variant.id}`}
                className="adm-row flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5"
              >
                <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: program.tag_color }} />
                <span className="min-w-[10rem] flex-1 font-semibold sm:max-w-[14rem]">
                  {program.name} / <span className="tabular-nums">{variant.kcal}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="order-last h-2 min-w-full flex-1 overflow-hidden rounded-full bg-adm-surface-muted sm:order-none sm:min-w-0"
                >
                  <span
                    className="adm-fill block h-full rounded-full bg-adm-accent"
                    style={{ width: `${Math.min(done / cycleDays, 1) * 100}%` }}
                  />
                </span>
                <span className="w-16 text-right text-sm tabular-nums text-adm-muted">
                  {done} / {cycleDays}
                </span>
              </Link>
            );
          })
        )}
      </Panel>
    </>
  );
}
