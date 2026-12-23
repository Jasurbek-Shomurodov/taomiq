import type { Metadata } from "next";
import { ArrowRight } from "@/components/icons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary } from "@/i18n";
import { isLocale } from "@/i18n/config";
import { IntroAnswer } from "@/components/IntroAnswer";
import { JsonLd } from "@/components/JsonLd";
import { PageTransition } from "@/components/PageTransition";
import { ProgramLinks } from "@/components/ProgramLinks";
import { getOrderSettings, getPrograms, type OrderSettings } from "@/lib/data/catalog";
import { lowestPricePerDay, type Program } from "@/lib/data/types";
import { directAnswer } from "@/lib/direct-answer";
import { DEFAULT_CUTOFF_HOUR, DEFAULT_DELIVERY_WINDOWS } from "@/lib/order/rules";
import { pageMetadata } from "@/lib/seo";
import { contacts } from "@/lib/contacts";
import { breadcrumbList } from "@/lib/structured-data";

export async function generateMetadata({ params }: PageProps<"/[locale]/delivery">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return pageMetadata({
    locale,
    path: "/delivery",
    title: t.delivery.metaTitle,
    description: t.delivery.metaDescription,
  });
}

export default async function DeliveryPage({ params }: PageProps<"/[locale]/delivery">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  // Windows and cutoff are data (settings table). If they cannot be read, show the defaults the order form also uses.
  let settings: Pick<OrderSettings, "deliveryWindows" | "cutoffHour">;
  try {
    settings = await getOrderSettings();
  } catch (error) {
    console.error("delivery page: settings unavailable", error);
    settings = { deliveryWindows: DEFAULT_DELIVERY_WINDOWS, cutoffHour: DEFAULT_CUTOFF_HOUR };
  }

  const facts = [
    { title: t.delivery.areaTitle, text: t.delivery.areaText },
    { title: t.delivery.cutoffTitle, text: t.delivery.cutoffText.replace("{hour}", String(settings.cutoffHour)) },
    { title: t.delivery.priceTitle, text: t.delivery.priceText },
  ];

  // Links to the program pages. The delivery facts still render without them.
  let programs: Program[] = [];
  try {
    programs = await getPrograms();
  } catch (error) {
    console.error("delivery page: catalogue unavailable", error);
  }

  return (
    <PageTransition>
      <JsonLd data={breadcrumbList(locale, [{ name: t.delivery.title, path: "/delivery" }])} />
      <section>
        {/* No padding below: the next block brings its own, so there is one gap under the lead, not two. */}
        <div className="container-page pt-12 md:pt-16">
          <p className="label">TAOMIQ</p>
          <h1 className="mt-3 display-xl">{t.delivery.title}</h1>
          <IntroAnswer
            text={directAnswer(t.answer, t.answer.delivery, { brand: "TAOMIQ" }, lowestPricePerDay(programs))}
            more={t.answer.more}
            less={t.answer.less}
            className="mt-3 max-w-2xl text-lg text-muted-foreground"
          />
        </div>
      </section>

      <section className="container-page grid gap-10 py-14 md:grid-cols-2 md:py-16">
        {/* When: the windows come from the settings table */}
        <div className="border-t-2 border-foreground pt-5 md:row-span-3">
          <h2 className="display-md text-foreground">{t.delivery.windowsTitle}</h2>
          <p className="mt-3 leading-relaxed text-muted-foreground">{t.delivery.windowsText}</p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {settings.deliveryWindows.map((window) => (
              <li
                key={window}
                className="rounded-(--radius-control) border border-border bg-card px-4 py-2.5 font-semibold text-foreground shadow-(--shadow-card) tabular-nums"
              >
                {window}
              </li>
            ))}
          </ul>
        </div>

        {facts.map((fact) => (
          <div key={fact.title} className="border-t-2 border-foreground pt-5">
            <h2 className="display-md text-foreground">{fact.title}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">{fact.text}</p>
          </div>
        ))}
      </section>

      <section className="bg-secondary py-14 md:py-16">
        <div className="container-page">
          <h2 className="display-lg text-foreground">{t.delivery.handoverTitle}</h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {t.delivery.steps.map((step, index) => (
              <li key={step.title} className="border-t-2 border-foreground pt-5">
                <p className="label tabular">0{index + 1}</p>
                <h3 className="mt-3 text-xl font-bold tracking-tight text-foreground">{step.title}</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <ProgramLinks programs={programs} locale={locale} t={t} />

      <section className="bg-secondary py-14 md:py-16">
        <div className="container-page text-center">
          <h2 className="display-lg text-foreground">{t.cta.title}</h2>
          <p className="mx-auto mt-4 max-w-xl text-muted-foreground">{t.delivery.questions}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href={`/${locale}/order`} className="btn btn-primary">
              {t.nav.cta}
              <ArrowRight aria-hidden className="cta-arrow" />
            </Link>
            <a href={contacts.telegram.url} className="btn btn-secondary" rel="noopener">{t.cta.telegram}</a>
          </div>
        </div>
      </section>
    </PageTransition>
  );
}
