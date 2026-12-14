import { CalendarDays, UtensilsCrossed } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { requireStaff } from "@/lib/admin/auth";
import { daySlots, type BoardProgram, type BoardRow, type BoardSkip, type CycleRow, type CycleSkip } from "@/lib/admin/menu-board";
import { listDishes, listMenuSkips, listPrograms, listWholeMenu, readMenuCycle, type MenuCell, type MenuSkip } from "@/lib/admin/queries";
import { tashkentDay } from "@/lib/admin/stats";
import { isCycleDay, SLOTS, type Dish, type MenuCycle, type Program, type Slot } from "@/lib/data/types";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { Panel } from "../../kit/Panel";
import { DayBoard } from "./DayBoard";
import type { PickerDish } from "./DishPicker";
import { MenuWorkspace, type PickerProps } from "./MenuWorkspace";
import { pickerDishesOf } from "./picker-dishes";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).menu.title };
}

/**
 * The menu day board (docs/plans/menu-day-board.md, slice 1): `/menu?day=5`, day 1 by default. The programs, the
 * dishes, the whole menu (every level, every day) and the cycle (settings cycle_anchor and cycle_days,
 * docs/plans/menu-cycle-length.md) are read once; the board gets the day's rows and, per dish, the cycle days it is on.
 * Days kept past the cycle's length (a shortened cycle) are not shown or counted. `?variant=` of older links is ignored; `?program=` picks the program a phone shows first.
 */
