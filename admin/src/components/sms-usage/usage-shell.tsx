"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { PageHeader } from "@/components/ui/page-header";
import type { MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const TABS: { href: string; label: MessageKey }[] = [
  { href: "/sms-usage", label: "smsUsage.tabSummary" },
  { href: "/sms-usage/ledger", label: "smsUsage.tabLedger" },
  { href: "/sms-usage/logs", label: "smsUsage.tabLogs" },
];

/** The title and the three tabs of the SMS usage section. Each tab is its own address, so a
 * period, a filter or a page can be bookmarked and Back works. */
export function UsageShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("smsUsage.title")}
        subtitle={t("smsUsage.subtitle")}
      />
      <nav
        aria-label={t("smsUsage.tabs")}
        className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1"
      >
        {TABS.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                active
                  ? "border-brand-600 text-brand-700"
                  : "border-transparent text-ink-muted hover:border-line-strong hover:text-ink",
              )}
            >
              {t(tab.label)}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
