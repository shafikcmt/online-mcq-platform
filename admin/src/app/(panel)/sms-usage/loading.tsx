import { ListRowsLoading } from "@/components/content/list-skeleton";
import { Card } from "@/components/ui/card";
import { MESSAGES, translate } from "@/lib/i18n/messages";
import { getLocale } from "@/lib/i18n/server";

/** Body only: the title and tabs come from the layout and stay on screen while a tab loads. */
export default async function Loading() {
  const locale = await getLocale();
  return (
    <Card>
      <ListRowsLoading label={translate(MESSAGES[locale], "common.loading")} />
    </Card>
  );
}
