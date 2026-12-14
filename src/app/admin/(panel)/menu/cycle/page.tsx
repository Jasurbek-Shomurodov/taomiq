import { CalendarCheck, CalendarRange, Layers, Repeat, TriangleAlert, UtensilsCrossed } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { requireStaff } from "@/lib/admin/auth";
import { mainDishOf } from "@/lib/admin/level-copies";
import { buildCycle, cycleHref, nearDays, type BoardProgram, type CycleMeal } from "@/lib/admin/menu-board";
import { listDishes, listMenuSkips, listPrograms, listWholeMenu, readMenuCycle, type MenuCell, type MenuSkip } from "@/lib/admin/queries";
import { localized } from "@/lib/data/localized";
import type { Dish, Program, Slot } from "@/lib/data/types";
import { Badge } from "../../../kit/Badge";
import { ChipLinks } from "../../../kit/ChipLinks";
import { EmptyState } from "../../../kit/EmptyState";
import { Notice } from "../../../kit/Notice";
import { PageIntro } from "../../../kit/PageIntro";
import { Panel } from "../../../kit/Panel";
import { ProgramDot } from "../../../kit/ProgramDot";
import { StatTile } from "../../../kit/StatTile";
import { TopBarTabs } from "../../../shell/TopBarSlot";
import { MenuTabs } from "../MenuTabs";
import { pickerDishesOf } from "../picker-dishes";
import { CycleCell, CycleDayCopy, CycleDayStatus, CycleEditor } from "./CycleEditor";

/**
 * A badge in a narrow column (the day's state, a repeat, "different dishes") wraps inside its pill instead of running
 * over the next column: up to eight meal columns leave about 9 rem each.
 */
const WRAP = "whitespace-normal text-left";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).menu.cycle.title };
}

/**
 * A program's days of the menu cycle (`/menu/cycle?program=slug-or-id`; docs/plans/menu-day-board.md, slice 3; as many
 * rows as the cycle has days, settings.cycle_days: docs/plans/menu-cycle-length.md), the "All days" tab of
 * Kitchen → Menu (docs/plans/menu-board-ux.md, item 9): one row per cycle day, one column per meal with the dish in the
 * reader's language. Each meal is a button: the dish picker, a choice saved for the day at once (CycleEditor.tsx). A meal whose calorie levels hold different
 * dishes carries the board's "different dishes" caution; a dish the program serves again within the repeat rule's days
 * (menu-board.ts repeatWindow: 10, or half a shorter cycle; around the cycle's end too) is marked on both days with
 * the other day. Each day opens the board (`/menu?day=N&program=…`). Without a
 * program, or with an unknown one, the first program is shown. Every staff role may open it, as the board.
 *
 * On a narrow panel the table stacks into a block per day (admin.css, .adm-stack-lg; .adm-stack-xl when a level gets more
 * than five meals, so up to eight meal columns keep room as a table): never a sideways scroller.
 */
