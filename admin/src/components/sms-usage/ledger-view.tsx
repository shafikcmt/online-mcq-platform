"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { RowActions } from "@/components/content/catalog-cells";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Field, FormErrors, Input } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import {
  isValidationError,
  mapFieldErrors,
  type MappedErrors,
} from "@/lib/api/field-errors";
import { SMS_RECHARGE_LIST } from "@/lib/content-specs";
import { useI18n } from "@/lib/i18n/provider";
import type { ListState } from "@/lib/list-params";
import { useListUrl } from "@/lib/use-list-url";
import type { RechargeLedger, SmsRecharge } from "@/types/sms-usage";

import { taka } from "./sms-usage-cells";

const FIELDS = ["amount", "paid_on", "note"];
const NO_ERRORS: MappedErrors = { fields: {}, form: [] };
const today = () => new Date().toISOString().slice(0, 10);

function RechargeDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: SmsRecharge | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const formId = useId();
  const [amount, setAmount] = useState(entry?.amount ?? "");
  const [paidOn, setPaidOn] = useState(entry?.paid_on ?? today());
  const [note, setNote] = useState(entry?.note ?? "");
  const [errors, setErrors] = useState<MappedErrors>(NO_ERRORS);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrors(NO_ERRORS);
    try {
      await apiFetch(
        entry
          ? `/admin/sms/usage/recharges/${entry.id}/`
          : "/admin/sms/usage/recharges/",
        {
          method: entry ? "PATCH" : "POST",
          body: { amount: amount.trim(), paid_on: paidOn, note: note.trim() },
        },
      );
      onSaved();
    } catch (error) {
      setErrors(
        isValidationError(error)
          ? mapFieldErrors(error, (key) => FIELDS.includes(key))
          : { fields: {}, form: [describeError(error, t)] },
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(entry ? "smsUsage.editRecharge" : "smsUsage.addRecharge")}
      size="sm"
      closeDisabled={pending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending}
            aria-busy={pending || undefined}
          >
            {pending ? t("common.saving") : t("smsUsage.save")}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="space-y-4">
        <FormErrors messages={errors.form} />
        <Field
          id={`${formId}-amount`}
          label={t("smsUsage.amount")}
          required
          error={errors.fields.amount}
        >
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="500"
          />
        </Field>
        <Field
          id={`${formId}-date`}
          label={t("smsUsage.paidOn")}
          required
          error={errors.fields.paid_on}
        >
          <Input
            type="date"
            value={paidOn}
            max={today()}
            onChange={(e) => setPaidOn(e.target.value)}
          />
        </Field>
        <Field
          id={`${formId}-note`}
          label={t("smsUsage.note")}
          hint={t("smsUsage.noteHint")}
          error={errors.fields.note}
        >
          <Input
            value={note}
            maxLength={255}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

/** Recharge ledger tab: what was spent on SMS, what was recharged, the balance due, and the
 * list of top-ups an admin recorded (add, correct, delete; every change is audited). */
export function LedgerView({
  ledger,
  state: serverState,
}: {
  ledger: RechargeLedger;
  state: ListState;
}) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const { notify } = useToast();
  const { state, update, pending } = useListUrl(SMS_RECHARGE_LIST);
  const [editing, setEditing] = useState<SmsRecharge | "new" | null>(null);
  const [deleting, setDeleting] = useState<SmsRecharge | null>(null);
  const page = state.page || serverState.page;
  const due = Number(ledger.balance_due);

  async function remove(row: SmsRecharge) {
    await apiFetch(`/admin/sms/usage/recharges/${row.id}/`, {
      method: "DELETE",
    });
    setDeleting(null);
    notify(t("smsUsage.deleted"));
    router.refresh();
  }

  const columns: Column<SmsRecharge>[] = [
    {
      key: "date",
      header: t("smsUsage.colDate"),
      cell: (row) => <span className="whitespace-nowrap">{row.paid_on}</span>,
    },
    {
      key: "amount",
      header: t("smsUsage.colAmount"),
      cell: (row) => (
        <span className="font-medium tabular-nums">
          {taka(row.amount, locale)}
        </span>
      ),
    },
    {
      key: "note",
      header: t("smsUsage.colNote"),
      className: "min-w-40",
      cell: (row) => (
        <span className="break-words text-ink-muted">{row.note || "—"}</span>
      ),
    },
    {
      key: "by",
      header: t("smsUsage.colBy"),
      cell: (row) => (
        <span className="text-ink-muted">{row.recorded_by || "—"}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="stagger grid gap-4 sm:grid-cols-3">
        {[
          {
            label: t("smsUsage.totalSpent"),
            value: ledger.total_spent,
            sub: t("smsUsage.costNote"),
          },
          {
            label: t("smsUsage.totalRecharged"),
            value: ledger.total_recharged,
            sub: undefined,
          },
          {
            label: t("smsUsage.balanceDue"),
            value: ledger.balance_due,
            sub: t("smsUsage.balanceDueHint"),
          },
        ].map((stat) => (
          <Card key={stat.label} className="lift">
            <CardBody className="pt-5">
              <h2 className="text-sm font-medium text-ink-muted">
                {stat.label}
              </h2>
              <p
                className={`mt-2 text-[26px] leading-9 font-semibold tracking-tight tabular-nums ${stat.label === t("smsUsage.balanceDue") && due > 0 ? "text-danger-700" : "text-ink"}`}
              >
                {taka(stat.value, locale)}
              </p>
              {stat.sub ? (
                <p className="mt-1 text-[13px] text-ink-subtle">{stat.sub}</p>
              ) : null}
            </CardBody>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
          <h2 className="text-[15px] font-semibold text-ink">
            {t("smsUsage.recharges")}
          </h2>
          <Button onClick={() => setEditing("new")}>
            <Plus aria-hidden />
            {t("smsUsage.addRecharge")}
          </Button>
        </div>
        {ledger.results.length ? (
          <DataTable
            caption={t("smsUsage.recharges")}
            rows={ledger.results}
            rowKey={(row) => row.id}
            columns={columns}
            busy={pending}
            mobileTitle={(row) => taka(row.amount, locale)}
            actions={(row) => (
              <RowActions
                editLabel={t("smsUsage.edit")}
                deleteLabel={t("smsUsage.delete")}
                onEdit={() => setEditing(row)}
                onDelete={() => setDeleting(row)}
              />
            )}
          />
        ) : (
          <EmptyState
            title={t("smsUsage.noRecharges")}
            description={t("smsUsage.noRechargesHint")}
          />
        )}
        <Pagination
          page={page}
          pageSize={state.pageSize}
          count={ledger.count}
          disabled={pending}
          onPage={(next) => update({ page: next })}
          onPageSize={(pageSize) => update({ pageSize })}
        />
      </Card>

      {editing && (
        <RechargeDialog
          key={editing === "new" ? "new" : editing.id}
          entry={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            notify(t("smsUsage.saved"));
            router.refresh();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={t("smsUsage.deleteTitle")}
          description={t("smsUsage.deleteBody", {
            amount: taka(deleting.amount, locale),
            date: deleting.paid_on,
          })}
          confirmLabel={t("common.delete")}
          pendingLabel={t("common.deleting")}
          onConfirm={() => remove(deleting)}
        />
      )}
    </div>
  );
}
