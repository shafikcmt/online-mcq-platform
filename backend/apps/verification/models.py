"""OTP codes and single-use verification tokens.

This module does not depend on ``accounts``: an OTP can exist before any user
does (registration), and the module never reveals whether an account exists.
"""

from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import TimeStampedModel

LANGUAGE_CODES = [code for code, _name in settings.LANGUAGES]
E164 = r"^\+[1-9][0-9]{7,14}$"


class OtpPurpose(models.TextChoices):
    REGISTRATION = "registration", _("Registration")
    PASSWORD_RESET = "password_reset", _("Password reset")


class OtpCode(TimeStampedModel):
    """One requested code. ``created_at`` is the request time.

    Only an HMAC of the code is stored (see ``hashing.py``) — never the code itself.
    The code is generated inside the SMS worker (``tasks.send_otp_sms``), so
    ``otp_hash`` is empty until the worker runs and the plaintext never passes through
    the web process, the database or the Celery broker.
    """

    mobile_number = models.CharField(_("mobile number"), max_length=20)
    purpose = models.CharField(_("purpose"), max_length=32, choices=OtpPurpose.choices)
    otp_hash = models.CharField(_("OTP hash"), max_length=64, blank=True, default="")
    language = models.CharField(_("language"), max_length=5, choices=settings.LANGUAGES)
    expires_at = models.DateTimeField(_("expires at"))
    used_at = models.DateTimeField(_("used at"), null=True, blank=True)
    # Set when a newer code is issued for the same number + purpose (only the latest works).
    invalidated_at = models.DateTimeField(_("invalidated at"), null=True, blank=True)
    failed_attempts = models.PositiveSmallIntegerField(_("failed attempts"), default=0)
    request_ip = models.GenericIPAddressField(_("request IP"), null=True, blank=True)
    # The account the code is for, when the caller already knows it (a password reset). A plain
    # number, not a link: this module does not depend on ``accounts``. Used by the SMS usage log.
    user_id = models.PositiveBigIntegerField(_("user ID"), null=True, blank=True)

    class Meta:
        verbose_name = _("OTP code")
        verbose_name_plural = _("OTP codes")
        indexes = [
            models.Index(
                fields=["mobile_number", "purpose", "-created_at"],
                name="verif_otp_latest_idx",
            ),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(purpose__in=OtpPurpose.values),
                name="verif_otp_purpose_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(language__in=LANGUAGE_CODES),
                name="verif_otp_language_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(mobile_number__regex=E164),
                name="verif_otp_mobile_e164",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.get_purpose_display()} OTP #{self.pk}"