export default async function MenuCyclePage({ searchParams }: PageProps<"/admin/menu/cycle">) {
  const { supabase, staff } = await requireStaff();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const c = m.cycle;
  const query = await searchParams;
  const raw = Array.isArray(query.program) ? query.program[0] : query.program;

  // The tabs: the day board with this program on a phone's screen, and these days of the cycle.
  const tabs = (slug: string | undefined, href: string) => (
    <TopBarTabs>
      <MenuTabs locale={locale} current="cycle" dayHref={slug ? `/menu?program=${encodeURIComponent(slug)}` : "/menu"} cycleHref={href} />
    </TopBarTabs>
  );
  const head = tabs(raw, raw ? `/menu/cycle?program=${encodeURIComponent(raw)}` : "/menu/cycle");

  let programs: Program[];
  let dishes: Dish[];
  let menu: MenuCell[];
  let skips: MenuSkip[];
  let cycleDays: number;
  try {
    [programs, dishes, menu, skips, { days: cycleDays }] = await Promise.all([
      listPrograms(supabase),
      listDishes(supabase),
      listWholeMenu(supabase),
      listMenuSkips(supabase),
      readMenuCycle(supabase),
    ]);
  } catch (error) {
    console.error("menu cycle read failed", error instanceof Error ? error.message : error);
    return (
      <div className="adm-page">
        {head}
        <Notice tone="negative" retry={{ href: raw ? `/menu/cycle?program=${encodeURIComponent(raw)}` : "/menu/cycle", label: t.common.retry }}>
          {m.loadFailed}
        </Notice>
      </div>
    );
  }

  if (programs.length === 0) {
    return (
      <div className="adm-page">
        {head}
        <Panel>
          <EmptyState icon={Layers}>{m.noVariant}</EmptyState>
        </Panel>
      </div>
    );
  }

  const program =
    programs.find((p) => raw !== undefined && (p.slug === raw || p.id === raw)) ??
    programs.find((p) => p.variants.length > 0) ??
    programs[0];
  const board: BoardProgram = {
    id: program.id,
    slug: program.slug,
    name: program.name,
    color: program.tag_color,
    active: program.active,
    levels: program.variants.map((v) => ({ id: v.id, kcal: v.kcal, mealsPerDay: v.meals_per_day })),
  };
  // A calorie level's recipe copy (migration 0050) counts as its main dish: one dish per meal, its days, its repeats.
  const mainOf = mainDishOf(dishes);
  const cycle = buildCycle(board, menu, skips, cycleDays, mainOf);
  const slug = program.slug || program.id;
  // For the editor: this program's rows and skips, and the picker's dishes with the days this program serves them.
  const levelIds = new Set(board.levels.map((level) => level.id));
  const programRows = menu
    .filter((row) => levelIds.has(row.variant_id))
    .map((row) => ({ variant_id: row.variant_id, cycle_day: row.cycle_day, slot: row.slot, dish_id: row.dish_id, weight_g: row.weight_g }));
  const programSkips = skips
    .filter((skip) => levelIds.has(skip.variant_id))
    .map((skip) => ({ variant_id: skip.variant_id, cycle_day: skip.cycle_day, slot: skip.slot }));
  // The meals each dish is served at in this program: the quick search lists them first for a meal.
  const slotsOfDish = new Map<string, Set<Slot>>();
  for (const row of programRows) {
    if (row.cycle_day > cycleDays) continue;
    const slots = slotsOfDish.get(row.dish_id) ?? new Set<Slot>();
    slots.add(row.slot);
    slotsOfDish.set(row.dish_id, slots);
  }
  const pickerDishes = pickerDishesOf(
    dishes,
    new Map([...cycle.daysOfDish].map(([id, days]) => [id, new Set(days)])),
    locale,
    slotsOfDish,
  );
  const completeDays = cycle.days.filter((d) => d.needed > 0 && d.filled >= d.needed).length;
  const names = new Map(dishes.map((dish) => [dish.id, localized(dish, "name", locale)]));
  // A dish the catalogue no longer has (the database's keys prevent it): its id, never a blank.
  const dishName = (id: string) => names.get(id) || id;

  /** The mark of a dish the program serves again within the repeat rule's days: the other days. */
  const repeatMark = (id: string, day: number) => {
    const again = nearDays(cycle.daysOfDish.get(mainOf(id)) ?? [], day, cycleDays);
    return (
      again.length > 0 && (
          <Badge tone="caution" icon={<Repeat aria-hidden="true" className="size-3.5" />} className={`tabular-nums ${WRAP}`}>
            {c.repeat(again)}
          </Badge>
      )
    );
  };
  /** A meal cell's accessible name: the program, day and meal, and its dish (none: choose one; mixed: change). */
  const cellLabel = (meal: CycleMeal, day: number, slot: Slot) =>
    c.cellAria(program.name, day, m.slots[slot], meal.kind === "dish" ? dishName(meal.dish) : meal.kind === "mixed" ? m.mixed : null);
  /** One column of a cell: its lines at the right while stacked (beside the meal's name), at the left in the table. */
  // More than five meals (docs/plans/eight-meals.md): the table needs more room before it is a table (76 rem, not 66).
  const wide = cycle.slots.length > 5;
  const column = wide ? "inline-flex flex-col items-end gap-1 @[76rem]:items-start" : "inline-flex flex-col items-end gap-1 @[66rem]:items-start";
  const mealCell = (meal: CycleMeal, day: number) => {
    if (meal.kind === "empty") return <span className="text-adm-muted">—</span>;
    if (meal.kind === "dish") {
      return (
        <span className={column}>
          <span className="[overflow-wrap:anywhere]">{dishName(meal.dish)}</span>
          {repeatMark(meal.dish, day)}
        </span>
      );
    }
    return (
      <span className={column}>
        <Badge tone="caution" icon={<TriangleAlert aria-hidden="true" className="size-3.5" />} className={WRAP}>
          {m.mixed}
        </Badge>
        {meal.levels.map((level) => {
          const kcal = board.levels.find((l) => l.id === level.levelId)?.kcal;
          return (
            <span key={level.levelId} className={column}>
              <span>
                <span className="tabular-nums text-adm-muted">{kcal}:</span>{" "}
                {level.dish ? <span className="[overflow-wrap:anywhere]">{dishName(level.dish)}</span> : "—"}
              </span>
              {level.dish && repeatMark(level.dish, day)}
            </span>
          );
        })}
      </span>
    );
  };

  return (
    <div className="adm-page">
      {tabs(slug, cycleHref(program))}
      <PageIntro>{c.lead}</PageIntro>

      {/* Every program as a chip with its tag colour in the round (docs/plans/warm-wide-motion.md, slice 9); the row
          wraps instead of scrolling, so every program is on the screen. A hidden program says so after its name. */}
      <ChipLinks
        label={c.programsAria}
        wrap
        current="page"
        value={program.id}
        chips={programs.map((p) => ({
          key: p.id,
          label: p.name,
          icon: CalendarRange,
          glyph: <ProgramDot color={p.tag_color} />,
          href: cycleHref(p),
          note: p.active ? undefined : c.hidden,
        }))}
      />

      {board.levels.length === 0 ? (
        <Panel>
          <EmptyState icon={Layers}>{c.noLevels}</EmptyState>
        </Panel>
      ) : (
        <>
          <div className="adm-stat-grid">
            <StatTile
              label={c.complete}
              value={<span className="tabular-nums">{c.completeValue(completeDays, cycleDays)}</span>}
              icon={CalendarCheck}
              tone={completeDays === cycleDays ? "positive" : "caution"}
              footer={c.completeHint}
            />
            <StatTile label={c.dishes} numeric={{ value: cycle.dishes }} icon={UtensilsCrossed} footer={c.dishesHint} />
            {cycle.window > 0 ? (
              <StatTile
                label={c.repeats(cycle.window)}
                numeric={{ value: cycle.repeats }}
                icon={Repeat}
                tone={cycle.repeats > 0 ? "caution" : "positive"}
                footer={c.repeatsHint(cycle.window)}
              />
            ) : (
              <StatTile label={c.repeatsOff} value={c.repeatsOffValue} icon={Repeat} footer={c.repeatsOffHint} />
            )}
          </div>

          <CycleEditor locale={locale} cycleDays={cycleDays} program={board} rows={programRows} skips={programSkips} dishes={pickerDishes}>
          <Panel
            flush
            className="@container"
            title={
              <span className="flex min-w-0 items-center gap-2.5">
                {/* The program's own tag colour, from the database. */}
                <span aria-hidden="true" className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: program.tag_color }} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{program.name}</span>
              </span>
            }
            description={<span className="tabular-nums">{m.levelsLine(board.levels.map((level) => `${level.kcal}`).join(" / "))}</span>}
          >
            <table aria-label={c.tableAria(program.name)} className={`${wide ? "adm-stack-xl" : "adm-stack-lg"} w-full table-fixed text-left text-sm`}>
              <thead className="adm-table-head">
                <tr>
                  <th scope="col" className="w-36 px-4 py-2.5 font-medium">
                    {c.dayColumn}
                  </th>
                  {cycle.slots.map((slot) => (
                    <th key={slot} scope="col" className="px-4 py-2.5 font-medium">
                      {m.slots[slot]}
                    </th>
                  ))}
                </tr>
              </thead>
              {/* The days rise in one after another when the page is painted (not when a save refreshes it). */}
              <tbody className="motion-stagger">
                {cycle.days.map((d) => {
                  const state = d.filled === 0 ? "empty" : d.filled >= d.needed ? "complete" : "partial";
                  return (
                    <tr key={d.day} className="adm-row align-top" data-testid={`cycle-day-${d.day}`}>
                      <th scope="row" data-cell="lead" className="px-4 py-3 font-normal">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/menu?day=${d.day}&program=${encodeURIComponent(slug)}`}
                            title={c.openDay(d.day)}
                            className="adm-btn adm-btn-outline adm-btn-sm tabular-nums"
                          >
                            {m.day(d.day)}
                          </Link>
                          <Badge status tone={state === "complete" ? "positive" : state === "partial" ? "caution" : "neutral"} className={WRAP}>
                            {m.legend[state]}
                          </Badge>
                          <CycleDayCopy day={d.day} label={m.edit.copyDayCycleAria(program.name, d.day)} />
                          <CycleDayStatus day={d.day} locale={locale} />
                        </span>
                      </th>
                      {cycle.slots.map((slot) => (
                        <td
                          key={slot}
                          data-label={m.slots[slot]}
                          // Stacked: the meal's name and its button side by side, the button as tall as the line
                          // (under the name when its dish or badge does not fit beside it).
                          className={`px-4 py-3 before:shrink-0 ${wide ? "@max-[76rem]:flex! @max-[76rem]:flex-wrap" : "@max-[66rem]:flex! @max-[66rem]:flex-wrap"}`}
                        >
                          <CycleCell day={d.day} slot={slot} label={cellLabel(d.meals[slot], d.day, slot)} wide={wide}>
                            {mealCell(d.meals[slot], d.day)}
                          </CycleCell>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
          </CycleEditor>
        </>
      )}
    </div>
  );
}
