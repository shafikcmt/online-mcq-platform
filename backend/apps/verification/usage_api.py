"""Admin SMS usage and cost API (``/api/v1/admin/sms/usage/…``): admin session + CSRF + admin role.

- ``GET    summary/?from=&to=``   totals, success vs failed, by purpose, registration OTP cost
- ``GET    balance/``             the live gateway balance (only when a balance URL is configured)
- ``GET    logs/``                the log list (``date_from``, ``date_to``, ``purpose``, ``status``,
                                  ``search``, ``ordering``, ``page``)
- ``GET    logs/export/``         the same filters as a CSV file (at most 50,000 rows)
- ``GET|POST recharges/``         the recharge ledger and its totals / record a top-up
- ``PATCH|DELETE recharges/{id}/``  correct or remove a top-up

The log holds the masked number and the size of each message, never the message or an OTP code.
"""

from datetime import date

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import HttpResponse
from django.utils.dateparse import parse_date
from django.utils.translation import gettext_lazy as _
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import generics, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.services import AuditContext
from apps.core.admin_api import (
    AdminAPIMixin,
    query_choice,
    query_ordering,
    query_search,
    to_drf_validation_error,
)

from . import usage_admin
from .models import SmsLog, SmsPurpose, SmsRecharge, SmsStatus
from .sms_admin import _money_text

INVALID_DATE_MESSAGE = _("Enter a valid date (YYYY-MM-DD).")


def _query_date(request, name: str) -> date | None:
    raw = request.query_params.get(name)
    if raw is None or raw == "":
        return None
    try:
        value = parse_date(raw.strip())
    except ValueError:
        value = None
    if value is None:
        raise serializers.ValidationError({name: [INVALID_DATE_MESSAGE]})
    return value


@extend_schema_field(OpenApiTypes.STR)
class MoneyField(serializers.Field):
    """A Decimal shown as text with at least two decimals ('0.35', '12.50', '0.0525')."""

    def to_representation(self, value):
        return _money_text(value)


class SmsLogSerializer(serializers.ModelSerializer):
    # Plain text, not an enum component: "purpose" is also an OTP field with fewer values.
    purpose = serializers.CharField(read_only=True)
    status = serializers.CharField(read_only=True)
    rate_per_part = MoneyField(read_only=True)
    cost = MoneyField(read_only=True)

    class Meta:
        model = SmsLog
        fields = (
            "id",
            "created_at",
            "phone_masked",
            "purpose",
            "status",
            "encoding",
            "message_length",
            "parts",
            "rate_per_part",
            "cost",
            "provider",
            "provider_response",
            "user_id",
        )
        read_only_fields = fields


class RechargeSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)
    recorded_by = serializers.SerializerMethodField()

    class Meta:
        model = SmsRecharge
        fields = ("id", "amount", "paid_on", "note", "recorded_by", "created_at")
        read_only_fields = ("id", "recorded_by", "created_at")

    def get_recorded_by(self, obj) -> str:
        user = obj.created_by
        return (user.full_name or user.mobile_number) if user else ""

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["amount"] = _money_text(instance.amount)
        return data


def _period(request) -> tuple[date, date]:
    first, last = usage_admin.default_period()
    return _query_date(request, "from") or first, _query_date(request, "to") or last


def _log_queryset(request):
    queryset = usage_admin.filter_logs(
        SmsLog.objects.all(),
        first=_query_date(request, "date_from"),
        last=_query_date(request, "date_to"),
        purpose=query_choice(request, "purpose", SmsPurpose.values),
        status=query_choice(request, "status", SmsStatus.values),
        search=query_search(request),
    )
    return queryset.order_by(*query_ordering(request, usage_admin.LOG_ORDERING, ("-created_at",)))


