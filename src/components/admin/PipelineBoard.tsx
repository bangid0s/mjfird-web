import Link from "next/link";
import { cn } from "@/lib/cn";
import type { PipelineColumn } from "@/lib/admin/pipeline";
import { stuckCount } from "@/lib/admin/pipeline";
import { ArrowRightIcon } from "@/components/admin/AdminIcons";

const MAX_CARDS = 6;

function dayLabel(days: number) {
  if (days === 0) return "today";
  if (days === 1) return "1 day";
  return `${days} days`;
}

/** Read-only kanban: each card opens the order, where the actions live. */
export default function PipelineBoard({
  title,
  columns,
  viewAllHref,
  empty,
}: {
  title: string;
  columns: PipelineColumn[];
  viewAllHref: string;
  empty: string;
}) {
  const total = columns.reduce((n, c) => n + c.cards.length, 0);
  const stuck = stuckCount(columns);

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-body font-semibold text-ink">
          {title}
          {stuck > 0 && (
            <span className="bg-accent px-2 py-0.5 text-[12px] font-medium text-accent-ink">
              {stuck} need{stuck === 1 ? "s" : ""} follow-up
            </span>
          )}
        </h2>
        <Link href={viewAllHref} className="group inline-flex items-center gap-1.5 text-body-sm text-ink-muted hover:text-ink">
          View all
          <ArrowRightIcon className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      {total === 0 ? (
        <div className="border border-dashed border-line-strong px-6 py-10 text-center">
          <p className="text-body-sm text-ink-muted">{empty}</p>
        </div>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1 pb-2">
          <ol className="grid auto-cols-[minmax(10.5rem,1fr)] grid-flow-col gap-2">
            {columns.map((col, i) => (
              <li key={col.key} className="flex min-w-0 flex-col border border-line bg-bg-raised">
                <div className="border-b border-line px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-sm font-medium text-ink">
                      <span className="mr-1.5 font-mono text-[11px] text-ink-faint">{String(i + 1).padStart(2, "0")}</span>
                      {col.label}
                    </span>
                    <span className={cn("font-mono text-[12px]", col.cards.length ? "text-ink" : "text-ink-faint")}>{col.cards.length}</span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-ink-faint">{col.hint}</p>
                </div>
                <ul className="flex flex-col gap-2 p-2">
                  {col.cards.length === 0 && <li className="px-1 py-3 text-center text-[12px] text-ink-faint">—</li>}
                  {col.cards.slice(0, MAX_CARDS).map((card) => (
                    <li key={card.id}>
                      <Link
                        href={card.href}
                        className={cn(
                          "flex flex-col gap-1 border bg-bg px-2.5 py-2 transition-colors hover:border-line-strong",
                          card.stuck ? "border-accent" : "border-line",
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[12px] text-ink-muted">{card.ref}</span>
                          {card.amount && <span className="font-mono text-[12px] text-ink-faint">{card.amount}</span>}
                        </span>
                        <span className="truncate text-body-sm font-medium text-ink">{card.who}</span>
                        <span className="truncate text-[12px] text-ink-muted">{card.title}</span>
                        <span className={cn("text-[12px]", card.stuck ? "font-medium text-accent" : "text-ink-faint")}>
                          {col.stuckAfter === null
                            ? dayLabel(card.days) === "today"
                              ? "Today"
                              : `${dayLabel(card.days)} ago`
                            : card.stuck
                              ? card.waitingOn === "client"
                                ? `${dayLabel(card.days)} · follow up client`
                                : card.waitingOn === "you"
                                  ? `${dayLabel(card.days)} · your move`
                                  : `${dayLabel(card.days)} · check status`
                              : `${dayLabel(card.days)} in phase`}
                        </span>
                      </Link>
                    </li>
                  ))}
                  {col.cards.length > MAX_CARDS && (
                    <li className="px-1 text-center text-[12px] text-ink-faint">+{col.cards.length - MAX_CARDS} more</li>
                  )}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
