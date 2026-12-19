import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
let pathname = "/sms-usage";
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import { SmsGatewayView } from "@/components/sms/sms-gateway-view";
import { LedgerView } from "@/components/sms-usage/ledger-view";
import { LogsView } from "@/components/sms-usage/logs-view";
import { SummaryView } from "@/components/sms-usage/summary-view";
import { UsageShell } from "@/components/sms-usage/usage-shell";
import { SMS_LOG_LIST, SMS_RECHARGE_LIST } from "@/lib/content-specs";
import { isIsoDate, parseListParams } from "@/lib/list-params";
import type { SmsGateway } from "@/types/sms";
import type {
  RechargeLedger,
  SmsLogRow,
  UsageSummary,
} from "@/types/sms-usage";

import { json, mockApi, page, renderPanel } from "./content-helpers";

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  pathname = "/sms-usage";
});

const zero = {
  sms: 0,
  success: 0,
  failed: 0,
  parts: 0,
  billed_parts: 0,
  cost: "0.00",
};
function summary(overrides: Partial<UsageSummary> = {}): UsageSummary {
  return {
    period: { from: "2026-12-01", to: "2026-12-10" },
    time_zone: "Asia/Dhaka",
    rate_per_part: "0.35",
    totals: {
      sms: 12,
      success: 10,
      failed: 2,
      parts: 15,
      billed_parts: 13,
      cost: "4.55",
    },
    by_purpose: [
      {
        purpose: "registration",
        label: "OTP / registration",
        sms: 9,
        success: 8,
        failed: 1,
        parts: 11,
        billed_parts: 10,
        cost: "3.50",
      },
      { purpose: "login", label: "Login", ...zero },
      {
        purpose: "password_reset",
        label: "Password reset",
        sms: 3,
        success: 2,
        failed: 1,
        parts: 4,
        billed_parts: 3,
        cost: "1.05",
      },
      { purpose: "notification", label: "Notification", ...zero },
      { purpose: "test", label: "Gateway test", ...zero },
    ],
    registration: {
      users_registered: 7,
      otp_sms: 8,
      otp_cost: "3.50",
      cost_per_user: "0.5",
    },
    ...overrides,
  };
}

function logRow(overrides: Partial<SmsLogRow> = {}): SmsLogRow {
  return {
    id: 1,
    created_at: "2026-12-10T06:00:00Z",
    phone_masked: "+88017*****678",
    purpose: "registration",
    status: "success",
    encoding: "unicode",
    message_length: 72,
    parts: 2,
    rate_per_part: "0.35",
    cost: "0.70",
    provider: "http-gateway",
    provider_response: "202: SMS submitted successfully (message abc)",
    user_id: null,
    ...overrides,
  };
}

const ledger = (overrides: Partial<RechargeLedger> = {}): RechargeLedger => ({
  total_spent: "120.50",
  total_recharged: "100.00",
  balance_due: "20.50",
  count: 1,
  next: null,
  previous: null,
  results: [
    {
      id: 5,
      amount: "100.00",
      paid_on: "2026-12-01",
      note: "bKash",
      recorded_by: "Ops",
      created_at: "2026-12-01T05:00:00Z",
    },
  ],
  ...overrides,
});

describe("list date filter", () => {
  it("accepts a real YYYY-MM-DD day and drops anything else", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("26-02-01")).toBe(false);
    const state = parseListParams(
      new URLSearchParams(
        "date_from=2026-12-01&date_to=nope&purpose=login&status=weird",
      ),
      SMS_LOG_LIST,
    );
    expect(state.filters).toEqual({
      date_from: "2026-12-01",
      purpose: "login",
    });
  });
});

