"""SMS usage and cost: parts, cost, the log, the rate, summary, CSV and the recharge ledger."""

import csv
import io
import itertools
import json
import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from unittest import mock

import pytest
from cryptography.fernet import Fernet
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Role, User
from apps.audit.models import AuditLog
from apps.verification import services
from apps.verification.models import (
    OtpCode,
    OtpPurpose,
    SmsGatewaySettings,
    SmsLog,
    SmsPurpose,
    SmsRecharge,
    SmsStatus,
    VerificationToken,
)
from apps.verification.sms import SmsDeliveryError, SmsRejectedError
from apps.verification.sms.base import SmsResult
from apps.verification.sms.mock import MockSmsProvider
from apps.verification.sms.parts import GSM, UNICODE, count_sms_parts
from apps.verification.sms.usage import cost_of, current_rate, send_logged

pytestmark = pytest.mark.django_db

KEY = Fernet.generate_key().decode()
SECRET = "ABCDEFGH-secret-key-9876"
_numbers = itertools.count(1)
USAGE = "/api/v1/admin/sms/usage/"
BANGLA = "আপনার যাচাইকরণ কোড"


@pytest.fixture(autouse=True)
def _env(settings):
    settings.SECRET_ENCRYPTION_KEY = KEY
    settings.SMS_PROVIDER = "mock"
    cache.clear()
    MockSmsProvider.outbox.clear()
    yield
    cache.clear()
    MockSmsProvider.outbox.clear()


def make_user(role=Role.ADMIN):
    return User.objects.create_user(
        f"0171{next(_numbers):07d}", password="Strong-Pass-2026", full_name="Ops", role=role
    )


@pytest.fixture
def api():
    client = APIClient()
    client.force_login(make_user())
    return client


def log(**fields):
    base = {
        "phone_masked": "+88017*****678",
        "purpose": SmsPurpose.REGISTRATION,
        "status": SmsStatus.SUCCESS,
        "encoding": GSM,
        "message_length": 60,
        "parts": 1,
        "rate_per_part": Decimal("0.35"),
        "cost": Decimal("0.35"),
        "provider": "bulksmsbd",
    }
    return SmsLog.objects.create(**{**base, **fields})


def set_created(row, moment):
    SmsLog.objects.filter(pk=row.pk).update(created_at=moment)
    return row


# ======================================================================================
# Part counting (BulkSMSBD billing)
# ======================================================================================
class TestPartCounting:
    @pytest.mark.parametrize(
        ("length", "parts"),
        [(1, 1), (160, 1), (161, 2), (306, 2), (307, 3), (459, 3), (460, 4)],
    )
    def test_english_gsm_is_160_then_153_per_part(self, length, parts):
        result = count_sms_parts("a" * length)
        assert (result.encoding, result.length, result.parts) == (GSM, length, parts)

    @pytest.mark.parametrize(
        ("length", "parts"), [(1, 1), (70, 1), (71, 2), (134, 2), (135, 3), (201, 3), (202, 4)]
    )
    def test_bangla_unicode_is_70_then_67_per_part(self, length, parts):
        result = count_sms_parts("অ" * length)
        assert (result.encoding, result.length, result.parts) == (UNICODE, length, parts)

    def test_one_bangla_letter_makes_the_whole_message_unicode(self):
        result = count_sms_parts("a" * 100 + "ক")
        assert result.encoding == UNICODE and result.length == 101 and result.parts == 2

    def test_gsm_extension_characters_count_twice(self):
        assert count_sms_parts("{" * 80).parts == 1  # 160 characters
        assert count_sms_parts("{" * 81).parts == 2  # 162 characters
        assert count_sms_parts("€").length == 2

    def test_emoji_is_two_units_in_unicode(self):
        result = count_sms_parts("😀" * 35)
        assert (result.encoding, result.length, result.parts) == (UNICODE, 70, 1)
        assert count_sms_parts("😀" * 36).parts == 2

    def test_the_real_otp_messages(self):
        english = count_sms_parts("Your verification code is 123456. It expires in 5 minutes.")
        assert english.encoding == GSM and english.parts == 1
        assert count_sms_parts(f"{BANGLA}: 123456").encoding == UNICODE

    def test_empty_message_is_zero_parts(self):
        assert count_sms_parts("").parts == 0


