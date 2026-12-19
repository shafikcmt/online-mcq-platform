import type { Locale } from "@/lib/i18n/messages";

/** Taka from the API's decimal text: at least two decimals, up to four (a rate is 0.35, a cost
 * per user can be 0.525). Display only; never used for arithmetic. */
export function taka(amount: string | null, locale: Locale = "en"): string {
  if (amount === null) return "—";
  const value = Number(amount);
  const digits = new Intl.NumberFormat(locale === "bn" ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(Number.isFinite(value) ? value : 0);
  return `৳ ${digits}`;
}

/** The query string of the CSV export: the log filters, without the page. */
export function exportQuery(state: { search: string; ordering: string; filters: Record<string, string> }): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(state.filters)) if (value) query.set(name, value);
  if (state.search) query.set("search", state.search);
  query.set("ordering", state.ordering);
  return `?${query.toString()}`;
}
