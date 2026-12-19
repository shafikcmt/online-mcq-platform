"use client";

import { Download } from "lucide-react";
import { useCallback } from "react";

import { ListRowsLoading } from "@/components/content/list-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { DateTimeText } from "@/components/ui/date-time";
import {
  FilterBar,
  FilterDate,
  FilterSelect,
  SearchInput,
} from "@/components/ui/filter-bar";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { SMS_LOG_LIST } from "@/lib/content-specs";
import { formatNumber } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { activeFilterCount, type ListState } from "@/lib/list-params";
import { useListData } from "@/lib/use-list-data";
import { useListUrl } from "@/lib/use-list-url";
import type { Paginated } from "@/types/content";
import { SMS_PURPOSES, SMS_STATUSES, type SmsLogRow } from "@/types/sms-usage";

import { exportQuery, taka } from "./sms-usage-cells";

/** Log list tab: every SMS attempt, filtered and searched on the server (masked number, the
 * gateway's answer, user ID), with a CSV export of the same filters. The message text and OTP
 * codes are never stored, so they cannot appear here. */
export function LogsView({
  data,
  state: serverState,
}: {
  data: Paginated<SmsLogRow>;
  state: ListState;
}) {
  const { locale, t } = useI18n();
  const {
    state,
    key: urlKey,
    update,
    pending: navigating,
  } = useListUrl(SMS_LOG_LIST);
  const goToFirstPage = useCallback(
    () => update({ page: 1 }, { replace: true }),
    [update],
  );
  const { data: list, reloading } = useListData({
    serverData: data,
    serverState,
    urlKey,
    apiPath: "/admin/sms/usage/logs/",
    onPageGone: goToFirstPage,
  });
  const rows = list?.results ?? [];
  const pending = navigating || reloading;
  const filtered = activeFilterCount(state) > 0 || Boolean(state.search);
  const clear = () =>
    update({
      search: "",
      filters: { purpose: "", status: "", date_from: "", date_to: "" },
    });

  const columns: Column<SmsLogRow>[] = [
    {
      key: "time",
      header: t("smsUsage.colTime"),
      sortField: "created_at",
      sortFirst: "desc",
      cell: (row) => <DateTimeText iso={row.created_at} />,
    },
    {
      key: "phone",
      header: t("smsUsage.colPhone"),
      hideOnMobile: true,
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums">
          {row.phone_masked}
        </span>
      ),
    },
    {
      key: "purpose",
      header: t("smsUsage.colPurpose"),
      cell: (row) => t(`smsUsage.purpose.${row.purpose}` as MessageKey),
    },
    {
      key: "status",
      header: t("smsUsage.colStatus"),
      cell: (row) => (
        <StatusBadge
          status={row.status}
          label={t(`smsUsage.status.${row.status}` as MessageKey)}
        />
      ),
    },
    {
      key: "size",
      header: t("smsUsage.colSize"),
      sortField: "parts",
      sortFirst: "desc",
      cell: (row) => (
        <span className="block text-ink-muted">
          {t("smsUsage.size", {
            length: formatNumber(row.message_length, locale),
            parts: row.parts,
            encoding: t(`smsUsage.encoding.${row.encoding}` as MessageKey),
          })}
        </span>
      ),
    },
    {
      key: "cost",
      header: t("smsUsage.colCost"),
      sortField: "cost",
      sortFirst: "desc",
      cell: (row) => (
        <span className="block">
          <span className="block whitespace-nowrap tabular-nums">
            {taka(row.cost, locale)}
          </span>
          <span className="block text-xs text-ink-subtle">
            {t("smsUsage.rateAt", { rate: taka(row.rate_per_part, locale) })}
          </span>
        </span>
      ),
    },
    {
      key: "response",
      header: t("smsUsage.colResponse"),
      className: "min-w-40 max-w-64",
      cell: (row) => (
        <span className="block text-xs break-words text-ink-muted">
          {row.provider_response || "—"}
        </span>
      ),
    },
    {
      key: "user",
      header: t("smsUsage.colUser"),
      cell: (row) => (
        <span className="tabular-nums text-ink-muted">
          {row.user_id ?? "—"}
        </span>
      ),
    },
  ];

  const purposeOptions = [
    { value: "", label: t("smsUsage.all") },
    ...SMS_PURPOSES.map((value) => ({
      value,
      label: t(`smsUsage.purpose.${value}` as MessageKey),
    })),
  ];
  const statusOptions = [
    { value: "", label: t("smsUsage.all") },
    ...SMS_STATUSES.map((value) => ({
      value,
      label: t(`smsUsage.status.${value}` as MessageKey),
    })),
  ];

  return (
    <Card>
      <FilterBar
        search={
          <SearchInput
            id="sms-log-search"
            value={state.search}
            onChange={(search) => update({ search })}
            label={t("smsUsage.searchLabel")}
            placeholder={t("smsUsage.searchPlaceholder")}
          />
        }
        activeCount={activeFilterCount(state)}
        onClear={clear}
        filters={(prefix) => (
          <>
            <FilterSelect
              id={`${prefix}-purpose`}
              label={t("smsUsage.filterPurpose")}
              value={state.filters.purpose ?? ""}
              onChange={(purpose) => update({ filters: { purpose } })}
              options={purposeOptions}
              className="w-44"
            />
            <FilterSelect
              id={`${prefix}-status`}
              label={t("smsUsage.filterStatus")}
              value={state.filters.status ?? ""}
              onChange={(status) => update({ filters: { status } })}
              options={statusOptions}
              className="w-36"
            />
            <FilterDate
              id={`${prefix}-from`}
              label={t("smsUsage.filterFrom")}
              value={state.filters.date_from ?? ""}
              onChange={(date_from) => update({ filters: { date_from } })}
              max={state.filters.date_to || undefined}
              className="w-40"
            />
            <FilterDate
              id={`${prefix}-to`}
              label={t("smsUsage.filterTo")}
              value={state.filters.date_to ?? ""}
              onChange={(date_to) => update({ filters: { date_to } })}
              min={state.filters.date_from || undefined}
              className="w-40"
            />
          </>
        )}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <p className="text-[13px] text-ink-subtle">
          {t("smsUsage.exportHint")}
        </p>
        <Button asChild variant="secondary" size="sm">
          <a
            href={`/api/v1/admin/sms/usage/logs/export/${exportQuery(state)}`}
            download
          >
            <Download aria-hidden />
            {t("smsUsage.exportCsv")}
          </a>
        </Button>
      </div>
      {list === null ? (
        <ListRowsLoading label={t("list.updating")} />
      ) : rows.length ? (
        <DataTable
          caption={t("smsUsage.logCaption")}
          rows={rows}
          rowKey={(row) => row.id}
          columns={columns}
          ordering={state.ordering}
          onSort={(ordering) => update({ ordering })}
          busy={pending}
          mobileTitle={(row) => (
            <span className="tabular-nums">{row.phone_masked}</span>
          )}
        />
      ) : filtered ? (
        <EmptyState title={t("smsUsage.noLogsFiltered")} />
      ) : (
        <EmptyState
          title={t("smsUsage.noLogs")}
          description={t("smsUsage.noLogsHint")}
        />
      )}
      {list && (
        <Pagination
          page={state.page}
          pageSize={state.pageSize}
          count={list.count}
          disabled={pending}
          onPage={(page) => update({ page })}
          onPageSize={(pageSize) => update({ pageSize })}
        />
      )}
    </Card>
  );
}