# ======================================================================================
# Cost and the rate setting
# ======================================================================================
class TestCostAndRate:
    def test_cost_is_parts_times_rate(self):
        assert cost_of(3, Decimal("0.35")) == Decimal("1.05")
        assert cost_of(1, Decimal("0.35")) == Decimal("0.35")
        assert cost_of(2, Decimal("0.4")) == Decimal("0.8")

    def test_default_rate_is_35_paisa_without_a_saved_gateway(self):
        assert SmsGatewaySettings.load() is None
        assert current_rate() == Decimal("0.35")

    def test_rate_comes_from_the_saved_gateway_row(self):
        SmsGatewaySettings.objects.create(pk=1, rate_per_part=Decimal("0.5"))
        assert current_rate() == Decimal("0.5")

    def test_a_rate_change_never_alters_old_rows(self):
        send_logged("+8801712345678", "Hello", purpose=SmsPurpose.TEST)
        SmsGatewaySettings.objects.create(pk=1, rate_per_part=Decimal("0.90"))
        send_logged("+8801712345678", "Hello", purpose=SmsPurpose.TEST)
        old, new = SmsLog.objects.order_by("id")
        assert (old.rate_per_part, old.cost) == (Decimal("0.35"), Decimal("0.35"))
        assert (new.rate_per_part, new.cost) == (Decimal("0.90"), Decimal("0.90"))


# ======================================================================================
# The log written for every send
# ======================================================================================
class TestSendLogging:
    def test_success_row_has_masked_phone_parts_cost_and_response(self):
        message = "x" * 200  # 2 GSM parts
        send_logged("+8801712345678", message, purpose=SmsPurpose.NOTIFICATION, user_id=7)
        row = SmsLog.objects.get()
        assert row.phone_masked == "+88017*****678"
        assert (row.purpose, row.status, row.encoding) == ("notification", "success", GSM)
        assert (row.message_length, row.parts) == (200, 2)
        assert row.cost == Decimal("0.70") and row.rate_per_part == Decimal("0.35")
        assert row.provider == "mock" and row.provider_response
        assert row.user_id == 7

    def test_a_rejected_sms_is_logged_failed_with_zero_cost_and_still_raises(self):
        provider = mock.Mock(send=mock.Mock(side_effect=SmsRejectedError("rejected (code 1007)")))
        provider.name = "http-gateway"
        with mock.patch("apps.verification.sms.usage.get_sms_provider", return_value=provider):
            with pytest.raises(SmsRejectedError):
                send_logged("+8801712345678", "Hello", purpose=SmsPurpose.REGISTRATION)
        row = SmsLog.objects.get()
        assert row.status == SmsStatus.FAILED and row.cost == 0 and row.parts == 1
        assert "1007" in row.provider_response and "balance insufficient" in row.provider_response

    def test_each_retry_attempt_is_its_own_row(self):
        provider = mock.Mock(
            send=mock.Mock(
                side_effect=[
                    SmsDeliveryError("temporary (code 1005)"),
                    SmsResult(provider="http-gateway", message_id="m1", response_code="202"),
                ]
            )
        )
        provider.name = "http-gateway"
        with mock.patch("apps.verification.sms.usage.get_sms_provider", return_value=provider):
            with pytest.raises(SmsDeliveryError):
                send_logged("+8801712345678", "Hello", purpose=SmsPurpose.REGISTRATION)
            send_logged("+8801712345678", "Hello", purpose=SmsPurpose.REGISTRATION)
        assert list(SmsLog.objects.order_by("id").values_list("status", "cost")) == [
            ("failed", Decimal("0")),
            ("success", Decimal("0.35")),
        ]

    def test_a_logging_failure_never_breaks_the_send(self):
        with mock.patch.object(SmsLog.objects, "create", side_effect=RuntimeError("db down")):
            result = send_logged("+8801712345678", "Hello", purpose=SmsPurpose.TEST)
        assert result.provider == "mock"
        assert len(MockSmsProvider.outbox) == 1

    def test_registration_otp_is_logged_and_the_code_is_never_stored(
        self, django_capture_on_commit_callbacks
    ):
        with django_capture_on_commit_callbacks(execute=True):
            services.request_otp("01712345678", OtpPurpose.REGISTRATION)
        code = re.search(r"\d{6}", MockSmsProvider.outbox[-1].message).group()
        row = SmsLog.objects.get()
        assert row.purpose == SmsPurpose.REGISTRATION and row.user_id is None
        assert row.phone_masked == "+88017*****678"
        everything = " ".join(str(value) for value in SmsLog.objects.values().get().values())
        assert code not in everything
        assert "01712345678" not in everything and "8801712345678" not in everything

    def test_password_reset_otp_carries_the_user_id(self, django_capture_on_commit_callbacks):
        with django_capture_on_commit_callbacks(execute=True):
            services.issue_otp("+8801712345678", OtpPurpose.PASSWORD_RESET, user_id=42)
        row = SmsLog.objects.get()
        assert row.purpose == SmsPurpose.PASSWORD_RESET and row.user_id == 42
        assert OtpCode.objects.get().user_id == 42

    def test_the_gateway_test_message_is_logged_as_a_test(self, api):
        assert (
            api.post("/api/v1/admin/sms/test/", {"phone": "01712345678"}, format="json").status_code
            == 200
        )
        row = SmsLog.objects.get()
        assert row.purpose == SmsPurpose.TEST and row.user_id is not None


