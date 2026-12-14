import { CalendarDays, UtensilsCrossed } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { htmlLang } from "@/i18n/config";
import { requireStaff } from "@/lib/admin/auth";
import { foldSearchText } from "@/lib/admin/dish-status";
import { daySlots, type BoardProgram, type BoardRow, type BoardSkip } from "@/lib/admin/menu-board";
import { listDishes, listMenuSkips, listPrograms, listWholeMenu, type MenuCell, type MenuSkip } from "@/lib/admin/queries";
import { localized } from "@/lib/data/localized";
import { CYCLE_DAYS, SLOTS, type Dish, type Program, type Slot } from "@/lib/data/types";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { Panel } from "../../kit/Panel";
import { DayBoard } from "./DayBoard";
import type { PickerDish } from "./DishPicker";
import { MenuWorkspace, type PickerProps } from "./MenuWorkspace";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).menu.title };
}

/**
 * The menu day board (docs/plans/menu-day-board.md, slice 1): `/menu?day=5`, day 1 by default. The programs, the
 * dishes and the whole menu (every level, 30 days) are read once; the board gets the day's rows and, per dish, the
 * cycle days it is on. `?variant=` of older links is ignored.
 */
export default async function MenuAdminPage({ searchParams }: PageProps<"/admin/menu">) {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const query = await searchParams;
  const raw = query.day;
  const requestedDay = Number(Array.isArray(raw) ? raw[0] : raw);
  const day = Number.isInteger(requestedDay) && requestedDay >= 1 && requestedDay <= CYCLE_DAYS ? requestedDay : 1;

  let programs: Program[];
  let dishes: Dish[];
  let menu: MenuCell[];
  let skips: MenuSkip[];
  try {
    [programs, dishes, menu, skips] = await Promise.all([
      listPrograms(supabase),
      listDishes(supabase),
      listWholeMenu(supabase),
      listMenuSkips(supabase),
    ]);
  } catch (error) {
    console.error("menu board read failed", error instanceof Error ? error.message : error);
    return <LoadFailed message={t.menu.loadFailed} retry={t.common.retry} href={`/menu?day=${day}`} />;
  }

  const board: BoardProgram[] = programs
    .filter((program) => program.variants.length > 0)
    .map((program) => ({
      id: program.id,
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
  for (const item of menu) {
    if (!levelIds.has(item.variant_id) || item.cycle_day < 1 || item.cycle_day > CYCLE_DAYS) continue;
    if (!(SLOTS as readonly string[]).includes(item.slot)) continue;
    const key = `${item.variant_id}|${item.cycle_day}`;
    present.set(key, [...(present.get(key) ?? []), item.slot]);
    const days = daysOfDish.get(item.dish_id) ?? new Set<number>();
    days.add(item.cycle_day);
    daysOfDish.set(item.dish_id, days);
  }
  const skipped = new Map<string, Slot[]>(); // "level|day" → the meals it skips
  for (const skip of skips) {
    const key = `${skip.variant_id}|${skip.cycle_day}`;
    skipped.set(key, [...(skipped.get(key) ?? []), skip.slot]);
  }
  const filledByDay: number[] = [];
  const neededByDay: number[] = [];
  for (let d = 1; d <= CYCLE_DAYS; d++) {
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
  const picker: PickerProps = { day, filledByDay, neededByDay, locale: staff.locale };

  // The picker's dishes in the reader's language, the second language under the name, every name searchable.
  const second = staff.locale === "ru" ? "uz" : "ru";
  const collator = new Intl.Collator(htmlLang[staff.locale]);
  const pickerDishes: PickerDish[] = dishes
    .map((d) => {
      const name = localized(d, "name", staff.locale);
      const alt = localized(d, "name", second);
      const names = Object.entries(d)
        .filter(([key, value]) => key.startsWith("name_") && typeof value === "string")
        .map(([, value]) => value as string);
      return {
        id: d.id,
        name,
        alt: alt && foldSearchText(alt) !== foldSearchText(name) ? alt : "",
        search: foldSearchText([name, ...names].join(" ")),
        kcal: Number(d.kcal_100),
        protein: Number(d.protein_100),
        fat: Number(d.fat_100),
        carbs: Number(d.carbs_100),
        weight: d.default_weight_g,
        active: d.active && !d.archived_at,
        days: [...(daysOfDish.get(d.id) ?? [])].sort((a, b) => a - b),
      };
    })
    .sort((a, b) => collator.compare(a.name, b.name));

  const saved: BoardRow[] = menu
    .filter((item) => item.cycle_day === day && levelIds.has(item.variant_id))
    .map((item) => ({ variant_id: item.variant_id, slot: item.slot, dish_id: item.dish_id, weight_g: item.weight_g }));
  const savedSkips: BoardSkip[] = skips
    .filter((skip) => skip.cycle_day === day && levelIds.has(skip.variant_id))
    .map((skip) => ({ variant_id: skip.variant_id, slot: skip.slot }));

  return (
    <div className="adm-page">
      <PageIntro>{t.menu.lead(CYCLE_DAYS)}</PageIntro>

      {/* The day grid lives in the workspace, outside the keyed board, so a day switch keeps it (and focus). */}
      <MenuWorkspace picker={picker}>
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
            locale={staff.locale}
            programs={board}
            dishes={pickerDishes}
            saved={saved}
            savedSkips={savedSkips}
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
