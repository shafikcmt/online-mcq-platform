from django.urls import path

from .admin_api import GatewayAdminView, PresetsAdminView, TestSmsAdminView
from .usage_api import (
    RechargeDetailView,
    RechargeListCreateView,
    UsageBalanceView,
    UsageLogExportView,
    UsageLogListView,
    UsageSummaryView,
)

admin_urlpatterns = [
    path("sms/gateway/", GatewayAdminView.as_view(), name="sms-gateway"),
    path("sms/presets/", PresetsAdminView.as_view(), name="sms-presets"),
    path("sms/test/", TestSmsAdminView.as_view(), name="sms-test"),
    # SMS usage and cost
    path("sms/usage/summary/", UsageSummaryView.as_view(), name="sms-usage-summary"),
    path("sms/usage/balance/", UsageBalanceView.as_view(), name="sms-usage-balance"),
    path("sms/usage/logs/", UsageLogListView.as_view(), name="sms-usage-logs"),
    path("sms/usage/logs/export/", UsageLogExportView.as_view(), name="sms-usage-export"),
    path("sms/usage/recharges/", RechargeListCreateView.as_view(), name="sms-recharges"),
    path("sms/usage/recharges/<int:pk>/", RechargeDetailView.as_view(), name="sms-recharge"),
]
