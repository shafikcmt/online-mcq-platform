import { SummaryView } from "@/components/sms-usage/summary-view";
import { adminRead } from "@/lib/api/server";
import { titleMetadata } from "@/lib/i18n/metadata";
import { isIsoDate } from "@/lib/list-params";
import type { UsageSummary } from "@/types/sms-usage";

export const generateMetadata = () => titleMetadata("smsUsage.title");

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const day = (value: string | string[] | undefined) => (typeof value === "string" && isIsoDate(value) ? value : null);

/** Summary tab. `?from=&to=` is a custom period; without it, this month so far. */
export default async function SmsUsageSummaryPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const from = day(params.from);
  const to = day(params.to);
  const query = from && to ? `?from=${from}&to=${to}` : "";
  const summary = await adminRead<UsageSummary>(`/admin/sms/usage/summary/${query}`);
  return <SummaryView key={`${summary.period.from}:${summary.period.to}`} summary={summary} />;
}
