"use client";

import { isVideoFile, isYouTubeUrl, mediaThumbnail } from "@/lib/media";
import type { GalleryItem } from "@/lib/data/gallery";
import { cardLabel, isClientWork } from "@/lib/gallery-view";
import FlowImage from "@/components/media/FlowImage";
import { useImageLoaded } from "@/hooks/useImageLoaded";
import { cn } from "@/lib/cn";
import { CheckIcon, ExpandIcon, PlayIcon } from "@/components/gallery/icons";

// Masonry in reading order: tiles keep their image's own aspect ratio, and are
// dealt across the columns left to right (1, 2, 3 on the top row, 4, 5, 6
// under them) so the pieces at the head of the list — the best ones — share
// the first row. Plain CSS columns would fill top to bottom instead, putting
// piece 2 under piece 1 and pushing piece 3 halfway down the page.
//
// Each card is the artwork with its name underneath, nothing painted over the
// art except a small "Commission" badge on real client work. Three wide
// columns on desktop so each piece reads at a size worth looking at.
const TILE_CLASS =
  "group mb-5 block w-full text-left focus-visible:outline-none motion-safe:animate-[rise_var(--duration-expressive)_var(--ease-freeze)_both] sm:mb-7 lg:mb-8";

/**
 * The artwork, held in a portrait-ish box with a soft shimmer until it has
 * loaded, then shown at its own proportions. Without the box an unloaded image
 * is 0px tall: the columns collapse, every lazy tile counts as "in view" and
 * they all download at once, then the page jumps as they arrive.
 */
function TileImage({ src, alt, priority }: { src: string; alt: string; priority: boolean }) {
  const { loaded, ref, onLoad, onError } = useImageLoaded();
  return (
    <span className={cn("block", !loaded && "aspect-[4/5] motion-safe:animate-pulse bg-bg-raised-2")}>
      <FlowImage
        src={src}
        alt={alt}
        sizes="(min-width: 1024px) 33vw, 50vw"
        priority={priority}
        imgRef={ref}
        onLoad={onLoad}
        onError={onError}
        className={cn(
          "block h-auto w-full transition-[opacity,transform] duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] group-hover:scale-[1.02]",
          loaded ? "opacity-100" : "opacity-0",
        )}
      />
    </span>
  );
}

function Tile({
  href,
  onOpen,
  label,
  index,
  children,
}: {
  href?: string;
  onOpen: () => void;
  label: string;
  index: number;
  children: React.ReactNode;
}) {
  // Tiles settle in a beat apart on first paint and after each filter change
  // (the grid is re-keyed per filter). Capped so a long list never waits.
  const style = { animationDelay: `${Math.min(index, 9) * 45}ms` };
  if (!href) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={label}
        data-cursor="view"
        data-tile-index={index}
        className={TILE_CLASS}
        style={style}
      >
        {children}
      </button>
    );
  }
  return (
    <a
      href={href}
      onClick={(e) => {
        // Let modified clicks (new tab, new window) do what links do.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onOpen();
      }}
      aria-label={label}
      data-cursor="view"
      data-tile-index={index}
      className={TILE_CLASS}
      style={style}
    >
      {children}
    </a>
  );
}

export default function MasonryGrid({
  items,
  onOpen,
  serviceFallback = true,
}: {
  items: GalleryItem[];
  onOpen: (index: number) => void;
  /** Name untitled cards after their service. Off on a service's own page. */
  serviceFallback?: boolean;
}) {
  if (items.length === 0) return null;

  const tile = (item: GalleryItem, i: number, priority: boolean) => {
    const label = cardLabel(item, serviceFallback);
    const video = isVideoFile(item.imageUrl);
    return (
      // A real link to the piece's own page when it has one, so crawlers
      // and new-tab clicks reach /gallery/<slug>. A plain click still
      // opens the viewer in place.
      <Tile
        key={item.id}
        href={item.slug ? `/gallery/${item.slug}` : undefined}
        onOpen={() => onOpen(i)}
        index={i}
        label={label ? `Open: ${label}` : "Open image"}
      >
        <span className="relative block overflow-hidden border border-line bg-bg-raised transition-[border-color,transform] duration-[var(--duration-base)] ease-[var(--ease-freeze)] group-hover:-translate-y-0.5 group-hover:border-ink group-focus-visible:border-accent group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent">
          {video ? (
            <video
              src={item.imageUrl}
              muted
              playsInline
              preload="metadata"
              className="block w-full transition-transform duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] group-hover:scale-[1.02]"
            />
          ) : (
            <TileImage
              src={mediaThumbnail(item.imageUrl)}
              alt={item.title || label || ""}
              priority={priority}
            />
          )}

          {/* Hover/focus cue that the tile opens a larger view. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-2 hidden h-8 w-8 items-center justify-center bg-bg/80 text-ink opacity-0 backdrop-blur-sm transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100 group-focus-visible:opacity-100 sm:right-3 sm:top-3 [@media(hover:hover)]:flex"
          >
            <ExpandIcon />
          </span>

          {isClientWork(item) && (
            <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1.5 bg-black/65 px-2 py-1 font-body text-[11px] font-medium text-white backdrop-blur-sm sm:left-3 sm:top-3 sm:px-2.5 sm:text-[12px]">
              <span aria-hidden="true" className="grid h-3.5 w-3.5 place-items-center bg-accent text-accent-ink">
                <CheckIcon />
              </span>
              Commission
            </span>
          )}

          {(video || isYouTubeUrl(item.imageUrl)) && (
            <span className="pointer-events-none absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center bg-accent pl-1 text-accent-ink">
              <PlayIcon />
            </span>
          )}
        </span>

        {label && (
          <span className="mt-2.5 block truncate font-body text-body-sm font-medium text-ink transition-colors duration-[var(--duration-fast)] group-hover:text-accent-strong sm:text-body">
            {label}
          </span>
        )}
      </Tile>
    );
  };

  // Both layouts ship in the HTML and CSS shows the one that fits, so the
  // order is right on first paint — choosing the count in JS after hydration
  // would visibly reshuffle the desktop grid. The hidden copy's lazy images
  // never download; its few eager ones share the visible copy's `sizes`, so
  // they resolve to the same file and the browser fetches it once.
  return (
    <>
      <Columns items={items} count={2} className="flex gap-3 sm:gap-5 lg:hidden" tile={tile} />
      <Columns items={items} count={3} className="hidden gap-6 lg:flex" tile={tile} />
    </>
  );
}

function Columns({
  items,
  count,
  className,
  tile,
}: {
  items: GalleryItem[];
  count: number;
  className: string;
  tile: (item: GalleryItem, index: number, priority: boolean) => React.ReactNode;
}) {
  const columns: { item: GalleryItem; index: number }[][] = Array.from({ length: count }, () => []);
  items.forEach((item, index) => columns[index % count].push({ item, index }));
  return (
    <div className={className}>
      {columns.map((column, c) => (
        <div key={c} className="flex min-w-0 flex-1 flex-col">
          {/* Only the top row loads eagerly: it's the first thing on screen. */}
          {column.map(({ item, index }) => tile(item, index, index < count))}
        </div>
      ))}
    </div>
  );
}
