import { LedgerView } from "@/components/sms-usage/ledger-view";
import { adminList } from "@/lib/api/lists";
import { SMS_RECHARGE_LIST } from "@/lib/content-specs";
import { titleMetadata } from "@/lib/i18n/metadata";
import { parseListParams } from "@/lib/list-params";
import type { RechargeLedger, SmsRecharge } from "@/types/sms-usage";

export const generateMetadata = () => titleMetadata("smsUsage.tabLedger");

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SmsLedgerPage({ searchParams }: { searchParams: SearchParams }) {
  const state = parseListParams(await searchParams, SMS_RECHARGE_LIST);
  const ledger = await adminList<SmsRecharge, RechargeLedger>("/admin/sms/usage/recharges/", state, SMS_RECHARGE_LIST, "/sms-usage/ledger");
  return <LedgerView ledger={ledger} state={state} />;
}
