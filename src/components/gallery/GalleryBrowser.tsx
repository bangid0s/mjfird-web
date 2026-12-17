"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FilterChips from "@/components/ui/FilterChips";
import MasonryGrid from "@/components/gallery/MasonryGrid";
import Lightbox from "@/components/gallery/Lightbox";
import type { GalleryItem } from "@/lib/data/gallery";

const ALL = "All";

/** Pieces revealed per "Show more" click. */
const PAGE = 24;
/** Below this many, everything shows at once — a button for 6 more is noise. */
const PAGINATE_FROM = 30;

type Filter = { key: string; label: string; matches: (item: GalleryItem) => boolean };

/**
 * The chips filter by commission: one per service the images are samples of,
 * in the order they first appear. Until any image is linked to a service the
 * old tag chips stand in, so the page never loses its filter.
 */
function buildFilters(items: GalleryItem[]): { filters: Filter[]; byService: boolean } {
  const services = new Map<string, string>();
  for (const item of items) for (const s of item.services) if (!services.has(s.slug)) services.set(s.slug, s.title);
  if (services.size > 0) {
    return {
      byService: true,
      filters: [...services].map(([slug, title]) => ({
        key: slug,
        label: title,
        matches: (item) => item.services.some((s) => s.slug === slug),
      })),
    };
  }
  const tags: string[] = [];
  for (const item of items) for (const tag of item.tags) if (!tags.includes(tag)) tags.push(tag);
  return {
    byService: false,
    filters: tags.map((tag) => ({ key: tag, label: tag, matches: (item) => item.tags.includes(tag) })),
  };
}

export default function GalleryBrowser({
  items,
  initialService,
}: {
  items: GalleryItem[];
  /** Service slug from `/gallery?service=…` — a service page's "See works" link. */
  initialService?: string;
}) {
  const { filters, byService } = useMemo(() => buildFilters(items), [items]);
  const startFilter = byService ? filters.find((f) => f.key === initialService) : undefined;

  const [active, setActive] = useState<Filter | undefined>(startFilter);
  // Indexes into the filtered list, so the viewer's prev/next walk what is on
  // screen rather than jumping to images the current filter hides.
  const [open, setOpen] = useState<number | null>(null);

  const filtered = active ? items.filter(active.matches) : items;

  // How many of the filtered pieces are on screen. The viewer still walks the
  // whole filtered set, so stepping past the last tile shows what's next.
  const [shown, setShown] = useState(PAGE);
  const paginated = filtered.length > PAGINATE_FROM;
  const visible = paginated ? filtered.slice(0, shown) : filtered;
  const remaining = filtered.length - visible.length;

  // After "Show more", move focus to the first new tile so a keyboard user
  // carries on from where the list grew instead of from the button.
  const gridRef = useRef<HTMLDivElement>(null);
  const focusFrom = useRef<number | null>(null);
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null) return;
    focusFrom.current = null;
    const tiles = gridRef.current?.querySelectorAll<HTMLElement>("[data-tile-index]");
    const first = Array.from(tiles ?? []).find(
      (t) => Number(t.dataset.tileIndex) === from && t.offsetParent !== null,
    );
    first?.focus({ preventScroll: true });
  }, [shown]);

  const showMore = () => {
    focusFrom.current = visible.length;
    setShown((n) => n + PAGE);
  };

  // "Character Art 12": the chip says how much is behind it before the click.
  const counts = useMemo(() => {
    const out: Record<string, number> = { [ALL]: items.length };
    for (const f of filters) out[f.label] = items.filter(f.matches).length;
    return out;
  }, [items, filters]);

  const choose = (label: string) => {
    const next = filters.find((f) => f.label === label);
    setActive(next);
    setOpen(null);
    setShown(PAGE);
    // Keep the address shareable ("here's my character work") without a
    // navigation: the list is already on the page.
    if (byService) {
      const url = new URL(window.location.href);
      if (next) url.searchParams.set("service", next.key);
      else url.searchParams.delete("service");
      window.history.replaceState(null, "", url);
    }
  };

  return (
    <div className="flex flex-col gap-10">
      {filters.length > 0 && (
        <FilterChips
          options={filters.map((f) => f.label)}
          value={active?.label ?? ALL}
          counts={counts}
          label={byService ? "Filter by commission" : "Filter by category"}
          onChange={choose}
        />
      )}

      {/* Sighted visitors see the grid change; this says so to everyone else. */}
      <p className="sr-only" aria-live="polite">
        {active ? `${filtered.length} under ${active.label}` : `${filtered.length} pieces`}
        {remaining > 0 ? `, showing the first ${visible.length}` : ""}
      </p>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-4 border border-dashed border-line px-6 py-14 text-center">
          <p className="text-body-sm text-ink-muted">Nothing under &ldquo;{active?.label}&rdquo; yet.</p>
          <button
            type="button"
            onClick={() => choose(ALL)}
            className="border border-line px-5 py-2.5 text-body-sm font-medium text-ink transition-colors duration-[var(--duration-fast)] hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Show everything
          </button>
        </div>
      ) : (
        // Re-keyed per filter so the new set settles in rather than snapping.
        <div ref={gridRef} className="flex flex-col gap-10">
          <MasonryGrid key={active?.key ?? ALL} items={visible} onOpen={setOpen} />

          {remaining > 0 && (
            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={showMore}
                className="border border-ink px-7 py-3 text-body-sm font-medium text-ink transition-colors duration-[var(--duration-fast)] hover:bg-ink hover:text-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Show {Math.min(PAGE, remaining)} more
              </button>
              <p className="mono-meta text-ink-faint">
                {visible.length} of {filtered.length}
              </p>
            </div>
          )}
        </div>
      )}

      {open !== null && (
        <Lightbox
          items={filtered}
          index={open}
          onClose={() => setOpen(null)}
          onIndexChange={setOpen}
        />
      )}
    </div>
  );
}