# ======================================================================================
# The rate on the gateway settings page
# ======================================================================================
class TestRateSetting:
    def patch(self, api, **body):
        return api.patch("/api/v1/admin/sms/gateway/", body, format="json")

    def test_default_rate_is_shown(self, api):
        data = api.get("/api/v1/admin/sms/gateway/").json()
        assert data["rate_per_part"] == "0.35" and data["balance_url"] == ""

    def test_rate_is_saved_and_audited(self, api):
        response = self.patch(api, rate_per_part="0.42")
        assert response.status_code == 200 and response.json()["rate_per_part"] == "0.42"
        assert SmsGatewaySettings.load().rate_per_part == Decimal("0.42")
        entry = AuditLog.objects.get(action="sms_gateway.update")
        assert entry.metadata["changes"]["rate_per_part"] == {"from": "0.35", "to": "0.42"}

    def test_a_number_value_works_too(self, api):
        assert self.patch(api, rate_per_part=0.5).status_code == 200
        assert SmsGatewaySettings.load().rate_per_part == Decimal("0.5")

    @pytest.mark.parametrize("bad", ["-1", "abc", "101", "0.12345", "NaN", ""])
    def test_bad_rates_are_refused(self, api, bad):
        assert self.patch(api, rate_per_part=bad).status_code == 400

    def test_balance_url_must_be_https_on_a_public_host(self, api):
        assert (
            self.patch(api, balance_url="http://sms.example.net/bal?k={api_key}").status_code == 400
        )
        assert self.patch(api, balance_url="https://127.0.0.1/bal").status_code == 400
        assert (
            self.patch(api, balance_url="https://sms.example.net/bal?k={api_key}").status_code
            == 200
        )


