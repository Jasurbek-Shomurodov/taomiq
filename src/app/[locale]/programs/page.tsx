import type { Metadata } from "next";
import { ArrowRight } from "@/components/icons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { IntroAnswer } from "@/components/IntroAnswer";
import { JsonLd } from "@/components/JsonLd";
import { PageTransition } from "@/components/PageTransition";
import { ProgramCards } from "@/components/ProgramCards";
import { getDictionary, type Dictionary } from "@/i18n";
import { formatSum, isLocale, type Locale } from "@/i18n/config";
import { getPrograms } from "@/lib/data/catalog";
import { localized } from "@/lib/data/localized";
import { lowestPricePerDay, type Program } from "@/lib/data/types";
import { brandWith, directAnswer } from "@/lib/direct-answer";
import { pageMetadata } from "@/lib/seo";
import { contacts } from "@/lib/contacts";
import { programList } from "@/lib/structured-data";

export async function generateMetadata({ params }: PageProps<"/[locale]/programs">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return pageMetadata({
    locale,
    path: "/programs",
    title: t.programs.metaTitle,
    description: t.programs.metaDescription,
  });
}

/**
 * Every program on one page: the home page's program cards, then a comparison (calorie levels, meals per day,
 * protein, "from" price per day, who it is for) with a menu and an order link per program, then the quiz and the
 * calculator for visitors who are not sure yet. The header's Programs link comes here.
 */
export default async function ProgramsPage({ params }: PageProps<"/[locale]/programs">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  // The page still renders (heading, quiz, calculator, Telegram) if the catalogue cannot be read.
  let programs: Program[] = [];
  try {
    programs = (await getPrograms()).filter((p) => p.variants.length > 0);
  } catch (error) {
    console.error("programs page: catalogue unavailable", error);
  }

  return (
    <PageTransition>
      {programs.length > 0 && <JsonLd data={programList(programs, locale, t.programs.title)} />}
      <section>
        <div className="container-page py-10 md:py-14">
          <Breadcrumbs locale={locale} t={t} trail={[{ name: t.nav.programs, path: "/programs" }]} />
          <h1 className="hero-enter mt-5 display-xl">{t.programs.title}</h1>
          <IntroAnswer
            text={directAnswer(
              t.answer,
              t.answer.programs,
              { brand: brandWith(t.answer, programs.map((p) => p.name)) },
              lowestPricePerDay(programs),
            )}
            more={t.answer.more}
            less={t.answer.less}
            className="mt-3 max-w-2xl text-lg text-muted-foreground"
          />
        </div>
      </section>

      {programs.length > 0 ? (
        <>
          <section className="bg-secondary py-12 md:py-16">
            <div className="container-page">
              <ProgramCards programs={programs} locale={locale} t={t} className="" headingLevel="h2" />
              <p className="mt-4 text-sm text-muted-foreground">{t.programs.priceNote}</p>
            </div>
          </section>

          <section aria-labelledby="programs-compare" className="container-page py-14 md:py-16">
            <h2 id="programs-compare" className="reveal display-lg text-foreground">
              {t.programs.compareTitle}
            </h2>
            <div className="mt-8">
              <Comparison programs={programs} locale={locale} t={t} />
            </div>
            <p className="mt-4 text-sm text-muted-foreground">{t.programs.priceNote}</p>
          </section>
        </>
      ) : (
        <section className="container-page py-14 text-center md:py-20">
          <p className="mx-auto max-w-xl text-lg text-muted-foreground">{t.order.empty}</p>
          <a href={contacts.telegram.url} className="btn btn-primary mt-6" rel="noopener">
            {t.order.telegram}
          </a>
        </section>
      )}

      {/* Not sure yet: the 1-minute test or the calculator */}
      <section className="bg-secondary py-14 md:py-16">
        <div className="container-page text-center">
          <h2 className="display-lg text-foreground">{t.quiz.teaser}</h2>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
            <Link href={`/${locale}/quiz`} className="btn btn-primary">
              {t.quiz.teaserLink}
              <ArrowRight aria-hidden className="cta-arrow" />
            </Link>
            <Link href={`/${locale}/calculator`} className="btn btn-secondary">
              {t.nav.calculator}
            </Link>
          </div>
        </div>
      </section>
    </PageTransition>
  );
}

