import { LogsView } from "@/components/sms-usage/logs-view";
import { adminList } from "@/lib/api/lists";
import { SMS_LOG_LIST } from "@/lib/content-specs";
import { titleMetadata } from "@/lib/i18n/metadata";
import { parseListParams } from "@/lib/list-params";
import type { SmsLogRow } from "@/types/sms-usage";

export const generateMetadata = () => titleMetadata("smsUsage.tabLogs");

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SmsLogsPage({ searchParams }: { searchParams: SearchParams }) {
  const state = parseListParams(await searchParams, SMS_LOG_LIST);
  const data = await adminList<SmsLogRow>("/admin/sms/usage/logs/", state, SMS_LOG_LIST, "/sms-usage/logs");
  return <LogsView data={data} state={state} />;
}
