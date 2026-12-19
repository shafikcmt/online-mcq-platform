import { UsageShell } from "@/components/sms-usage/usage-shell";

export default function SmsUsageLayout({ children }: { children: React.ReactNode }) {
  return <UsageShell>{children}</UsageShell>;
}
