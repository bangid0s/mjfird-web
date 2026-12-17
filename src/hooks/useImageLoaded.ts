"use client";

import { useCallback, useState } from "react";

/**
 * Whether an <img> has finished loading, for fading art in over a placeholder.
 *
 * Server-rendered images can finish before React hydrates and attaches
 * `onLoad`, so the ref also checks `complete` when the element arrives —
 * otherwise those tiles would wait for a load event that already fired and
 * stay invisible. A broken image counts as "loaded" too, so it never hangs on
 * a shimmer forever.
 */
export function useImageLoaded() {
  const [loaded, setLoaded] = useState(false);

  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete) setLoaded(true);
  }, []);

  const onLoad = useCallback(() => setLoaded(true), []);

  return { loaded, ref, onLoad, onError: onLoad };
}