# ======================================================================================
# Admin API: access, summary, logs, CSV
# ======================================================================================
class TestAccess:
    @pytest.mark.parametrize(
        "path",
        ["summary/", "balance/", "logs/", "logs/export/", "recharges/"],
    )
    def test_only_admins(self, path):
        anonymous = APIClient()
        assert anonymous.get(USAGE + path).status_code in (401, 403)
        student = APIClient()
        student.force_login(make_user(Role.STUDENT))
        assert student.get(USAGE + path).status_code in (401, 403)

    def test_writes_need_csrf_like_every_admin_endpoint(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(make_user())
        response = client.post(
            USAGE + "recharges/", {"amount": "10", "paid_on": "2026-01-01"}, format="json"
        )
        assert response.status_code == 403


class TestSummary:
    def test_totals_success_failed_and_purposes(self, api):
        log(parts=1, cost=Decimal("0.35"))
        log(parts=2, cost=Decimal("0.70"), purpose=SmsPurpose.PASSWORD_RESET)
        log(status=SmsStatus.FAILED, parts=1, cost=Decimal("0"))
        data = api.get(USAGE + "summary/").json()
        assert data["totals"] == {
            "sms": 3,
            "success": 2,
            "failed": 1,
            "parts": 4,
            "billed_parts": 3,
            "cost": "1.05",
        }
        by = {row["purpose"]: row for row in data["by_purpose"]}
        assert by["registration"]["sms"] == 2 and by["registration"]["failed"] == 1
        assert by["password_reset"]["cost"] == "0.70"
        assert by["notification"]["sms"] == 0 and by["notification"]["cost"] == "0.00"
        assert data["rate_per_part"] == "0.35"

    def test_default_period_is_this_month_and_a_custom_range_works(self, api):
        today = timezone.now()
        log()
        set_created(log(), today - timedelta(days=70))
        assert api.get(USAGE + "summary/").json()["totals"]["sms"] == 1
        first = (today - timedelta(days=80)).date().isoformat()
        last = (today - timedelta(days=60)).date().isoformat()
        data = api.get(USAGE + f"summary/?from={first}&to={last}").json()
        assert data["totals"]["sms"] == 1 and data["period"] == {"from": first, "to": last}

    def test_days_follow_the_dhaka_calendar(self, api):
        # 2026-01-31 18:30 UTC is 2026-02-01 00:30 in Dhaka.
        set_created(log(), datetime(2026, 1, 31, 18, 30, tzinfo=UTC))
        feb = api.get(USAGE + "summary/?from=2026-02-01&to=2026-02-01").json()
        jan = api.get(USAGE + "summary/?from=2026-01-31&to=2026-01-31").json()
        assert feb["totals"]["sms"] == 1 and jan["totals"]["sms"] == 0

    def test_registration_block(self, api):
        log(cost=Decimal("0.35"))
        log(cost=Decimal("0.70"), parts=2)
        log(status=SmsStatus.FAILED, cost=Decimal("0"))
        log(purpose=SmsPurpose.PASSWORD_RESET, cost=Decimal("5"))
        for index in range(2):
            otp = OtpCode.objects.create(
                mobile_number=f"+88017123456{index}0",
                purpose=OtpPurpose.REGISTRATION,
                language="bn",
                expires_at=timezone.now() + timedelta(minutes=5),
            )
            VerificationToken.objects.create(
                token_hash=f"{index:064d}",
                mobile_number=otp.mobile_number,
                purpose=OtpPurpose.REGISTRATION,
                otp=otp,
                expires_at=timezone.now() + timedelta(minutes=5),
                used_at=timezone.now(),
            )
        registration = api.get(USAGE + "summary/").json()["registration"]
        assert registration == {
            "users_registered": 2,
            "otp_sms": 2,
            "otp_cost": "1.05",
            "cost_per_user": "0.525",
        }

    def test_cost_per_user_is_empty_when_nobody_registered(self, api):
        log()
        assert api.get(USAGE + "summary/").json()["registration"]["cost_per_user"] is None

    def test_bad_dates_and_reversed_ranges_are_refused(self, api):
        assert api.get(USAGE + "summary/?from=nope").status_code == 400
        assert api.get(USAGE + "summary/?from=2026-02-02&to=2026-02-01").status_code == 400
        assert api.get(USAGE + "summary/?from=2024-01-01&to=2026-02-01").status_code == 400


class TestLogs:
    def test_list_fields_never_include_message_text(self, api):
        log(provider_response="202: SMS submitted successfully", user_id=9)
        row = api.get(USAGE + "logs/").json()["results"][0]
        assert set(row) == {
            "id", "created_at", "phone_masked", "purpose", "status", "encoding", "message_length",
            "parts", "rate_per_part", "cost", "provider", "provider_response", "user_id",
        }  # fmt: skip
        assert row["cost"] == "0.35" and row["purpose"] == "registration"

    def test_filters(self, api):
        log(phone_masked="+88017*****111")
        log(purpose=SmsPurpose.PASSWORD_RESET, phone_masked="+88018*****222", user_id=55)
        log(status=SmsStatus.FAILED, provider_response="rejected (code 1007)")
        set_created(log(), timezone.now() - timedelta(days=40))

        def count(query):
            return api.get(USAGE + "logs/" + query).json()["count"]

        assert count("") == 4
        assert count("?purpose=password_reset") == 1
        assert count("?status=failed") == 1
        assert count("?search=222") == 1
        assert count("?search=1007") == 1
        assert count("?search=55") == 1  # the user ID
        today = timezone.now().date().isoformat()
        assert count(f"?date_from={today}") == 3
        assert count(f"?date_to={(timezone.now() - timedelta(days=30)).date().isoformat()}") == 1

    def test_bad_filter_values_are_refused(self, api):
        assert api.get(USAGE + "logs/?purpose=nope").status_code == 400
        assert api.get(USAGE + "logs/?status=nope").status_code == 400
        assert api.get(USAGE + "logs/?ordering=message").status_code == 400
        assert api.get(USAGE + "logs/?date_from=x").status_code == 400

    def test_ordering_and_paging(self, api):
        for index in range(25):
            log(parts=1 + index % 3)
        page = api.get(USAGE + "logs/?ordering=-parts&page_size=10").json()
        assert page["count"] == 25 and len(page["results"]) == 10
        assert page["results"][0]["parts"] == 3


class TestCsv:
    def export(self, api, query=""):
        response = api.get(USAGE + "logs/export/" + query)
        assert response.status_code == 200
        text = response.content.decode("utf-8").lstrip("﻿")
        return response, list(csv.reader(io.StringIO(text)))

    def test_export_has_the_same_filters_and_masked_numbers(self, api):
        log(phone_masked="+88017*****111", cost=Decimal("0.35"))
        log(status=SmsStatus.FAILED, cost=Decimal("0"), provider_response="rejected (code 1007)")
        response, rows = self.export(api, "?status=failed")
        assert response["Content-Type"].startswith("text/csv")
        assert (
            "attachment" in response["Content-Disposition"]
            and ".csv" in response["Content-Disposition"]
        )
        assert rows[0][1] == "Phone (masked)" and len(rows) == 2
        assert rows[1][3] == "failed" and "1007" in rows[1][10]
        assert response["X-Export-Truncated"] == "false"

    def test_cells_that_look_like_formulas_are_neutralised(self, api):
        log(
            provider_response='=HYPERLINK("http://evil.example","x")', phone_masked="+88017*****111"
        )
        _response, rows = self.export(api)
        assert rows[1][10].startswith("'=") and rows[1][1].startswith("'+")

    def test_export_is_audited(self, api):
        log()
        self.export(api)
        assert AuditLog.objects.filter(action="sms_usage.export").count() == 1

    def test_export_is_capped(self, api):
        log()
        with mock.patch("apps.verification.usage_admin.EXPORT_LIMIT", 1):
            log()
            response, rows = self.export(api)
        assert len(rows) == 2 and response["X-Export-Truncated"] == "true"


# ======================================================================================
# Recharge ledger
# ======================================================================================
class TestLedger:
    def post(self, api, **body):
        return api.post(
            USAGE + "recharges/",
            {
                "amount": "500",
                "paid_on": timezone.now().date().isoformat(),
                "note": "bKash",
                **body,
            },
            format="json",
        )

    def test_record_list_and_totals(self, api):
        assert self.post(api).status_code == 201
        assert self.post(api, amount="250.50", note="").status_code == 201
        log(cost=Decimal("100.25"))
        data = api.get(USAGE + "recharges/").json()
        assert data["total_recharged"] == "750.50"
        assert data["total_spent"] == "100.25"
        assert data["balance_due"] == "-650.25"  # credit left
        assert data["count"] == 2 and data["results"][0]["recorded_by"] == "Ops"

    def test_balance_due_is_positive_when_more_was_spent_than_recharged(self, api):
        log(cost=Decimal("40"))
        self.post(api, amount="25")
        assert api.get(USAGE + "recharges/").json()["balance_due"] == "15.00"

    def test_totals_count_failed_rows_as_zero_cost_only(self, api):
        log(cost=Decimal("1"))
        log(status=SmsStatus.FAILED, cost=Decimal("0"))
        assert api.get(USAGE + "recharges/").json()["total_spent"] == "1.00"

    @pytest.mark.parametrize(
        "body",
        [
            {"amount": "0"},
            {"amount": "-5"},
            {"amount": "abc"},
            {"paid_on": "2999-01-01"},
            {"paid_on": "x"},
        ],
    )
    def test_bad_input_is_refused(self, api, body):
        assert self.post(api, **body).status_code == 400
        assert SmsRecharge.objects.count() == 0

    def test_edit_and_delete_are_audited(self, api):
        row_id = self.post(api).json()["id"]
        edit = api.patch(
            USAGE + f"recharges/{row_id}/", {"amount": "600", "note": "fixed"}, format="json"
        )
        assert edit.status_code == 200 and edit.json()["amount"] == "600.00"
        assert api.delete(USAGE + f"recharges/{row_id}/").status_code == 204
        assert list(
            AuditLog.objects.filter(entity_type="sms.recharge")
            .order_by("id")
            .values_list("action", flat=True)
        ) == ["sms_recharge.create", "sms_recharge.update", "sms_recharge.delete"]
        update = AuditLog.objects.get(action="sms_recharge.update")
        assert update.metadata["changes"]["amount"] == {"from": "500.00", "to": "600.00"}

    def test_unknown_row_is_404(self, api):
        assert api.patch(USAGE + "recharges/999/", {"note": "x"}, format="json").status_code == 404
        assert api.delete(USAGE + "recharges/999/").status_code == 404


# ======================================================================================
# Live balance
# ======================================================================================
class TestBalance:
    def configure(self, **extra):
        from apps.core.secret_box import encrypt_secret

        return SmsGatewaySettings.objects.create(
            pk=1,
            api_key_encrypted=encrypt_secret(SECRET),
            api_key_hint="9876",
            **{"balance_url": "https://sms.example.net/balance?api_key={api_key}", **extra},
        )

    def opener(self, body=None, error=None):
        response = mock.MagicMock()
        response.read.return_value = json.dumps(body).encode() if body is not None else b""
        context = mock.MagicMock()
        context.__enter__.return_value = response
        return mock.patch(
            "apps.verification.usage_admin._OPENER.open",
            side_effect=error,
            return_value=context,
        )

    def test_not_configured_by_default(self, api):
        assert api.get(USAGE + "balance/").json() == {
            "available": False,
            "reason": "not_configured",
        }

    def test_needs_a_saved_api_key(self, api):
        SmsGatewaySettings.objects.create(pk=1, balance_url="https://sms.example.net/b")
        assert api.get(USAGE + "balance/").json()["reason"] == "no_api_key"

    @pytest.mark.parametrize(
        "body", [{"balance": "123.5"}, {"balance": 123.5}, {"data": {"balance": "123.5"}}, "123.5"]
    )
    def test_reads_the_balance_and_sends_the_key_only_to_the_saved_url(self, api, body):
        self.configure()
        with self.opener(body) as opened:
            data = api.get(USAGE + "balance/?refresh=1").json()
        assert data["available"] is True and data["balance"] == "123.50"
        request = opened.call_args.args[0]
        assert request.full_url == f"https://sms.example.net/balance?api_key={SECRET}"
        assert SECRET not in json.dumps(data)

    def test_answers_are_cached_for_a_minute(self, api):
        self.configure()
        with self.opener({"balance": "5"}) as opened:
            api.get(USAGE + "balance/")
            api.get(USAGE + "balance/")
        assert opened.call_count == 1

    def test_failures_degrade_quietly_and_never_show_the_key(self, api):
        self.configure()
        with self.opener(error=OSError(f"boom {SECRET}")):
            data = api.get(USAGE + "balance/?refresh=1").json()
        assert data == {"available": False, "reason": "unreachable"}
        with self.opener({"unexpected": True}):
            assert api.get(USAGE + "balance/?refresh=1").json()["reason"] == "unexpected_response"


def test_period_helper_defaults_to_the_current_month():
    from apps.verification import usage_admin

    first, last = usage_admin.default_period()
    assert first.day == 1 and first <= last and isinstance(first, date)
