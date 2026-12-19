"""Read-only internal view for support/operations. Hashes are never displayed."""

from django.contrib import admin

from .models import OtpCode, VerificationToken


class ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(OtpCode)
class OtpCodeAdmin(ReadOnlyAdmin):
    list_display = (
        "id",
        "mobile_number",
        "purpose",
        "created_at",
        "expires_at",
        "used_at",
        "invalidated_at",
        "failed_attempts",
    )
    list_filter = ("purpose", "language")
    search_fields = ("mobile_number",)
    exclude = ("otp_hash",)
    ordering = ("-created_at",)


@admin.register(VerificationToken)
class VerificationTokenAdmin(ReadOnlyAdmin):
    list_display = ("id", "mobile_number", "purpose", "created_at", "expires_at", "used_at")
    list_filter = ("purpose",)
    search_fields = ("mobile_number",)
    exclude = ("token_hash",)
    ordering = ("-created_at",)


from .models import SmsLog, SmsRecharge  # noqa: E402


@admin.register(SmsLog)
class SmsLogAdmin(ReadOnlyAdmin):
    list_display = ("id", "created_at", "phone_masked", "purpose", "status", "parts", "cost")
    list_filter = ("purpose", "status")
    search_fields = ("phone_masked",)
    ordering = ("-created_at",)


@admin.register(SmsRecharge)
class SmsRechargeAdmin(ReadOnlyAdmin):
    list_display = ("id", "paid_on", "amount", "note")
    ordering = ("-paid_on",)
