"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import FilterChips from "@/components/ui/FilterChips";
import CaseStudyRow from "@/components/work/CaseStudyRow";
import type { Project } from "@/lib/placeholder-data";
import { easeFreeze } from "@/lib/motion";

const ALL = "All";

/*
  /work as a run of case-study rows — fewer, larger, each saying what the
  client needed and what they got — rather than the homepage's grid of
  covers. Someone weighing a year-long contract is checking outcomes and
  range, and a row gives both room to land.
*/
export default function WorkGrid({ projects }: { projects: Project[] }) {
  const [filter, setFilter] = useState(ALL);

  const categories = useMemo(
    () => Array.from(new Set(projects.map((p) => p.category).filter(Boolean))),
    [projects],
  );
  const counts = useMemo(() => {
    const out: Record<string, number> = { [ALL]: projects.length };
    for (const p of projects) if (p.category) out[p.category] = (out[p.category] ?? 0) + 1;
    return out;
  }, [projects]);

  const filtered = filter === ALL ? projects : projects.filter((p) => p.category === filter);

  return (
    <div className="flex flex-col gap-10">
      {categories.length > 1 && (
        <FilterChips options={categories} value={filter} counts={counts} onChange={setFilter} />
      )}

      <p className="sr-only" aria-live="polite">
        {filter === ALL ? `${filtered.length} projects` : `${filtered.length} under ${filter}`}
      </p>

      <div className="flex flex-col gap-14 sm:gap-20">
        <AnimatePresence mode="popLayout" initial={false}>
          {filtered.map((project, i) => (
            <motion.div
              key={project.slug}
              layout
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.34, ease: easeFreeze }}
            >
              <CaseStudyRow project={project} index={i} priority={i === 0} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {filtered.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-[var(--radius-lg)] border border-dashed border-line px-6 py-14 text-center">
          <p className="text-body-sm text-ink-muted">
            {projects.length === 0 ? "Case studies are on their way — check back soon." : `Nothing under “${filter}” yet.`}
          </p>
          {filter !== ALL && (
            <button
              type="button"
              onClick={() => setFilter(ALL)}
              className="border border-line px-5 py-2.5 text-body-sm font-medium text-ink transition-colors duration-[var(--duration-fast)] hover:border-ink"
            >
              Show everything
            </button>
          )}
        </div>
      )}
    </div>
  );
}
