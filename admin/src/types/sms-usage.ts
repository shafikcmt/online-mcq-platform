/** SMS usage and cost API (apps/verification/usage_api.py). Money arrives as text ("12.50"). */
export const SMS_PURPOSES = [
  "registration",
  "login",
  "password_reset",
  "notification",
  "test",
] as const;
export type SmsPurpose = (typeof SMS_PURPOSES)[number];
export const SMS_STATUSES = ["success", "failed"] as const;
export type SmsStatus = (typeof SMS_STATUSES)[number];

export type UsageTotals = {
  sms: number;
  success: number;
  failed: number;
  parts: number;
  billed_parts: number;
  cost: string;
};

export type UsageByPurpose = UsageTotals & {
  purpose: SmsPurpose;
  label: string;
};

export type UsageSummary = {
  period: { from: string; to: string };
  time_zone: string;
  rate_per_part: string;
  totals: UsageTotals;
  by_purpose: UsageByPurpose[];
  registration: {
    users_registered: number;
    otp_sms: number;
    otp_cost: string;
    cost_per_user: string | null;
  };
};

export type SmsBalance =
  | { available: true; balance: string; fetched_at: string }
  | {
      available: false;
      reason:
        | "not_configured"
        | "no_api_key"
        | "unreachable"
        | "unexpected_response";
    };

export type SmsLogRow = {
  id: number;
  created_at: string;
  phone_masked: string;
  purpose: SmsPurpose;
  status: SmsStatus;
  encoding: "gsm" | "unicode";
  message_length: number;
  parts: number;
  rate_per_part: string;
  cost: string;
  provider: string;
  provider_response: string;
  user_id: number | null;
};

export type SmsRecharge = {
  id: number;
  amount: string;
  paid_on: string;
  note: string;
  recorded_by: string;
  created_at: string;
};

export type RechargeLedger = {
  total_spent: string;
  total_recharged: string;
  balance_due: string;
  count: number;
  next: string | null;
  previous: string | null;
  results: SmsRecharge[];
};
