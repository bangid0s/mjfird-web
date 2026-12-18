"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

export type GalleryImage = { url: string; alt: string };

/**
 * The product page's images: a large view with a thumbnail strip under it.
 * Arrow keys, the prev/next buttons and a swipe all move between images. One
 * image renders like the old single cover, with no controls.
 *
 * Images are never cropped. The stage takes the cover's own aspect ratio (read
 * once it loads; 3:4 until then), so the cover fills it exactly, and it never
 * grows past 85% of the screen height. Other images are fitted inside the same
 * stage, so moving between them doesn't make the page jump.
 */
const FALLBACK_RATIO = 3 / 4;

export default function ProductGallery({ images }: { images: GalleryImage[] }) {
  const [index, setIndex] = useState(0);
  const swipeStart = useRef<number | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const count = images.length;
  const coverUrl = images[0]?.url;

  useEffect(() => {
    if (!coverUrl) return;
    let active = true;
    const probe = new Image();
    const read = () => {
      if (active && probe.naturalWidth && probe.naturalHeight) setRatio(probe.naturalWidth / probe.naturalHeight);
    };
    probe.onload = read;
    probe.src = coverUrl;
    if (probe.complete) read();
    return () => {
      active = false;
      probe.onload = null;
    };
  }, [coverUrl]);

  if (!count) return <div className="aspect-[3/4] bg-bg-raised-2" />;

  const go = (next: number) => setIndex((next + count) % count);
  const current = images[index];
  const stageRatio = ratio ?? FALLBACK_RATIO;
  // Width shrinks for tall images so the height stays within 85svh at the same ratio.
  const stageStyle: CSSProperties = { aspectRatio: stageRatio, maxWidth: `calc(85svh * ${stageRatio})` };

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight") go(index + 1);
    else if (event.key === "ArrowLeft") go(index - 1);
    else return;
    event.preventDefault();
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") swipeStart.current = event.clientX;
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (swipeStart.current === null) return;
    const dx = event.clientX - swipeStart.current;
    swipeStart.current = null;
    if (Math.abs(dx) > 40) go(dx < 0 ? index + 1 : index - 1);
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role={count > 1 ? "region" : undefined}
        aria-roledescription={count > 1 ? "carousel" : undefined}
        aria-label={count > 1 ? "Product images" : undefined}
        tabIndex={count > 1 ? 0 : undefined}
        onKeyDown={count > 1 ? onKeyDown : undefined}
        onPointerDown={count > 1 ? onPointerDown : undefined}
        onPointerUp={count > 1 ? onPointerUp : undefined}
        onPointerCancel={() => (swipeStart.current = null)}
        style={stageStyle}
        className="group relative mx-auto w-full touch-pan-y overflow-hidden bg-bg-raised-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={current.url}
          src={current.url}
          alt={current.alt}
          fetchPriority={index === 0 ? "high" : undefined}
          draggable={false}
          className="h-full w-full select-none object-contain motion-safe:animate-[img-in_220ms_ease-out]"
        />
        {count > 1 ? (
          <>
            <ArrowButton direction="prev" onClick={() => go(index - 1)} />
            <ArrowButton direction="next" onClick={() => go(index + 1)} />
            <span aria-live="polite" className="spec absolute bottom-3 right-3 bg-bg/85 px-2 py-1 tabular-nums text-ink">
              {index + 1} / {count}
            </span>
          </>
        ) : null}
      </div>

      {count > 1 ? (
        <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Choose an image">
          {images.map((image, i) => (
            <li key={`${image.url}-${i}`} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show image ${i + 1} of ${count}`}
                aria-current={i === index ? "true" : undefined}
                className={`block aspect-[3/4] w-16 cursor-pointer overflow-hidden border-2 transition-[border-color,opacity] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:w-20 ${
                  i === index ? "border-accent opacity-100" : "border-transparent opacity-70 hover:opacity-100"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ArrowButton({ direction, onClick }: { direction: "prev" | "next"; onClick: () => void }) {
  const prev = direction === "prev";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={prev ? "Previous image" : "Next image"}
      className={`absolute top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-bg/85 text-ink shadow-sm transition-opacity duration-150 hover:bg-bg focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 ${
        prev ? "left-3" : "right-3"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d={prev ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
      </svg>
    </button>
  );
}