describe("UsageShell", () => {
  it("has the three tabs and marks the open one", () => {
    pathname = "/sms-usage/ledger";
    renderPanel(<UsageShell>body</UsageShell>);
    const tabs = within(
      screen.getByRole("navigation", { name: "SMS usage sections" }),
    );
    expect(tabs.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Summary",
      "Recharge ledger",
      "Log list",
    ]);
    expect(tabs.getByRole("link", { name: "Recharge ledger" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(tabs.getByRole("link", { name: "Summary" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});

describe("SummaryView", () => {
  it("shows totals, success vs failed, purposes and the registration OTP cost", async () => {
    mockApi(() => json(200, { available: false, reason: "not_configured" }));
    renderPanel(<SummaryView summary={summary()} />);
    expect(
      screen.getByRole("heading", { name: "Total SMS" }).parentElement,
    ).toHaveTextContent("12");
    expect(
      screen.getByRole("heading", { name: "Total cost" }).parentElement,
    ).toHaveTextContent("৳ 4.55");
    expect(
      screen.getByRole("heading", { name: "Success / failed" }).parentElement,
    ).toHaveTextContent("10 / 2");
    const table = within(screen.getByRole("table", { name: "By purpose" }));
    expect(
      table.getByText("OTP / registration").closest("tr"),
    ).toHaveTextContent("৳ 3.50");
    expect(table.getByText("Password reset").closest("tr")).toHaveTextContent(
      "৳ 1.05",
    );
    const registration = screen.getByText("Users registered").closest("dl")!;
    expect(registration).toHaveTextContent("7");
    expect(registration).toHaveTextContent("৳ 3.50");
    expect(registration).toHaveTextContent("৳ 0.50");
    await screen.findByText(/Add a balance URL/);
  });

  it("shows the live balance when the gateway answers", async () => {
    mockApi(() =>
      json(200, {
        available: true,
        balance: "250.75",
        fetched_at: "2026-12-10T06:00:00Z",
      }),
    );
    renderPanel(<SummaryView summary={summary()} />);
    expect(await screen.findByText("৳ 250.75")).toBeInTheDocument();
  });

  it("explains a balance that could not be read, and refreshes on request", async () => {
    const { calls } = mockApi(() =>
      json(200, { available: false, reason: "unreachable" }),
    );
    renderPanel(<SummaryView summary={summary()} />);
    expect(await screen.findByText(/could not be reached/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(calls.at(-1)?.url).toContain(
        "/admin/sms/usage/balance/?refresh=1",
      ),
    );
  });

  it("opens a custom period through the address", async () => {
    mockApi(() => json(200, { available: false, reason: "not_configured" }));
    renderPanel(<SummaryView summary={summary()} />);
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-11-01" },
    });
    fireEvent.change(screen.getByLabelText("To"), {
      target: { value: "2026-11-30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(router.push).toHaveBeenCalledWith(
      "/sms-usage?from=2026-11-01&to=2026-11-30",
    );
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    expect(router.push).toHaveBeenLastCalledWith("/sms-usage");
    await screen.findByText(/Add a balance URL/);
  });

  it("says so when nobody registered", async () => {
    mockApi(() => json(200, { available: false, reason: "not_configured" }));
    renderPanel(
      <SummaryView
        summary={summary({
          registration: {
            users_registered: 0,
            otp_sms: 0,
            otp_cost: "0.00",
            cost_per_user: null,
          },
        })}
      />,
    );
    expect(
      screen.getByText("Cost per registered user").nextElementSibling,
    ).toHaveTextContent("—");
    await screen.findByText(/Add a balance URL/);
  });
});

describe("LedgerView", () => {
  const state = () => parseListParams(new URLSearchParams(), SMS_RECHARGE_LIST);

  it("shows spent, recharged and the balance due", () => {
    renderPanel(<LedgerView ledger={ledger()} state={state()} />);
    expect(
      screen.getByRole("heading", { name: "Total spent" }).parentElement,
    ).toHaveTextContent("৳ 120.50");
    expect(
      screen.getByRole("heading", { name: "Total recharged" }).parentElement,
    ).toHaveTextContent("৳ 100.00");
    const due = screen.getByRole("heading", {
      name: "Balance due",
    }).parentElement!;
    expect(due).toHaveTextContent("৳ 20.50");
    expect(
      within(screen.getByRole("table", { name: "Recharges" })).getByText(
        "bKash",
      ),
    ).toBeInTheDocument();
  });

  it("records a recharge", async () => {
    const { calls } = mockApi(() => json(201, { id: 6 }));
    renderPanel(
      <LedgerView ledger={ledger({ results: [], count: 0 })} state={state()} />,
    );
    expect(screen.getByText("No recharges recorded yet")).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Record a recharge" })[0],
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Record a recharge",
    });
    fireEvent.change(within(dialog).getByLabelText(/Amount/), {
      target: { value: "500" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Date paid/), {
      target: { value: "2026-12-05" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Note/), {
      target: { value: "Nagad" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(calls.at(-1)).toMatchObject({
      method: "POST",
      body: { amount: "500", paid_on: "2026-12-05", note: "Nagad" },
    });
    expect(calls.at(-1)?.url).toContain("/admin/sms/usage/recharges/");
    expect(router.refresh).toHaveBeenCalled();
  });

  it("shows the server's reason when the amount is refused", async () => {
    mockApi(() =>
      json(400, {
        error: {
          code: "validation_error",
          message: "Please correct the highlighted fields.",
          field_errors: { amount: ["The amount must be more than zero."] },
        },
      }),
    );
    renderPanel(<LedgerView ledger={ledger()} state={state()} />);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Record a recharge" })[0],
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Amount/), {
      target: { value: "0" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(
      await within(dialog).findByText("The amount must be more than zero."),
    ).toBeInTheDocument();
  });

  it("corrects and deletes a recharge", async () => {
    const { calls } = mockApi(() => json(200, { id: 5 }));
    renderPanel(<LedgerView ledger={ledger()} state={state()} />);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Edit recharge" })[0],
    );
    const dialog = await screen.findByRole("dialog", { name: "Edit recharge" });
    expect(within(dialog).getByLabelText(/Amount/)).toHaveValue("100.00");
    fireEvent.change(within(dialog).getByLabelText(/Amount/), {
      target: { value: "150" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls.at(-1)).toMatchObject({
        method: "PATCH",
        body: { amount: "150" },
      }),
    );
    expect(calls.at(-1)?.url).toContain("/admin/sms/usage/recharges/5/");

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "Delete recharge" })[0],
    );
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(calls.at(-1)).toMatchObject({ method: "DELETE" }),
    );
  });
});

describe("LogsView", () => {
  const state = (query = "") => {
    window.history.replaceState(
      {},
      "",
      `/sms-usage/logs${query ? `?${query}` : ""}`,
    );
    return parseListParams(new URLSearchParams(query), SMS_LOG_LIST);
  };

  it("lists each SMS with the masked number, size, cost and the gateway's answer", () => {
    pathname = "/sms-usage/logs";
    renderPanel(
      <LogsView
        data={page([
          logRow(),
          logRow({
            id: 2,
            status: "failed",
            cost: "0.00",
            user_id: 9,
            provider_response: "rejected (code 1007) - balance insufficient",
          }),
        ])}
        state={state()}
      />,
    );
    const rows = within(
      screen.getByRole("table", { name: "SMS log" }),
    ).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("+88017*****678");
    expect(rows[1]).toHaveTextContent("OTP / registration");
    expect(rows[1]).toHaveTextContent("Success");
    expect(rows[1]).toHaveTextContent("72 chars · 2 parts · Bangla (Unicode)");
    expect(rows[1]).toHaveTextContent("৳ 0.70");
    expect(rows[2]).toHaveTextContent("Failed");
    expect(rows[2]).toHaveTextContent("balance insufficient");
    expect(rows[2]).toHaveTextContent("9");
  });

  it("filters by purpose, status and day through the address", () => {
    pathname = "/sms-usage/logs";
    renderPanel(<LogsView data={page([logRow()])} state={state()} />);
    fireEvent.change(document.getElementById("filter-purpose")!, {
      target: { value: "password_reset" },
    });
    expect(router.push).toHaveBeenLastCalledWith(
      "/sms-usage/logs?purpose=password_reset",
      { scroll: false },
    );
    fireEvent.change(document.getElementById("filter-from")!, {
      target: { value: "2026-12-01" },
    });
    expect(router.push.mock.calls.at(-1)?.[0]).toContain(
      "date_from=2026-12-01",
    );
  });

  it("exports the same filters as CSV", () => {
    pathname = "/sms-usage/logs";
    renderPanel(
      <LogsView
        data={page([logRow()])}
        state={state("status=failed&date_from=2026-12-01&search=1007")}
      />,
    );
    const link = screen.getByRole("link", { name: "Export CSV" });
    const href = link.getAttribute("href")!;
    expect(href.startsWith("/api/v1/admin/sms/usage/logs/export/?")).toBe(true);
    const query = new URLSearchParams(href.split("?")[1]);
    expect(query.get("status")).toBe("failed");
    expect(query.get("date_from")).toBe("2026-12-01");
    expect(query.get("search")).toBe("1007");
    expect(query.get("page")).toBeNull();
  });

  it("explains an empty list, with and without filters", () => {
    pathname = "/sms-usage/logs";
    const { unmount } = renderPanel(
      <LogsView data={page([])} state={state()} />,
    );
    expect(screen.getByText("No SMS in this view")).toBeInTheDocument();
    unmount();
    renderPanel(<LogsView data={page([])} state={state("status=failed")} />);
    expect(screen.getByText("No SMS match these filters")).toBeInTheDocument();
  });
});

describe("SmsGatewayView cost settings", () => {
  const gateway = (overrides: Partial<SmsGateway> = {}): SmsGateway => ({
    enabled: false,
    api_url: "https://bulksmsbd.net/api/smsapi",
    sender_id: "MCQ",
    number_format: "without_plus",
    request_template: { number: "{number}", message: "{message}" },
    success_codes: ["202"],
    retry_codes: ["1005"],
    code_field: "response_code",
    has_api_key: true,
    api_key_hint: "9876",
    rate_per_part: "0.35",
    balance_url: "",
    secret_storage_ready: true,
    active_provider: "mock",
    presets: {},
    ...overrides,
  });

  it("shows the saved rate and sends only the changed rate and balance URL", async () => {
    const { calls } = mockApi(() =>
      json(
        200,
        gateway({
          rate_per_part: "0.42",
          balance_url: "https://sms.example.net/b?k={api_key}",
        }),
      ),
    );
    renderPanel(<SmsGatewayView gateway={gateway()} />);
    const rate = screen.getByLabelText("SMS rate per part (taka)");
    expect(rate).toHaveValue("0.35");
    fireEvent.change(rate, { target: { value: "0.42" } });
    fireEvent.change(screen.getByLabelText(/Balance URL/), {
      target: { value: "https://sms.example.net/b?k={api_key}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(calls.at(-1)).toMatchObject({ method: "PATCH" }),
    );
    expect(calls.at(-1)?.body).toEqual({
      rate_per_part: "0.42",
      balance_url: "https://sms.example.net/b?k={api_key}",
    });
    await waitFor(() =>
      expect(screen.getByLabelText("SMS rate per part (taka)")).toHaveValue(
        "0.42",
      ),
    );
  });

  it("sends nothing when the rate was not touched", () => {
    const { calls } = mockApi(() => json(200, gateway()));
    renderPanel(<SmsGatewayView gateway={gateway()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(calls).toHaveLength(0);
  });
});
