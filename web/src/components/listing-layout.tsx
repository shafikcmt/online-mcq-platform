import type { LucideIcon } from "lucide-react";
import Link from "next/link";

export type Shortcut = { label: string; href: string; Icon: LucideIcon };

/** The body of a category or group page: the list on the left, aligned with the page title above it,
 * and the shortcuts (past exams, merit list, routine, materials) in a card on the right. On a phone
 * the card goes under the list, as four icons in a row. */
export function ListingLayout({ shortcuts, label, children }: { shortcuts: Shortcut[]; label: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 pb-16 sm:px-6 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start lg:gap-10">
      <div className="flex min-w-0 flex-col gap-8">{children}</div>
      <nav aria-label={label} className="rounded-[1rem] border border-line bg-surface p-4 shadow-sm lg:sticky lg:top-24">
        <p className="mb-3 hidden text-sm font-bold text-ink lg:block" aria-hidden>
          {label}
        </p>
        <ul className="grid grid-cols-4 gap-2 lg:grid-cols-1 lg:gap-1">
          {shortcuts.map(({ label: name, href, Icon }) => (
            <li key={name}>
              <Link
                href={href}
                className="group flex flex-col items-center gap-1.5 rounded-control p-1 text-center text-xs font-medium text-ink-muted transition hover:text-brand-800 sm:text-sm lg:flex-row lg:gap-3 lg:p-2 lg:text-left lg:hover:bg-brand-50"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-brand-700 transition group-hover:border-brand-600 group-hover:bg-brand-50 lg:size-10">
                  <Icon className="size-5" aria-hidden />
                </span>
                {name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
