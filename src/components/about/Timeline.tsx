"use client";

import { useState } from "react";
import { groupByYear, splitTimeline } from "@/lib/timeline";

type Entry = { year: string; label: string; detail: string };

/*
  One row per year, not per entry: a busy year ("2025" — four roles) prints
  its date once, with its roles stacked beside it, instead of the same year
  running down the margin four times. On a wide screen the year stays pinned
  while its roles scroll past.
*/
function YearGroup({ year, items }: { year: string; items: Entry[] }) {
  return (
    <li className="grid grid-cols-[4.5rem_1fr] gap-6 border-t border-line py-7 sm:grid-cols-[9rem_1fr] sm:py-8">
      <span className="mono-meta self-start pt-1 text-accent-strong lg:sticky lg:top-28">{year}</span>
      <ul className="flex flex-col gap-6">
        {items.map((item, i) => (
          <li key={`${item.label}-${i}`} className="relative">
            <h3 className="display-sm">{item.label}</h3>
            {item.detail && (
              <p className="mt-1.5 max-w-2xl text-body-sm text-pretty text-ink-muted">{item.detail}</p>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

/** Newest first; older history is one click away so the page is not thirteen rows long. */
export default function Timeline({ items }: { items: Entry[] }) {
  const [open, setOpen] = useState(false);
  const { recent, older } = splitTimeline(items);
  // Grouped after the split so a year that straddles it joins up when the
  // rest of the history opens, rather than printing twice.
  const groups = groupByYear(open ? [...recent, ...older] : recent);

  return (
    <div className="flex flex-col">
      <ol className="flex flex-col border-b border-line">
        {groups.map((group, i) => (
          <YearGroup key={`${group.year}-${i}`} year={group.year} items={group.items} />
        ))}
      </ol>
      {older.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-6 self-start border border-ink px-5 py-3 text-body-sm font-medium text-ink transition-colors duration-[var(--duration-fast)] hover:bg-ink hover:text-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {open ? "Show less" : `Show full history (${older.length} more)`}
        </button>
      )}
    </div>
  );
}
