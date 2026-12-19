import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import {
  EmptyNote,
  PackageCard,
  PageIntro,
  SectionHead,
  UnavailableNote,
} from "@/components/cards";
import { publicGet, type Package, type Page } from "@/lib/api";
import { pageHref } from "@/lib/exam-filters";
import { digits } from "@/lib/format";
import { isLang, messages, translator, type Lang } from "@/lib/i18n";
import { groupPackages } from "@/lib/packages";
import { alternates } from "@/lib/site";

export const revalidate = 60;

const anchor = (group: { category: { slug: string } | null }) =>
  group.category ? `cat-${group.category.slug}` : "cat-mixed";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const t = translator(lang);
  return {
    title: t("meta.packagesTitle"),
    description: t("meta.packagesDescription"),
    alternates: alternates(lang, "/packages"),
  };
}

/** Packages: every active package (price, validity, what it includes) and how buying
 * works. A student signs in on this website with the app account and pays on the provider's
 * secure page; the server verifies the payment and activates the package. The app only takes exams. */
export default async function PackagesPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const lang = (await params).lang as Lang;
  const t = translator(lang);
  const how = messages(lang).packagesPage.how;
  const packages = await publicGet<Page<Package>>(
    "packages/?page_size=100",
    lang,
  );
  const groups = packages ? groupPackages(packages.results) : [];

  return (
    <>
      <PageIntro
        title={t("packagesPage.title")}
        body={t("packagesPage.body")}
      />
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <section aria-label={t("packagesPage.title")}>
          {packages === null ? (
            <UnavailableNote text={t("packagesPage.unavailable")} />
          ) : packages.results.length ? (
            <div className="space-y-10">
              {groups.length > 1 ? (
                <nav
                  aria-label={t("package.groupLabel")}
                  className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
                >
                  {groups.map((group) => (
                    <a
                      key={group.category?.slug ?? "mixed"}
                      href={`#${anchor(group)}`}
                      className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold whitespace-nowrap text-ink transition-colors hover:border-brand-600 hover:bg-brand-50"
                    >
                      {group.category?.name ?? t("package.groupMixed")}
                    </a>
                  ))}
                </nav>
              ) : null}
              {groups.map((group) => (
                <div
                  key={group.category?.slug ?? "mixed"}
                  id={anchor(group)}
                  className="scroll-mt-24"
                >
                  {groups.length > 1 ? (
                    <h2 className="mb-4 flex items-center gap-4 text-xl font-bold text-ink after:h-px after:flex-1 after:bg-line">
                      {group.category?.name ?? t("package.groupMixed")}
                    </h2>
                  ) : null}
                  <ul className="stagger grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {group.packages.map((pkg) => (
                      <li key={pkg.slug} className="min-w-0">
                        <PackageCard pkg={pkg} lang={lang} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <EmptyNote text={t("home.packages.empty")} />
          )}
          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[1rem] border border-brand-100 bg-brand-50 p-4 sm:p-5">
            <Link
              href={`/${lang}/account/buy`}
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-brand-600 px-5 font-semibold text-white shadow-sm transition-[background-color,box-shadow,transform] hover:bg-brand-700 hover:shadow-md active:scale-[0.98]"
            >
              {t("packagesPage.buyCta")}
            </Link>
            <Link
              href={pageHref(lang, { access: "paid" })}
              className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
            >
              {t("packagesPage.paidExams")}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </section>

        <section aria-labelledby="how-buy" className="mt-16">
          <SectionHead id="how-buy" title={how.title} />
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {how.steps.map((step, index) => (
              <li
                key={step.title}
                className="lift rounded-[1rem] border border-line bg-surface p-6 shadow-sm"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-brand-600 text-lg font-bold text-white">
                  {digits(index + 1, lang)}
                </span>
                <h3 className="mt-4 font-semibold text-ink">{step.title}</h3>
                <p className="mt-1 text-sm text-ink-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
