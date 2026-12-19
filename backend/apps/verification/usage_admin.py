"""SMS usage and cost for the admin panel: summary, log list, CSV export, recharge ledger, balance.

Reads ``SmsLog`` (written by ``sms/usage.py``) and the ``SmsRecharge`` ledger. Money is Decimal
throughout. Day boundaries are calendar days in ``DASHBOARD_TIME_ZONE`` (Asia/Dhaka), like the
dashboard. "Users registered" counts consumed registration tokens, i.e. registrations that were
completed with an OTP; this module deliberately does not import ``accounts``.
"""

import csv
import io
import json
import logging
import urllib.error
import urllib.request
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import quote
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.services import AuditContext
from apps.core.secret_box import SecretBoxError, decrypt_secret

from .models import (
    OtpPurpose,
    SmsGatewaySettings,
    SmsLog,
    SmsPurpose,
    SmsRecharge,
    SmsStatus,
    VerificationToken,
)
from .sms.http_gateway import _OPENER
from .sms_admin import _money_text, _validate_url

logger = logging.getLogger(__name__)

ZERO = Decimal("0")
EXPORT_LIMIT = 50_000
BALANCE_CACHE_SECONDS = 60
BALANCE_TIMEOUT_SECONDS = 8
LOG_ORDERING = ("id", "created_at", "parts", "cost")
RECHARGE_AUDIT_FIELDS = ("amount", "paid_on", "note")


def _zone() -> ZoneInfo:
    return ZoneInfo(settings.DASHBOARD_TIME_ZONE)


def today_local() -> date:
    return timezone.now().astimezone(_zone()).date()


# --------------------------------------------------------------------------------------
# Periods
# --------------------------------------------------------------------------------------
def default_period() -> tuple[date, date]:
    """This calendar month so far."""
    today = today_local()
    return today.replace(day=1), today


def day_bounds(first: date | None, last: date | None):
    """(start, end) instants covering the whole days ``first``..``last``; None = open end."""
    zone = _zone()
    start = datetime.combine(first, time.min, zone) if first else None
    end = datetime.combine(last + timedelta(days=1), time.min, zone) if last else None
    return start, end


def check_period(first: date, last: date) -> None:
    if first > last:
        raise ValidationError({"to": "The end date cannot be before the start date."})
    if (last - first).days > 366:
        raise ValidationError({"to": "Choose a period of at most one year."})


def _within(queryset, first: date | None, last: date | None, field: str = "created_at"):
    start, end = day_bounds(first, last)
    if start:
        queryset = queryset.filter(**{f"{field}__gte": start})
    if end:
        queryset = queryset.filter(**{f"{field}__lt": end})
    return queryset


# --------------------------------------------------------------------------------------
# Summary
# --------------------------------------------------------------------------------------
def _sums():
    # Aliases are prefixed: an alias may not share a name with a model field (``parts``, ``cost``).
    ok = Q(status=SmsStatus.SUCCESS)
    return {
        "t_sms": Count("id"),
        "t_success": Count("id", filter=ok),
        "t_failed": Count("id", filter=Q(status=SmsStatus.FAILED)),
        "t_parts": Coalesce(Sum("parts"), 0),
        "t_billed_parts": Coalesce(Sum("parts", filter=ok), 0),
        "t_cost": Coalesce(Sum("cost"), ZERO),
    }


def _format(row: dict) -> dict:
    """``t_sms`` -> ``sms`` and so on, with the cost as text."""
    clean = {key.removeprefix("t_"): value for key, value in row.items() if key.startswith("t_")}
    return {**clean, "cost": _money_text(clean["cost"])}


def summary(first: date, last: date) -> dict:
    check_period(first, last)
    logs = _within(SmsLog.objects.all(), first, last)
    totals = _format(logs.aggregate(**_sums()))
    per_purpose = {row["purpose"]: row for row in logs.values("purpose").annotate(**_sums())}
    by_purpose = []
    for purpose, label in SmsPurpose.choices:
        row = per_purpose.get(purpose) or {k: (ZERO if k == "t_cost" else 0) for k in _sums()}
        by_purpose.append({"purpose": purpose, "label": str(label), **_format(row)})

    registration = per_purpose.get(SmsPurpose.REGISTRATION)
    otp_cost = registration["t_cost"] if registration else ZERO
    registered = _within(
        VerificationToken.objects.filter(purpose=OtpPurpose.REGISTRATION, used_at__isnull=False),
        first,
        last,
        field="used_at",
    ).count()
    return {
        "period": {"from": first.isoformat(), "to": last.isoformat()},
        "time_zone": settings.DASHBOARD_TIME_ZONE,
        "rate_per_part": _money_text(current_rate()),
        "totals": totals,
        "by_purpose": by_purpose,
        "registration": {
            "users_registered": registered,
            "otp_sms": registration["t_success"] if registration else 0,
            "otp_cost": _money_text(otp_cost),
            "cost_per_user": _money_text(otp_cost / registered) if registered else None,
        },
    }


