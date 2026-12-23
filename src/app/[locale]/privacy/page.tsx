import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageTransition } from "@/components/PageTransition";
import { getDictionary } from "@/i18n";
import { isLocale } from "@/i18n/config";
import { pageMetadata } from "@/lib/seo";
import { contacts } from "@/lib/contacts";

export async function generateMetadata({ params }: PageProps<"/[locale]/privacy">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return pageMetadata({ locale, path: "/privacy", title: t.privacy.title, description: t.privacy.metaDescription });
}

export default async function PrivacyPage({ params }: PageProps<"/[locale]/privacy">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <PageTransition>
      <section>
        {/* No padding below: the text brings its own, so there is one gap under the lead, not two. */}
        <div className="container-page pt-12 md:pt-16">
          <p className="label">TAOMIQ</p>
          {/* 28 px on phones, 24 px under 360: "конфиденциальности" stays whole at both. */}
          <h1 className="mt-3 display-xl max-sm:text-[1.75rem] max-[22.4rem]:text-[1.5rem]">{t.privacy.title}</h1>
          <p className="mt-3 max-w-xl text-muted-foreground">{t.privacy.lead}</p>
        </div>
      </section>

      {/* The reading column starts at the page's left edge, under the title, not centred beside it. */}
      <div className="container-page py-12 md:py-16">
        <article className="max-w-3xl">
          <p className="text-sm text-muted-foreground">{t.privacy.updated}</p>
          {t.privacy.sections.map((section) => (
            <section key={section.title} className="mt-10 border-t border-border pt-6">
              <h2 className="display-md text-foreground">{section.title}</h2>
              <ul className="mt-4 grid gap-3">
                {section.items.map((item) => (
                  <li key={item} className="flex gap-4 leading-relaxed text-foreground">
                    <span className="mt-3 h-px w-5 shrink-0 bg-foreground" aria-hidden />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <a href={contacts.telegram.url} className="btn btn-primary mt-10" rel="noopener">
            {t.privacy.contact}
          </a>
        </article>
      </div>
    </PageTransition>
  );
}
