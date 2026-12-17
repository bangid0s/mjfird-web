"use client";

import { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import Stars from "@/components/reviews/Stars";
import VerifiedBadge from "@/components/reviews/VerifiedBadge";
import { isVideoFile, isYouTubeUrl, mediaThumbnail } from "@/lib/media";
import { getYouTubeId, youTubeEmbedUrl } from "@/lib/youtube";
import type { GalleryItem } from "@/lib/data/gallery";
import FlowImage from "@/components/media/FlowImage";
import { cardLabel, fullDate, isClientWork, monthYear } from "@/lib/gallery-view";
import { useImageLoaded } from "@/hooks/useImageLoaded";
import { cn } from "@/lib/cn";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "@/components/gallery/icons";

/** Marks the history entry the viewer adds, so Back closes it. */
const HISTORY_KEY = "galleryViewer";
/** Horizontal travel (px) that counts as a swipe rather than a wobbly tap. */
const SWIPE_MIN = 48;

const FOCUSABLE =
  'a[href], button:not([disabled]), iframe, video[controls], [tabindex]:not([tabindex="-1"])';

/**
 * The artwork, faded in once it has loaded over a quiet spinner, so stepping
 * to a heavy image doesn't leave a blank stage that reads as broken.
 */
function Art({ src, alt }: { src: string; alt: string }) {
  const { loaded, ref, onLoad, onError } = useImageLoaded();
  return (
    <div className="relative flex min-h-[40svh] w-full items-center justify-center">
      {!loaded && (
        <span
          aria-hidden="true"
          className="absolute h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent motion-reduce:animate-none"
        />
      )}
      <FlowImage
        src={src}
        alt={alt}
        sizes="(min-width: 1024px) 60vw, 100vw"
        priority
        imgRef={ref}
        onLoad={onLoad}
        onError={onError}
        className={cn(
          "h-auto max-h-[62svh] w-auto max-w-full select-none object-contain transition-opacity duration-[var(--duration-base)] ease-[var(--ease-freeze)] lg:max-h-[86svh]",
          loaded ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

function isExternal(url: string) {
  return /^https?:\/\//i.test(url);
}

/**
 * Full-screen viewer for a gallery image: the artwork on the left, its story on
 * the right (who it was for, their review, how to order the same, tags), and
 * stacked on a phone. Escape closes, arrows step, the
 * backdrop is a click target, and the page behind is locked from scrolling
 * while it is open — the same contract the case-study gallery uses.
 *
 * Rendered through a portal to `document.body`: the standalone window wrapping
 * the gallery carries a backdrop-filter, which makes it the containing block
 * for `position: fixed` children, and clips them with its own overflow. Left in
 * place the viewer would centre on that frame rather than on the screen.
 */
export default function Lightbox({
  items,
  index,
  onClose,
  onIndexChange,
  showServices = true,
}: {
  items: GalleryItem[];
  index: number;
  onClose: () => void;
  onIndexChange: (next: number) => void;
  /** Off on a service page, where "commission this" would link to itself. */
  showServices?: boolean;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const next = useCallback(
    () => onIndexChange((index + 1) % items.length),
    [index, items.length, onIndexChange],
  );
  const prev = useCallback(
    () => onIndexChange((index - 1 + items.length) % items.length),
    [index, items.length, onIndexChange],
  );

  // Closing from inside the viewer also drops the history entry it added, so
  // Back afterwards leaves the page instead of "closing" nothing.
  const close = useCallback(() => {
    if (window.history.state?.[HISTORY_KEY]) window.history.back();
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "Tab") {
        // Keep Tab inside the viewer: the page behind is inert while it's open.
        const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (!nodes || nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, next, prev]);

  // Opened once: lock the page, add a history entry so a phone's Back button
  // (or a swipe-back) closes the viewer instead of leaving the gallery, and
  // hand focus back to the tile that opened it on the way out.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    // Fill the gap the scrollbar leaves, so the page behind doesn't shift.
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;

    // Guarded so React's dev double-mount doesn't stack two entries.
    if (!window.history.state?.[HISTORY_KEY]) {
      window.history.pushState({ [HISTORY_KEY]: true }, "");
    }
    const onPop = () => onClose();
    window.addEventListener("popstate", onPop);

    closeRef.current?.focus();

    return () => {
      window.removeEventListener("popstate", onPop);
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, []);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || items.length < 2) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Mostly sideways, and far enough: a vertical scroll of the story panel
    // or a pinch never flips the image.
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) next();
    else prev();
  };

  const item = items[index];
  // Only ever rendered after a click, so `document` is always there.
  if (!item) return null;

  const services = showServices ? item.services : [];
  const title = cardLabel(item, showServices);
  const published = fullDate(item.publishedAt);
  const reviewDate = monthYear(item.review?.date);
  const youTubeId = isYouTubeUrl(item.imageUrl) ? getYouTubeId(item.imageUrl) : null;

  // The pieces either side, fetched now so stepping to them is instant.
  const neighbours =
    items.length > 1
      ? [items[(index + 1) % items.length], items[(index - 1 + items.length) % items.length]].filter(
          (n, i, all) => n !== item && all.indexOf(n) === i && !isVideoFile(n.imageUrl) && !isYouTubeUrl(n.imageUrl),
        )
      : [];

  const control =
    "flex h-11 w-11 items-center justify-center bg-bg/80 text-ink-muted backdrop-blur-sm transition-colors duration-[var(--duration-fast)] hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const counter = (
    <span className="font-mono text-label tabular-nums text-ink-muted">
      {String(index + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}
    </span>
  );

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title || "Image viewer"}
      onClick={close}
      // Lenis smooth-scroll hijacks the wheel page-wide; this lets the
      // viewer's own story panel scroll natively.
      data-lenis-prevent
      // Solid, not blurred: a backdrop-filter here would become the containing
      // block for the fixed close/arrow buttons and scroll them away on a phone.
      className="fixed inset-0 z-[var(--z-modal)] overflow-y-auto overscroll-contain bg-bg motion-safe:animate-[page-enter_var(--duration-base)_var(--ease-freeze)_both]"
    >
      {/* Top bar: where you are in the set, and the way out. */}
      {/* Solid strip on a phone, where the story scrolls up underneath it. */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="fixed inset-x-0 top-0 z-10 flex items-center justify-between bg-bg p-3 sm:p-5 lg:pointer-events-none lg:bg-transparent"
      >
        {items.length > 1 ? <span className="bg-bg/80 px-3 py-2 backdrop-blur-sm">{counter}</span> : <span />}
        <button
          ref={closeRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            close();
          }}
          aria-label="Close viewer"
          className={cn(control, "lg:pointer-events-auto")}
        >
          <CloseIcon />
        </button>
      </div>

      {items.length > 1 && (
        <>
          {/* Desktop: arrows at the stage's sides. */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              prev();
            }}
            aria-label="Previous image"
            className={cn(control, "fixed left-4 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 lg:flex")}
          >
            <ChevronLeftIcon />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              next();
            }}
            aria-label="Next image"
            className={cn(control, "fixed right-4 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 lg:flex")}
          >
            <ChevronRightIcon />
          </button>

          {/* Phone/tablet: a thumb-reach bar instead of arrows over the art. */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 z-10 flex items-center justify-between border-t border-line bg-bg p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                prev();
              }}
              aria-label="Previous image"
              className={control}
            >
              <ChevronLeftIcon />
            </button>
            <span className="text-body-sm text-ink-faint">Swipe to browse</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                next();
              }}
              aria-label="Next image"
              className={control}
            >
              <ChevronRightIcon />
            </button>
          </div>
        </>
      )}

      {neighbours.length > 0 && (
        <div aria-hidden="true" className="hidden">
          {neighbours.map((n) => (
            <FlowImage key={n.id} src={mediaThumbnail(n.imageUrl)} sizes="(min-width: 1024px) 60vw, 100vw" priority />
          ))}
        </div>
      )}

      <div className="flex min-h-full items-center justify-center px-4 pb-24 pt-20 sm:px-16 lg:py-16">
        <div
          onClick={(e) => e.stopPropagation()}
          className="grid w-full max-w-7xl items-start gap-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-12"
        >
          {/* The art: as large as the screen allows, never cropped. */}
          <div
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            className="flex touch-pan-y items-center justify-center lg:sticky lg:top-16"
          >
            {youTubeId ? (
              <div className="relative aspect-video w-full">
                <iframe
                  key={item.id}
                  src={youTubeEmbedUrl(youTubeId, { autoplay: true })}
                  title={title || "Video"}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  className="absolute inset-0 h-full w-full border-0"
                />
              </div>
            ) : isVideoFile(item.imageUrl) ? (
              <video
                key={item.id}
                src={item.imageUrl}
                controls
                autoPlay
                playsInline
                className="max-h-[62svh] w-auto max-w-full lg:max-h-[86svh]"
              />
            ) : (
              <Art key={item.id} src={mediaThumbnail(item.imageUrl)} alt={item.title || title || ""} />
            )}
          </div>

          {/* The story: who it was for, what they said, how to order the same. */}
          <aside className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              {title && <h2 className="display-sm text-pretty">{title}</h2>}
              {item.clientName && <p className="mono-meta text-ink-muted">Made for {item.clientName}</p>}
              {isClientWork(item) && (
                <span className="inline-flex w-fit items-center gap-1.5 border border-line bg-bg-raised px-2.5 py-1 font-body text-[12px] font-medium text-ink">
                  <span aria-hidden="true" className="grid h-3.5 w-3.5 place-items-center bg-accent text-accent-ink">
                    <CheckIcon />
                  </span>
                  Client commission
                </span>
              )}
            </div>

            {item.review && (
              <blockquote className="flex flex-col gap-3 border border-line bg-bg-raised p-5">
                <div className="flex items-center gap-3">
                  {item.review.rating ? <Stars rating={item.review.rating} /> : null}
                  {reviewDate && <span className="text-body-sm text-ink-muted">{reviewDate}</span>}
                </div>
                <p className="whitespace-pre-line text-body-sm leading-relaxed text-pretty text-ink">
                  &ldquo;{item.review.quote}&rdquo;
                </p>
                <footer className="flex flex-col gap-1">
                  <span className="text-body-sm text-ink-muted">
                    — {item.review.name}
                    {item.review.role ? `, ${item.review.role}` : ""}
                  </span>
                  {item.review.verified && <VerifiedBadge />}
                </footer>
              </blockquote>
            )}

            {item.caption && <p className="text-body-sm text-pretty text-ink-muted">{item.caption}</p>}

            {services.length > 0 && (
              <div className="flex flex-col gap-3 border-y border-line py-4">
                {services.map((service) => (
                  <Link
                    key={service.id}
                    href={`/services/${service.slug}`}
                    className="group flex flex-col gap-0.5 text-body font-medium text-accent-strong"
                  >
                    <span>
                      Commission me for something similar{" "}
                      <span aria-hidden="true" className="inline-block transition-transform group-hover:translate-x-1">
                        →
                      </span>
                    </span>
                    <span className="text-body-sm font-normal text-ink-muted">{service.title}</span>
                  </Link>
                ))}
              </div>
            )}

            {item.slug && (
              <Link
                href={`/gallery/${item.slug}`}
                className="w-fit border border-line px-5 py-2.5 text-body-sm font-medium text-ink transition-colors duration-[var(--duration-fast)] hover:border-ink"
              >
                Details &amp; order similar →
              </Link>
            )}

            {/* The tile's own click opens this viewer, so an item's link lives here. */}
            {item.linkUrl &&
              (isExternal(item.linkUrl) ? (
                <a
                  href={item.linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-fit bg-accent px-5 py-2.5 text-body-sm font-medium text-accent-ink transition-colors duration-[var(--duration-fast)] hover:bg-accent/85"
                >
                  Visit link ↗
                </a>
              ) : (
                <Link
                  href={item.linkUrl}
                  className="w-fit bg-accent px-5 py-2.5 text-body-sm font-medium text-accent-ink transition-colors duration-[var(--duration-fast)] hover:bg-accent/85"
                >
                  Visit link →
                </Link>
              ))}

            {item.tags.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Tags">
                {item.tags.map((tag) => (
                  <li key={tag} className="border border-line px-3 py-1 text-body-sm text-ink-muted">
                    {tag}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between gap-3 text-body-sm text-ink-faint">
              {published ? <span>Published {published}</span> : <span />}
              {items.length > 1 && (
                <span className="hidden text-body-sm lg:inline">
                  <kbd className="font-mono">←</kbd> <kbd className="font-mono">→</kbd> to browse
                </span>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  );
}
