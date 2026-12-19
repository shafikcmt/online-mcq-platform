# SMS usage & cost tracking

Admin panel → **SMS usage & cost** (`/sms-usage`) and the cost settings on **SMS gateway**.

## What is logged

Every SMS the backend sends through `apps.verification.sms.usage.send_logged()` writes one
`SmsLog` row (table `verification_smslog`):

| Column | Notes |
| --- | --- |
| `phone_masked` | Masked with `mask_mobile` (`+88018*****102`). The full number is never stored. |
| `purpose` | `registration`, `login`, `password_reset`, `notification`, `test` (gateway test SMS). |
| `status` | `success` / `failed`. |
| `encoding`, `message_length`, `parts` | Counted the way BulkSMSBD bills (below). |
| `rate_per_part`, `cost` | Rate **at send time** and `parts × rate`. Later rate changes never alter old rows. |
| `provider`, `provider_response` | Provider name, response code + meaning, message id or error text. |
| `user_id` | Plain integer, set when known (password reset, test SMS). Not a foreign key. |

The message body is **never stored**, so OTP codes are never in the log.
`OtpCode.user_id` (new, nullable) lets the SMS task know the user without
`apps.verification` importing `apps.accounts`.

Each delivery attempt (including a Celery retry) is its own row. A failed SMS is recorded
with its parts but **cost 0** (it is not billed). Log-write failures never break OTP delivery.

## Part counting (`sms/parts.py`)

| Encoding | Single part | Multipart (per part) |
| --- | --- | --- |
| GSM (English) | 160 | 153 |
| Unicode (Bangla, emoji, …) | 70 | 67 |

GSM extension characters (`^ { } \ [ ~ ] | €` and form feed) count 2. Unicode length is
measured in UTF-16 code units. An empty message is 0 parts.

## Settings (SMS gateway page → Cost tracking)

- **SMS rate per part** — default ৳0.35, 0–100, up to 4 decimals. Not secret.
- **Balance URL** — optional https URL used for the live BulkSMSBD balance. `{api_key}` is replaced
  with the stored key. We did not hard-code an endpoint because none was verified; get the
  exact URL from the provider. Accepted responses: `{"balance": n}`, `{"data": {"balance": n}}`
  or a bare number. Blank → the Summary tab shows "not available". Result cached 60 s;
  the key is never returned to the browser.

## Admin API (`/api/v1/admin/sms/usage/`, admin session + CSRF)

| Endpoint | Purpose |
| --- | --- |
| `GET summary/?from&to` | Totals, by-purpose breakdown, registration-OTP block (default: this month) |
| `GET balance/?refresh=1` | Live provider balance |
| `GET logs/` | Filters `date_from`, `date_to`, `purpose`, `status`, `search`; ordering `id/created_at/parts/cost` |
| `GET logs/export/` | CSV of the filtered rows (UTF-8 BOM, formula-safe, max 50,000; export is audited) |
| `GET/POST recharges/`, `PATCH/DELETE recharges/<id>/` | Top-up ledger (audited) |

Dates are Asia/Dhaka days. "Users registered" counts consumed registration verification tokens
in the period; "cost of registration OTPs" sums registration-purpose SMS cost.

## Ledger

`balance due = total spent − total recharged` (positive: still to be paid; negative: credit left).
Recharges need an amount > 0 and a date that is not in the future.

## Manual test

1. Run the migration (`verification.0003_sms_usage_cost`).
2. SMS gateway → set the rate → save → send a test SMS → a `test` row appears in Log list.
3. Register a user with OTP → check Summary and Log list (masked phone, parts, cost).
4. Record a recharge → check totals on the Recharge ledger tab.
5. Log list → filter → Export CSV.

## Tests

`backend/tests/test_sms_usage.py` (part counting, cost, logging, no OTP stored, access, summary,
logs, CSV, ledger, balance) and `admin/tests/sms-usage.test.tsx`.
