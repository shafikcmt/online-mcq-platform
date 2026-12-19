"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { FilterDate } from "@/components/ui/filter-bar";
import { apiFetch } from "@/lib/api/client";
import { formatNumber } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import type {
  SmsBalance,
  UsageByPurpose,
  UsageSummary,
} from "@/types/sms-usage";

import { taka } from "./sms-usage-cells";

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="lift">
      <CardBody className="pt-5">
        <h2 className="text-sm font-medium text-ink-muted">{label}</h2>
        <p className="mt-2 text-[26px] leading-9 font-semibold tracking-tight text-ink tabular-nums">
          {value}
        </p>
        {sub ? <p className="mt-1 text-[13px] text-ink-subtle">{sub}</p> : null}
      </CardBody>
    </Card>
  );
}

/** The live balance is asked for after the page is shown, so a slow gateway never slows it. */
function BalanceCard() {
  const { locale, t } = useI18n();
  const [balance, setBalance] = useState<SmsBalance | "loading" | "error">(
    "loading",
  );
  const load = useCallback(async (refresh: boolean) => {
    setBalance("loading");
    try {
      setBalance(
        await apiFetch<SmsBalance>(
          `/admin/sms/usage/balance/${refresh ? "?refresh=1" : ""}`,
        ),
      );
    } catch {
      setBalance("error");
    }
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);

  const unavailable =
    typeof balance === "object" && !balance.available
      ? balance.reason
      : balance === "error"
        ? "error"
        : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("smsUsage.balance")}</CardTitle>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void load(true)}
          disabled={balance === "loading"}
        >
          <RefreshCw aria-hidden />
          {t("smsUsage.balanceRefresh")}
        </Button>
      </CardHeader>
      <CardBody>
        {balance === "loading" ? (
          <p role="status" className="text-sm text-ink-muted">
            {t("smsUsage.balanceLoading")}
          </p>
        ) : typeof balance === "object" && balance.available ? (
          <p className="text-2xl font-semibold text-ink tabular-nums">
            {taka(balance.balance, locale)}
          </p>
        ) : (
          <p className="text-sm text-ink-muted">
            {t(`smsUsage.balanceReason.${unavailable}` as MessageKey)}{" "}
            {unavailable === "not_configured" ||
            unavailable === "unexpected_response" ? (
              <Link
                href="/sms"
                className="font-medium text-brand-700 hover:underline"
              >
                {t("smsUsage.gatewayLink")}
              </Link>
            ) : null}
          </p>
        )}
      </CardBody>
    </Card>
  );
}

/** Summary tab: totals, success vs failed, by purpose, the cost of registration OTPs and the
 * live balance, for this month or a chosen period (days in the platform's time zone). */
export function SummaryView({ summary }: { summary: UsageSummary }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [from, setFrom] = useState(summary.period.from);
  const [to, setTo] = useState(summary.period.to);
  const n = (value: number) => formatNumber(value, locale);
  const valid = Boolean(from && to && from <= to);

  function apply(event: FormEvent) {
    event.preventDefault();
    if (valid) router.push(`/sms-usage?from=${from}&to=${to}`);
  }

  const columns: Column<UsageByPurpose>[] = [
    {
      key: "purpose",
      header: t("smsUsage.colPurpose"),
      hideOnMobile: true,
      cell: (row) => t(`smsUsage.purpose.${row.purpose}` as MessageKey),
    },
    {
      key: "sms",
      header: t("smsUsage.colSms"),
      cell: (row) => <span className="tabular-nums">{n(row.sms)}</span>,
    },
    {
      key: "parts",
      header: t("smsUsage.colParts"),
      cell: (row) => <span className="tabular-nums">{n(row.parts)}</span>,
    },
    {
      key: "failed",
      header: t("smsUsage.colFailed"),
      cell: (row) => <span className="tabular-nums">{n(row.failed)}</span>,
    },
    {
      key: "cost",
      header: t("smsUsage.colCost"),
      cell: (row) => (
        <span className="tabular-nums">{taka(row.cost, locale)}</span>
      ),
    },
  ];
  const { totals, registration } = summary;

  return (
    <div className="space-y-6">
      <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
        <FilterDate
          id="usage-from"
          label={t("smsUsage.from")}
          value={from}
          onChange={setFrom}
          max={to || undefined}
          className="w-40"
        />
        <FilterDate
          id="usage-to"
          label={t("smsUsage.to")}
          value={to}
          onChange={setTo}
          min={from || undefined}
          className="w-40"
        />
        <Button type="submit" disabled={!valid}>
          {t("smsUsage.apply")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.push("/sms-usage")}
        >
          {t("smsUsage.thisMonth")}
        </Button>
      </form>
      <p className="-mt-3 text-[13px] text-ink-subtle">
        {t("smsUsage.periodShown", {
          from: summary.period.from,
          to: summary.period.to,
          zone: summary.time_zone,
        })}{" "}
        · {t("smsUsage.rateNow", { rate: taka(summary.rate_per_part, locale) })}
      </p>

      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("smsUsage.totalSms")} value={n(totals.sms)} />
        <Stat
          label={t("smsUsage.totalParts")}
          value={n(totals.parts)}
          sub={t("smsUsage.billedParts", { n: n(totals.billed_parts) })}
        />
        <Stat
          label={t("smsUsage.totalCost")}
          value={taka(totals.cost, locale)}
          sub={t("smsUsage.costNote")}
        />
        <Stat
          label={t("smsUsage.successFailed")}
          value={`${n(totals.success)} / ${n(totals.failed)}`}
          sub={`${t("smsUsage.successCount", { n: n(totals.success) })} · ${t("smsUsage.failedCount", { n: n(totals.failed) })}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("smsUsage.registration")}</CardTitle>
          </CardHeader>
          <CardBody>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">
                {t("smsUsage.usersRegistered")}
              </dt>
              <dd className="font-semibold tabular-nums">
                {n(registration.users_registered)}
              </dd>
              <dt className="text-ink-muted">{t("smsUsage.otpSms")}</dt>
              <dd className="font-semibold tabular-nums">
                {n(registration.otp_sms)}
              </dd>
              <dt className="text-ink-muted">{t("smsUsage.otpCost")}</dt>
              <dd className="font-semibold tabular-nums">
                {taka(registration.otp_cost, locale)}
              </dd>
              <dt className="text-ink-muted">{t("smsUsage.costPerUser")}</dt>
              <dd className="font-semibold tabular-nums">
                {registration.users_registered
                  ? taka(registration.cost_per_user, locale)
                  : "—"}
              </dd>
            </dl>
            <p className="mt-3 text-xs text-ink-subtle">
              {t("smsUsage.usersRegisteredHint")}
            </p>
          </CardBody>
        </Card>
        <BalanceCard />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("smsUsage.byPurpose")}</CardTitle>
        </CardHeader>
        <CardBody className="px-0 pb-0">
          <DataTable
            caption={t("smsUsage.byPurpose")}
            rows={summary.by_purpose}
            rowKey={(row) => row.purpose}
            columns={columns}
            mobileTitle={(row) =>
              t(`smsUsage.purpose.${row.purpose}` as MessageKey)
            }
          />
        </CardBody>
      </Card>
    </div>
  );
}