/** One program's facts for the comparison, in the order of the rows. */
function facts(program: Program, locale: Locale, t: Dictionary) {
  const meals = program.variants.map((v) => v.meals_per_day);
  const low = Math.min(...meals);
  const high = Math.max(...meals);
  const from = Math.min(...program.variants.map((v) => v.price_per_day));
  const profile = t.programs.profile[program.slug];
  return [
    {
      label: t.programs.levels,
      value: `${program.variants.map((v) => v.kcal).join(" · ")} ${t.programs.kcal}`,
    },
    { label: t.programs.compare.meals, value: low === high ? String(low) : `${low}–${high}` },
    { label: t.programs.compare.protein, value: profile?.protein ?? "—" },
    { label: t.programs.compare.price, value: `${t.hero.from} ${formatSum(from)} ${t.hero.perDay}` },
    { label: t.programs.compare.audience, value: profile?.audience ?? localized(program, "tagline", locale) },
  ];
}

/**
 * The comparison: from md a table with one column per program, on phones one stacked card per program with the
 * same rows. Each program ends with its menu link and the order form with the program chosen.
 */
function Comparison({ programs, locale, t }: { programs: Program[]; locale: Locale; t: Dictionary }) {
  const rows = programs.map((program) => facts(program, locale, t));
  const menuHref = (program: Program) => `/${locale}/menu?program=${program.slug}`;
  const orderHref = (program: Program) => `/${locale}/order?program=${program.slug}`;

  return (
    <>
      {/* Phones: one card per program */}
      <ul className="grid gap-4 md:hidden">
        {programs.map((program, index) => (
          <li key={program.id} className="card p-5">
            <span className="block h-1 w-8 rounded-full" style={{ background: program.tag_color }} aria-hidden />
            <h3 className="mt-3 text-3xl font-bold tracking-tight text-foreground">{program.name}</h3>
            <dl className="mt-4 divide-y divide-border border-y border-border">
              {rows[index].map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="shrink-0 text-sm text-muted-foreground">{row.label}</dt>
                  <dd className="text-right text-sm font-semibold text-foreground tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Link href={menuHref(program)} className="btn btn-secondary min-h-12">
                {t.nav.menu}
              </Link>
              <Link href={orderHref(program)} className="btn btn-primary min-h-12">
                {t.programs.choose}
                <ArrowRight aria-hidden className="cta-arrow size-4" />
              </Link>
            </div>
          </li>
        ))}
      </ul>

      {/* From md: one column per program */}
      <div className="hidden overflow-x-auto card md:block">
        <table className="w-full min-w-[40rem] table-fixed text-left">
          <thead>
            <tr className="border-b border-border">
              <td className="w-48 p-4" />
              {programs.map((program) => (
                <th key={program.id} scope="col" className="p-4 align-bottom">
                  <span className="block h-1 w-8 rounded-full" style={{ background: program.tag_color }} aria-hidden />
                  <Link
                    href={`/${locale}/programs/${program.slug}`}
                    className="link mt-3 inline-block text-3xl font-bold tracking-tight text-foreground"
                  >
                    {program.name}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows[0].map((row, rowIndex) => (
              <tr key={row.label} className="border-b border-border">
                <th scope="row" className="label p-4 align-top text-muted-foreground">
                  {row.label}
                </th>
                {programs.map((program, index) => (
                  <td key={program.id} className="p-4 align-top text-foreground tabular-nums">
                    {rows[index][rowIndex].value}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td className="p-4" />
              {programs.map((program) => (
                <td key={program.id} className="p-4">
                  <div className="flex flex-wrap gap-2">
                    <Link href={orderHref(program)} className="btn btn-primary !px-5 !py-2.5 !text-sm">
                      {t.programs.choose}
                    </Link>
                    <Link href={menuHref(program)} className="btn btn-secondary !px-5 !py-2.5 !text-sm">
                      {t.nav.menu}
                    </Link>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
