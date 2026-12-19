"use client";

import { PanelError } from "@/components/shell/panel-error";

export default function SmsUsageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <PanelError error={error} reset={reset} />;
}