def current_rate() -> Decimal:
    from .sms.usage import current_rate as rate

    return rate()


# --------------------------------------------------------------------------------------
# Log list and CSV
# --------------------------------------------------------------------------------------
def filter_logs(queryset, *, first=None, last=None, purpose=None, status=None, search=""):
    queryset = _within(queryset, first, last)
    if purpose:
        queryset = queryset.filter(purpose=purpose)
    if status:
        queryset = queryset.filter(status=status)
    if search:
        condition = Q(phone_masked__icontains=search) | Q(provider_response__icontains=search)
        if search.isdigit():
            condition |= Q(user_id=int(search))
        queryset = queryset.filter(condition)
    return queryset


def _safe_cell(value) -> str:
    """Stop a spreadsheet from running a cell as a formula (a leading = + - @ or control char)."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


CSV_HEADER = (
    "Time (Asia/Dhaka)",
    "Phone (masked)",
    "Purpose",
    "Status",
    "Encoding",
    "Message length",
    "Parts",
    "Rate per part (BDT)",
    "Cost (BDT)",
    "Provider",
    "Provider response",
    "User ID",
)


def export_csv(queryset) -> tuple[str, bool]:
    """CSV text for up to ``EXPORT_LIMIT`` rows and whether more rows were left out."""
    rows = list(queryset[: EXPORT_LIMIT + 1])
    truncated = len(rows) > EXPORT_LIMIT
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(CSV_HEADER)
    zone = _zone()
    for log in rows[:EXPORT_LIMIT]:
        writer.writerow(
            [
                _safe_cell(log.created_at.astimezone(zone).strftime("%Y-%m-%d %H:%M:%S")),
                _safe_cell(log.phone_masked),
                _safe_cell(log.purpose),
                _safe_cell(log.status),
                _safe_cell(log.encoding),
                log.message_length,
                log.parts,
                _safe_cell(_money_text(log.rate_per_part)),
                _safe_cell(_money_text(log.cost)),
                _safe_cell(log.provider),
                _safe_cell(log.provider_response),
                _safe_cell(log.user_id),
            ]
        )
    return "﻿" + out.getvalue(), truncated


def audit_export(ctx: AuditContext, *, rows_hint: int) -> None:
    with transaction.atomic():
        audit.record(
            ctx,
            action="sms_usage.export",
            entity_type="sms.usage",
            entity_id=0,
            summary="SMS usage log exported as CSV",
            metadata={"values": {"rows": rows_hint}},
            allowed_fields=("rows",),
        )


# --------------------------------------------------------------------------------------
# Recharge ledger
# --------------------------------------------------------------------------------------
def ledger_totals() -> dict:
    spent = SmsLog.objects.aggregate(v=Coalesce(Sum("cost"), ZERO))["v"]
    recharged = SmsRecharge.objects.aggregate(v=Coalesce(Sum("amount"), ZERO))["v"]
    return {
        "total_spent": _money_text(spent),
        "total_recharged": _money_text(recharged),
        # Positive: spent more than was recharged (still to be paid). Negative: credit left.
        "balance_due": _money_text(spent - recharged),
    }


def _recharge_values(row: SmsRecharge) -> dict:
    return {"amount": str(row.amount), "paid_on": row.paid_on.isoformat()}


def _check_recharge(amount, paid_on) -> None:
    if amount <= 0:
        raise ValidationError({"amount": "The amount must be more than zero."})
    if paid_on > today_local():
        raise ValidationError({"paid_on": "The date cannot be in the future."})


@transaction.atomic
def create_recharge(*, amount: Decimal, paid_on: date, note: str, ctx: AuditContext) -> SmsRecharge:
    _check_recharge(amount, paid_on)
    row = SmsRecharge.objects.create(
        amount=amount, paid_on=paid_on, note=note, created_by=ctx.actor
    )
    audit.record(
        ctx,
        action="sms_recharge.create",
        entity_type="sms.recharge",
        entity_id=row.pk,
        summary="SMS recharge recorded",
        metadata={"values": _recharge_values(row), "descriptions": ["note"] if note else []},
        allowed_fields=RECHARGE_AUDIT_FIELDS,
    )
    return row


@transaction.atomic
def update_recharge(row_id: int, data: dict, *, ctx: AuditContext) -> SmsRecharge:
    row = SmsRecharge.objects.select_for_update().get(pk=row_id)
    before = _recharge_values(row)
    note_changed = "note" in data and data["note"] != row.note
    for field in ("amount", "paid_on", "note"):
        if field in data:
            setattr(row, field, data[field])
    _check_recharge(row.amount, row.paid_on)
    row.save()
    after = _recharge_values(row)
    changes = {f: {"from": before[f], "to": after[f]} for f in before if before[f] != after[f]}
    if changes or note_changed:
        audit.record(
            ctx,
            action="sms_recharge.update",
            entity_type="sms.recharge",
            entity_id=row.pk,
            summary="SMS recharge changed",
            metadata={
                "changes": changes,
                "changed_fields": [*changes, *(["note"] if note_changed else [])],
            },
            allowed_fields=RECHARGE_AUDIT_FIELDS,
        )
    return row


@transaction.atomic
def delete_recharge(row_id: int, *, ctx: AuditContext) -> None:
    row = SmsRecharge.objects.select_for_update().get(pk=row_id)
    audit.record(
        ctx,
        action="sms_recharge.delete",
        entity_type="sms.recharge",
        entity_id=row.pk,
        summary="SMS recharge deleted",
        metadata={"snapshot": _recharge_values(row)},
        allowed_fields=RECHARGE_AUDIT_FIELDS,
    )
    row.delete()


# --------------------------------------------------------------------------------------
# Live balance (only when the admin saved a balance URL on the gateway page)
# --------------------------------------------------------------------------------------
def _find_balance(body) -> Decimal | None:
    """The number under a ``balance`` key (top level or inside ``data``), or a bare number."""
    if isinstance(body, bool):
        return None
    if isinstance(body, int | float | str):
        try:
            return Decimal(str(body).strip())
        except InvalidOperation:
            return None
    if isinstance(body, dict):
        for key, value in body.items():
            if str(key).lower() == "balance":
                return _find_balance(value)
        return _find_balance(body["data"]) if isinstance(body.get("data"), dict) else None
    return None


def live_balance(*, refresh: bool = False) -> dict:
    """Ask the gateway for the account balance. Never raises and never exposes the key."""
    row = SmsGatewaySettings.load()
    if row is None or not row.balance_url:
        return {"available": False, "reason": "not_configured"}
    if not row.api_key_encrypted:
        return {"available": False, "reason": "no_api_key"}
    cache_key = "sms-balance"
    if not refresh:
        cached = cache.get(cache_key)
        if cached is not None:
            return cached
    result = _fetch_balance(row)
    cache.set(cache_key, result, BALANCE_CACHE_SECONDS)
    return result


def _fetch_balance(row: SmsGatewaySettings) -> dict:
    try:
        _validate_url(row.balance_url)
        key = decrypt_secret(row.api_key_encrypted)
    except (ValidationError, SecretBoxError):
        return {"available": False, "reason": "not_configured"}
    url = row.balance_url.replace("{api_key}", quote(key, safe=""))
    request = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")  # noqa: S310
    try:
        with _OPENER.open(request, timeout=BALANCE_TIMEOUT_SECONDS) as response:  # noqa: S310
            raw = response.read(65536)
        balance = _find_balance(json.loads(raw.decode("utf-8")))
    except (urllib.error.URLError, TimeoutError, OSError):
        return {"available": False, "reason": "unreachable"}
    except (UnicodeDecodeError, ValueError):
        return {"available": False, "reason": "unexpected_response"}
    if balance is None:
        return {"available": False, "reason": "unexpected_response"}
    return {
        "available": True,
        "balance": _money_text(balance),
        "fetched_at": timezone.now().isoformat(),
    }