LOG_PARAMS = [
    OpenApiParameter("date_from", OpenApiTypes.DATE, description="First day (Asia/Dhaka)."),
    OpenApiParameter("date_to", OpenApiTypes.DATE, description="Last day (Asia/Dhaka)."),
    OpenApiParameter(
        "purpose",
        OpenApiTypes.STR,
        description="registration, login, password_reset, notification or test.",
    ),
    OpenApiParameter("status", OpenApiTypes.STR, description="success or failed."),
    OpenApiParameter(
        "search", OpenApiTypes.STR, description="Masked number, response text or user ID."
    ),
    OpenApiParameter("ordering", OpenApiTypes.STR, description="id, created_at, parts, cost."),
]


class UsageSummaryView(AdminAPIMixin, APIView):
    http_method_names = ["get", "options"]

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "from", OpenApiTypes.DATE, description="First day; default: the 1st of this month."
            ),
            OpenApiParameter("to", OpenApiTypes.DATE, description="Last day; default: today."),
        ],
        responses=dict,
    )
    def get(self, request):
        first, last = _period(request)
        try:
            return Response(usage_admin.summary(first, last))
        except DjangoValidationError as exc:
            raise to_drf_validation_error(exc) from exc


class UsageBalanceView(AdminAPIMixin, APIView):
    http_method_names = ["get", "options"]

    @extend_schema(
        parameters=[
            OpenApiParameter("refresh", OpenApiTypes.BOOL, description="Skip the 60 s cache.")
        ],
        responses=dict,
    )
    def get(self, request):
        refresh = request.query_params.get("refresh") in ("1", "true")
        return Response(usage_admin.live_balance(refresh=refresh))


@extend_schema(parameters=LOG_PARAMS)
class UsageLogListView(AdminAPIMixin, generics.ListAPIView):
    serializer_class = SmsLogSerializer

    def get_queryset(self):
        return _log_queryset(self.request)


class UsageLogExportView(AdminAPIMixin, APIView):
    http_method_names = ["get", "options"]

    @extend_schema(parameters=LOG_PARAMS, responses={(200, "text/csv"): OpenApiTypes.STR})
    def get(self, request):
        queryset = _log_queryset(request)
        text, truncated = usage_admin.export_csv(queryset)
        usage_admin.audit_export(
            AuditContext.from_request(request),
            rows_hint=min(queryset.count(), usage_admin.EXPORT_LIMIT),
        )
        response = HttpResponse(text, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = (
            f'attachment; filename="sms-usage-{usage_admin.today_local():%Y%m%d}.csv"'
        )
        response["X-Export-Truncated"] = "true" if truncated else "false"
        response["Cache-Control"] = "no-store"
        return response


class RechargeListCreateView(AdminAPIMixin, generics.ListCreateAPIView):
    serializer_class = RechargeSerializer

    def get_queryset(self):
        return SmsRecharge.objects.select_related("created_by")

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response.data = {**usage_admin.ledger_totals(), **response.data}
        return response

    def perform_create(self, serializer):
        try:
            serializer.instance = usage_admin.create_recharge(
                **serializer.validated_data, ctx=AuditContext.from_request(self.request)
            )
        except DjangoValidationError as exc:
            raise to_drf_validation_error(exc) from exc


class RechargeDetailView(AdminAPIMixin, generics.GenericAPIView):
    serializer_class = RechargeSerializer
    queryset = SmsRecharge.objects.select_related("created_by")
    http_method_names = ["patch", "delete", "options"]

    def patch(self, request, pk):
        row = generics.get_object_or_404(self.get_queryset(), pk=pk)
        serializer = self.get_serializer(row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            row = usage_admin.update_recharge(
                row.pk, serializer.validated_data, ctx=AuditContext.from_request(request)
            )
        except DjangoValidationError as exc:
            raise to_drf_validation_error(exc) from exc
        return Response(self.get_serializer(row).data)

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        row = generics.get_object_or_404(self.get_queryset(), pk=pk)
        usage_admin.delete_recharge(row.pk, ctx=AuditContext.from_request(request))
        return Response(status=status.HTTP_204_NO_CONTENT)
