"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import SmartImage from "@/components/media/SmartImage";
import { cn } from "@/lib/cn";

export type Still = { url: string; caption: string };

/**
 * The dance stills: the first one large, the rest in a tight grid, each one
 * opening a full-screen viewer. Escape closes, the arrow keys step, and focus
 * returns to the still that opened it.
 */
export default function StillsGrid({ stills }: { stills: Still[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const triggers = useRef<(HTMLButtonElement | null)[]>([]);

  const close = useCallback(() => {
    setOpen((current) => {
      if (current !== null) triggers.current[current]?.focus();
      return null;
    });
  }, []);

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {stills.map((still, i) => {
          // The large first still takes four cells, so it only goes in when the
          // rest fill whole rows of four; otherwise it would leave a hole.
          const feature = i === 0 && stills.length >= 5 && (stills.length - 1) % 4 === 0;
          return (
            <li key={`${still.url}-${i}`} className={cn(feature && "col-span-2 row-span-2")}>
              <button
                ref={(el) => {
                  triggers.current[i] = el;
                }}
                type="button"
                data-cursor="view"
                onClick={() => setOpen(i)}
                aria-label={still.caption ? `Open still: ${still.caption}` : `Open still ${i + 1} of ${stills.length}`}
                className="group relative block aspect-square w-full overflow-hidden bg-bg-raised-2"
              >
                <SmartImage
                  src={still.url}
                  alt={still.caption}
                  sizes={feature ? "(min-width: 640px) 50vw, 100vw" : "(min-width: 640px) 25vw, 50vw"}
                  className="object-cover transition-transform duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] group-hover:scale-[1.04]"
                />
              </button>
            </li>
          );
        })}
      </ul>

      {open !== null && (
        <StillViewer stills={stills} index={open} onIndexChange={setOpen} onClose={close} />
      )}
    </>
  );
}

function StillViewer({
  stills,
  index,
  onIndexChange,
  onClose,
}: {
  stills: Still[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const many = stills.length > 1;
  const next = useCallback(() => onIndexChange((index + 1) % stills.length), [index, stills.length, onIndexChange]);
  const prev = useCallback(
    () => onIndexChange((index - 1 + stills.length) % stills.length),
    [index, stills.length, onIndexChange],
  );

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (many && e.key === "ArrowRight") next();
      else if (many && e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [many, next, prev, onClose]);

  const still = stills[index];
  const control =
    "spec flex h-11 items-center px-4 text-ink-muted transition-colors hover:text-ink";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dance stills"
      // Always the dark sheet, whatever the site theme: photos read best on near-black.
      // These are the dark-theme token values from globals.css.
      style={
        {
          "--color-ink": "#ededea",
          "--color-ink-muted": "#9a9aa1",
          "--color-ink-faint": "#9a9aa1",
          "--color-line": "#2a2a2e",
        } as React.CSSProperties
      }
      className="fixed inset-0 z-[var(--z-modal)] flex flex-col bg-[#0e0e0f] text-ink"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-line px-2 sm:px-4">
        <span className="mono-meta px-3" aria-live="polite">
          {String(index + 1).padStart(2, "0")} / {String(stills.length).padStart(2, "0")}
        </span>
        <button ref={closeRef} type="button" onClick={onClose} className={control}>
          Close
        </button>
      </div>

      <div
        className="relative min-h-0 flex-1"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="pointer-events-none absolute inset-4 sm:inset-10">
          <SmartImage key={still.url} src={still.url} alt={still.caption} sizes="100vw" className="object-contain" />
        </div>
      </div>

      <div className="flex min-h-14 items-center justify-between gap-4 border-t border-line px-2 sm:px-4">
        {many ? (
          <button type="button" onClick={prev} className={control}>
            Previous
          </button>
        ) : (
          <span />
        )}
        <p className="meta min-w-0 truncate text-center">{still.caption}</p>
        {many ? (
          <button type="button" onClick={next} className={control}>
            Next
          </button>
        ) : (
          <span />
        )}
      </div>
    </div>,
    document.body,
  );
}