export default async function MenuAdminPage({ searchParams }: PageProps<"/admin/menu">) {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const query = await searchParams;
  const raw = query.day;
  const requestedDay = Number(Array.isArray(raw) ? raw[0] : raw);

  let programs: Program[];
  let dishes: Dish[];
  let menu: MenuCell[];
  let skips: MenuSkip[];
  let cycle: MenuCycle;
  try {
    [programs, dishes, menu, skips, cycle] = await Promise.all([
      listPrograms(supabase),
      listDishes(supabase),
      listWholeMenu(supabase),
      listMenuSkips(supabase),
      readMenuCycle(supabase),
    ]);
  } catch (error) {
    console.error("menu board read failed", error instanceof Error ? error.message : error);
    const retry = Number.isInteger(requestedDay) && requestedDay > 0 ? `/menu?day=${requestedDay}` : "/menu";
    return <LoadFailed message={t.menu.loadFailed} retry={t.common.retry} href={retry} />;
  }
  const cycleDays = cycle.days;
  const day = isCycleDay(requestedDay, cycleDays) ? requestedDay : 1;

  const board: BoardProgram[] = programs
    .filter((program) => program.variants.length > 0)
    .map((program) => ({
      id: program.id,
      slug: program.slug,
      name: program.name,
      color: program.tag_color,
      active: program.active,
      levels: program.variants.map((v) => ({ id: v.id, kcal: v.kcal, mealsPerDay: v.meals_per_day })),
    }));
  const levels = board.flatMap((program) => program.levels);

  if (levels.length === 0) {
    return (
      <div className="adm-page">
        <Panel>
          <EmptyState icon={CalendarDays}>{t.menu.noVariant}</EmptyState>
        </Panel>
      </div>
    );
  }

  // The day grid: per cycle day, each level's saved meals out of the meals it needs that day (daySlots: its count, less
  // its skips, plus any meal it has a dish in).
  const levelIds = new Set(levels.map((level) => level.id));
  const present = new Map<string, Slot[]>(); // "level|day" → the meals it has a dish in
  const daysOfDish = new Map<string, Set<number>>();
  const slotsOfDish = new Map<string, Set<Slot>>(); // the meals each dish is served at: the quick search's "this meal"
  // Every day's rows and skips of the board's levels, for copying to other days (docs/plans/menu-editing-ease.md).
  const cycleRows: CycleRow[] = [];
  for (const item of menu) {
    if (!levelIds.has(item.variant_id) || !isCycleDay(item.cycle_day, cycleDays)) continue;
    if (!(SLOTS as readonly string[]).includes(item.slot)) continue;
    const key = `${item.variant_id}|${item.cycle_day}`;
    present.set(key, [...(present.get(key) ?? []), item.slot]);
    const days = daysOfDish.get(item.dish_id) ?? new Set<number>();
    days.add(item.cycle_day);
    daysOfDish.set(item.dish_id, days);
    const slots = slotsOfDish.get(item.dish_id) ?? new Set<Slot>();
    slots.add(item.slot);
    slotsOfDish.set(item.dish_id, slots);
    cycleRows.push({ variant_id: item.variant_id, cycle_day: item.cycle_day, slot: item.slot, dish_id: item.dish_id, weight_g: item.weight_g });
  }
  const cycleSkips: CycleSkip[] = skips
    .filter((skip) => levelIds.has(skip.variant_id) && isCycleDay(skip.cycle_day, cycleDays))
    .map((skip) => ({ variant_id: skip.variant_id, cycle_day: skip.cycle_day, slot: skip.slot }));
  const skipped = new Map<string, Slot[]>(); // "level|day" → the meals it skips
  for (const skip of skips) {
    const key = `${skip.variant_id}|${skip.cycle_day}`;
    skipped.set(key, [...(skipped.get(key) ?? []), skip.slot]);
  }
  const filledByDay: number[] = [];
  const neededByDay: number[] = [];
  for (let d = 1; d <= cycleDays; d++) {
    let filled = 0;
    let needed = 0;
    for (const level of levels) {
      const own = present.get(`${level.id}|${d}`) ?? [];
      filled += own.length;
      needed += daySlots(level.mealsPerDay, own, skipped.get(`${level.id}|${d}`) ?? []).length;
    }
    filledByDay.push(filled);
    neededByDay.push(needed);
  }
  const picker: PickerProps = {
    day,
    cycle: { ...cycle, today: tashkentDay(new Date())!, canEdit: staff.role === "owner" },
    filledByDay,
    neededByDay,
    locale: staff.locale,
  };
  // `?program=` (slug or id; the 30 days' links carry it): the program a phone shows first.
  const rawProgram = Array.isArray(query.program) ? query.program[0] : query.program;
  const shownProgram = board.find((p) => rawProgram !== undefined && (p.slug === rawProgram || p.id === rawProgram))?.id ?? null;

  const pickerDishes: PickerDish[] = pickerDishesOf(dishes, daysOfDish, staff.locale, slotsOfDish);

  const saved: BoardRow[] = menu
    .filter((item) => item.cycle_day === day && levelIds.has(item.variant_id))
    .map((item) => ({ variant_id: item.variant_id, slot: item.slot, dish_id: item.dish_id, weight_g: item.weight_g }));
  const savedSkips: BoardSkip[] = skips
    .filter((skip) => skip.cycle_day === day && levelIds.has(skip.variant_id))
    .map((skip) => ({ variant_id: skip.variant_id, slot: skip.slot }));

  return (
    <div className="adm-page">
      <PageIntro>{t.menu.lead(cycleDays)}</PageIntro>

      {/* The day grid lives in the workspace, outside the keyed board, so a day switch keeps it (and focus). */}
      <MenuWorkspace picker={picker} programs={board.map((p) => ({ id: p.id, slug: p.slug ?? "" }))} program={shownProgram}>
        {dishes.length === 0 ? (
          <Panel>
            <EmptyState icon={UtensilsCrossed}>
              {t.menu.noDishes[0]}
              <Link href="/dishes/new" className="font-semibold text-adm-accent-ink underline underline-offset-4">
                {t.menu.noDishes[1]}
              </Link>
              {t.menu.noDishes[2]}
            </EmptyState>
          </Panel>
        ) : (
          // Remount on a day switch so the board starts from the saved day.
          <DayBoard
            key={day}
            day={day}
            cycleDays={cycleDays}
            locale={staff.locale}
            programs={board}
            dishes={pickerDishes}
            saved={saved}
            savedSkips={savedSkips}
            cycleRows={cycleRows}
            cycleSkips={cycleSkips}
          />
        )}
      </MenuWorkspace>
    </div>
  );
}

function LoadFailed({ message, retry, href }: { message: string; retry: string; href: string }) {
  return (
    <div className="adm-page">
      <Notice tone="negative" retry={{ href, label: retry }}>
        {message}
      </Notice>
    </div>
  );
}
