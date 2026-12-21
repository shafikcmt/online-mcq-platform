"""Send an SMS and write its usage record (the SMS usage and cost log).

Every SMS the system sends goes through ``send_logged``. The record holds the masked number, the
purpose, the size of the message, the billed parts, the rate and cost, and the gateway's answer. It
never holds the message text, so an OTP code is never stored. A problem while writing the record is
logged and swallowed: it must never stop (or retry) an SMS that was already sent.
"""

import logging
import re
from decimal import Decimal

from django.db import transaction

from apps.core.phone import mask_mobile

from ..models import DEFAULT_RATE_PER_PART, SmsGatewaySettings, SmsLog, SmsStatus
from .base import SmsResult, get_sms_provider
from .bulksmsbd import RESPONSE_MEANINGS
from .parts import count_sms_parts

logger = logging.getLogger(__name__)

RESPONSE_MAX = 255
COST_PLACES = Decimal("0.0001")
_CODE = re.compile(r"code (\d{1,6})")


def current_rate() -> Decimal:
    """The per-part rate set on the gateway page (0.35 until the admin saves another one)."""
    row = SmsGatewaySettings.load()
    return row.rate_per_part if row is not None else DEFAULT_RATE_PER_PART


def cost_of(parts: int, rate: Decimal) -> Decimal:
    return (Decimal(parts) * Decimal(rate)).quantize(COST_PLACES)


def _success_text(provider: str, result: SmsResult) -> str:
    code = result.response_code
    meaning = RESPONSE_MEANINGS.get(code, "") if provider != "mock" else "not sent (mock provider)"
    head = f"{code}: {meaning}" if code and meaning else (code or "accepted")
    return f"{head} (message {result.message_id})"[:RESPONSE_MAX]


def _failure_text(exc: Exception) -> str:
    # Provider errors never carry secrets by design (see base.py); the text is kept short.
    text = str(exc) or type(exc).__name__
    found = _CODE.search(text)
    meaning = RESPONSE_MEANINGS.get(found.group(1)) if found else None
    if meaning and meaning not in text:
        text = f"{text} - {meaning}"
    return text[:RESPONSE_MAX]


def send_logged(to: str, message: str, *, purpose: str, user_id: int | None = None) -> SmsResult:
    """Send ``message`` to the E.164 number ``to`` and record the attempt. Re-raises send errors."""
    size = count_sms_parts(message)
    rate = current_rate()
    provider_name = ""
    try:
        provider = get_sms_provider()
        name = getattr(provider, "name", "")
        provider_name = name if isinstance(name, str) else ""
        result = provider.send(to, message)
    except Exception as exc:
        _record(
            to, purpose, SmsStatus.FAILED, size, rate, provider_name, _failure_text(exc), user_id
        )
        raise
    _record(
        to,
        purpose,
        SmsStatus.SUCCESS,
        size,
        rate,
        provider_name,
        _success_text(provider_name, result),
        user_id,
    )
    return result


def _record(to, purpose, status, size, rate, provider, response, user_id) -> None:
    try:
        with (
            transaction.atomic()
        ):  # a savepoint: a failed insert must not poison the caller's transaction
            SmsLog.objects.create(
                phone_masked=mask_mobile(to),
                purpose=purpose,
                status=status,
                encoding=size.encoding,
                message_length=size.length,
                parts=size.parts,
                rate_per_part=rate,
                cost=cost_of(size.parts, rate) if status == SmsStatus.SUCCESS else Decimal("0"),
                provider=provider,
                provider_response=response,
                user_id=user_id,
            )
    except Exception:  # noqa: BLE001 — the SMS itself is already sent; never fail it over a log row
        logger.exception("Could not write the SMS usage log (purpose=%s)", purpose)
