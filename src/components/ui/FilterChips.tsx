"use client";

import { useId, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { easeFreeze } from "@/lib/motion";

export default function FilterChips({
  options,
  onChange,
  initial = "All",
  label = "Filter by category",
  counts,
  value,
}: {
  options: string[];
  onChange: (active: string) => void;
  /** Chip selected on first render, e.g. one picked from the URL. */
  initial?: string;
  label?: string;
  /** How many items each chip holds ("All" included), shown beside its name. */
  counts?: Record<string, number>;
  /** Controlled selection, for parents that reset the filter themselves. */
  value?: string;
}) {
  const [own, setActive] = useState(initial);
  const active = value ?? own;
  // Namespaced so two filter rows on one page can't share an indicator.
  const layoutId = `filter-pill-${useId()}`;
  const all = ["All", ...options];

  const select = (option: string) => {
    setActive(option);
    onChange(option);
  };

  return (
    // Scrolls sideways rather than wrapping: a wrapped pill container turns
    // into a blob at phone width. The negative margin lets it bleed into the
    // page gutter so the row reads as scrollable.
    // The mask fades the right edge on a phone so a chip cut by the screen
    // reads as "more this way" rather than as a layout bug.
    <div className="-mx-5 overflow-x-auto pb-1 pl-5 pr-10 [-ms-overflow-style:none] [mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)] [scrollbar-width:none] sm:mx-0 sm:px-0 sm:[mask-image:none] [&::-webkit-scrollbar]:hidden">
      <div
        role="group"
        aria-label={label}
        className="flex w-max items-center border border-line"
      >
        {all.map((option) => {
          const selected = active === option;
          return (
            <button
              key={option}
              type="button"
              onClick={() => select(option)}
              aria-pressed={selected}
              data-cursor="view"
              className={cn(
                "spec relative isolate px-4 py-2.5 whitespace-nowrap transition-colors duration-[var(--duration-fast)]",
                selected ? "text-accent-ink" : "text-ink-muted hover:text-ink",
              )}
            >
              {/*
                `isolate` on the button keeps this behind the label but in
                front of the container's own translucent background — without
                it the accent washes out through the panel behind it.
              */}
              {selected && (
                <motion.span
                  layoutId={layoutId}
                  transition={{ duration: 0.32, ease: easeFreeze }}
                  className="absolute inset-0 -z-10 bg-accent"
                />
              )}
              {option}
              {counts && counts[option] !== undefined && (
                <span
                  className={cn(
                    "ml-1.5 tabular-nums transition-colors duration-[var(--duration-fast)]",
                    selected ? "text-accent-ink/75" : "text-ink-faint",
                  )}
                >
                  {counts[option]}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
