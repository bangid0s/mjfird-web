"use client";

import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

/*
  Phones only: the running total and the next step, pinned to the bottom of the
  screen while the real button is somewhere else on a long page. It steps aside
  when that button is on screen, so there are never two of them, and at the
  footer, so it never covers the last links.
*/
export default function MobileActionBar({ watch, children }: { watch: RefObject<HTMLElement | null>; children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const targets = [watch.current, document.querySelector("body footer")].filter((el): el is HTMLElement => el !== null);
    const onScreen = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) onScreen.add(entry.target);
        else onScreen.delete(entry.target);
      }
      setVisible(onScreen.size === 0);
    });
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [watch]);

  if (!visible) return null;
  // In <body>, so no animated or transformed ancestor can unpin it.
  return createPortal(
    <div
      role="region"
      aria-label="Your order"
      className="fixed inset-x-0 bottom-0 z-[var(--z-content)] border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] motion-safe:animate-rise lg:hidden"
    >
      <div className="container-page flex items-center justify-between gap-4 py-3">{children}</div>
    </div>,
    document.body,
  );
}