class VerificationToken(TimeStampedModel):
    """Proof that a mobile number passed OTP verification for one purpose.

    Returned to the client once; only its SHA-256 hash is stored. It is short-lived,
    single-use and NOT a login token. Milestone 2C registration / password reset
    consume it via ``services.consume_verification_token``.
    """

    token_hash = models.CharField(_("token hash"), max_length=64, unique=True)
    mobile_number = models.CharField(_("mobile number"), max_length=20)
    purpose = models.CharField(_("purpose"), max_length=32, choices=OtpPurpose.choices)
    otp = models.OneToOneField(
        OtpCode,
        on_delete=models.CASCADE,
        related_name="verification_token",
        verbose_name=_("OTP code"),
    )
    expires_at = models.DateTimeField(_("expires at"))
    used_at = models.DateTimeField(_("used at"), null=True, blank=True)

    class Meta:
        verbose_name = _("verification token")
        verbose_name_plural = _("verification tokens")
        constraints = [
            models.CheckConstraint(
                condition=models.Q(purpose__in=OtpPurpose.values),
                name="verif_token_purpose_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(mobile_number__regex=E164),
                name="verif_token_mobile_e164",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.get_purpose_display()} token #{self.pk}"


# --------------------------------------------------------------------------------------
# SMS gateway (admin-controlled; one row). The API key is stored encrypted (apps/core/secret_box).
# --------------------------------------------------------------------------------------
DEFAULT_RATE_PER_PART = Decimal("0.35")


class SmsNumberFormat(models.TextChoices):
    WITH_PLUS = "with_plus", _("+8801XXXXXXXXX")
    WITHOUT_PLUS = "without_plus", _("8801XXXXXXXXX")
    LOCAL = "local", _("01XXXXXXXXX")


class SmsGatewaySettings(TimeStampedModel):
    SINGLETON_ID = 1

    id = models.PositiveSmallIntegerField(primary_key=True, default=SINGLETON_ID, editable=False)
    # When False, the environment provider (SMS_PROVIDER) is used instead.
    enabled = models.BooleanField(_("use this gateway"), default=False)
    api_url = models.CharField(_("API URL (https)"), max_length=500, blank=True)
    sender_id = models.CharField(_("sender ID"), max_length=20, blank=True)
    number_format = models.CharField(
        _("number format"),
        max_length=20,
        choices=SmsNumberFormat.choices,
        default=SmsNumberFormat.WITHOUT_PLUS,
    )
    # JSON body: values may contain {api_key} {sender_id} {number} {message}.
    request_template = models.JSONField(_("request body"), default=dict, blank=True)
    success_codes = models.JSONField(_("success codes"), default=list, blank=True)
    retry_codes = models.JSONField(_("retry codes"), default=list, blank=True)
    code_field = models.CharField(_("response code field"), max_length=64, default="response_code")
    # Secret: encrypted at rest, never returned by the API (only the hint).
    api_key_encrypted = models.TextField(blank=True, editable=False)
    api_key_hint = models.CharField(max_length=4, blank=True, editable=False)
    # What the gateway charges per SMS part (non-masking route). Each SMS log row keeps the rate
    # that applied when it was sent, so changing this never alters old records.
    rate_per_part = models.DecimalField(
        _("SMS rate per part (BDT)"), max_digits=8, decimal_places=4, default=DEFAULT_RATE_PER_PART
    )
    # Optional https address that answers with the account balance; ``{api_key}`` is replaced at
    # request time. Blank = the live balance is not shown.
    balance_url = models.CharField(_("balance URL (https)"), max_length=500, blank=True)

    class Meta:
        verbose_name = _("SMS gateway settings")

    @classmethod
    def load(cls):
        """The single row, or None when the admin has never saved it."""
        return cls.objects.filter(pk=cls.SINGLETON_ID).first()


# --------------------------------------------------------------------------------------
# SMS usage and cost: one row per SMS the system sends, and the portal's SMS top-ups.
# --------------------------------------------------------------------------------------
class SmsPurpose(models.TextChoices):
    REGISTRATION = "registration", _("OTP / registration")
    LOGIN = "login", _("Login")
    PASSWORD_RESET = "password_reset", _("Password reset")
    NOTIFICATION = "notification", _("Notification")
    TEST = "test", _("Gateway test")


class SmsStatus(models.TextChoices):
    SUCCESS = "success", _("Success")
    FAILED = "failed", _("Failed")


class SmsLog(TimeStampedModel):
    """One send attempt. Never holds the message text or an OTP code: only its size.

    ``cost`` is parts x the rate that applied at send time, and only for a message the gateway
    accepted (a rejected message is not billed, so it costs 0). ``user_id`` is a plain number, not
    a foreign key, so the row survives the deletion of the account.
    """

    phone_masked = models.CharField(_("phone (masked)"), max_length=24)
    purpose = models.CharField(_("purpose"), max_length=20, choices=SmsPurpose.choices)
    status = models.CharField(_("status"), max_length=10, choices=SmsStatus.choices)
    encoding = models.CharField(_("encoding"), max_length=8)
    message_length = models.PositiveIntegerField(_("message length"))
    parts = models.PositiveSmallIntegerField(_("parts"))
    rate_per_part = models.DecimalField(_("rate per part"), max_digits=8, decimal_places=4)
    cost = models.DecimalField(_("cost (BDT)"), max_digits=12, decimal_places=4, default=0)
    provider = models.CharField(_("provider"), max_length=32, blank=True)
    provider_response = models.CharField(_("provider response"), max_length=255, blank=True)
    user_id = models.PositiveBigIntegerField(_("user ID"), null=True, blank=True, db_index=True)

    class Meta:
        verbose_name = _("SMS log")
        verbose_name_plural = _("SMS logs")
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["-created_at"], name="verif_smslog_created_idx"),
            models.Index(fields=["purpose", "-created_at"], name="verif_smslog_purpose_idx"),
            models.Index(fields=["status", "-created_at"], name="verif_smslog_status_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(purpose__in=SmsPurpose.values), name="verif_smslog_purpose_valid"
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=SmsStatus.values), name="verif_smslog_status_valid"
            ),
            models.CheckConstraint(
                condition=models.Q(cost__gte=0, rate_per_part__gte=0),
                name="verif_smslog_money_not_negative",
            ),
        ]

    def __str__(self) -> str:
        return f"SMS #{self.pk} {self.purpose} {self.status}"


class SmsRecharge(TimeStampedModel):
    """A top-up paid for this portal's SMS, recorded by an admin (the recharge ledger)."""

    amount = models.DecimalField(_("amount (BDT)"), max_digits=12, decimal_places=2)
    paid_on = models.DateField(_("paid on"))
    note = models.CharField(_("note"), max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
        verbose_name=_("recorded by"),
    )

    class Meta:
        verbose_name = _("SMS recharge")
        verbose_name_plural = _("SMS recharges")
        ordering = ["-paid_on", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gt=0), name="verif_smsrecharge_amount_positive"
            ),
        ]

    def __str__(self) -> str:
        return f"Recharge {self.amount} on {self.paid_on}"
