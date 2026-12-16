"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { easeFreeze } from "@/lib/motion";
import ThemeToggle from "@/components/ui/ThemeToggle";
import ThemedLogo from "@/components/ui/ThemedLogo";
import AccountLink from "@/components/layout/AccountLink";
import NotificationBell from "@/components/layout/NotificationBell";
import SlotBadge from "@/components/slots/SlotBadge";
import type { SlotState } from "@/lib/slots";
import { partitionNavLinks } from "@/lib/nav-links";
import SocialIcon from "@/components/ui/SocialIcon";

type NavLink = { label: string; href: string };

/*
  No pill, no card, no chrome — plain links sitting on the page with a
  hairline under them. The "commission me" call to action lives in the hero
  (set in /admin/pages/home), not on the bar. The active route is marked with a short accent rule rather than a filled
  background.
*/

export default function Nav({
  logoUrl,
  logoUrlLight,
  logoType = "text",
  logoText = "MJFIRD",
  links,
  socials = [],
  slots,
}: {
  logoUrl?: string | null;
  logoUrlLight?: string | null;
  logoType?: "text" | "image";
  logoText?: string;
  links: NavLink[];
  socials?: { label: string; url: string }[];
  slots?: SlotState;
}) {
  const [open, setOpen] = useState(false);
  const [lifted, setLifted] = useState(false);
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const progressRef = useRef<HTMLSpanElement>(null);
  const pathname = usePathname();
  // The bar carries up to six links (seven if that is all there are); the
  // rest sit under "More" on desktop, and in the sheet and the footer.
  // A "More" menu holding a single link would hide it for nothing.
  const { primary, overflow } = partitionNavLinks(links, links.length <= 7 ? 7 : 6);
  const sheetLinks = [...primary, ...overflow];
  // Services is pulled out of the phone list and shown as the CTA button.
  const ctaLink = sheetLinks.find((link) => link.href === "/services");
  const sheetList = sheetLinks.filter((link) => link !== ctaLink);

  // Lenis drives the real scroll position, so a plain scroll listener is still
  // the right signal here. The bar takes a ground as soon as the page moves,
  // and gets out of the way when reading downward.
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setLifted(y > 8);
      setHidden(y > 240 && y > lastY.current);
      lastY.current = y;
      // Reading progress, written straight to the style so scrolling never
      // re-renders the bar.
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`;
      }
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // A route change while the sheet is open should close it. Adjusting during
  // render (rather than in an effect) is React's own pattern for this, and it
  // catches back/forward navigation that never touches a link handler.
  const [sheetRoute, setSheetRoute] = useState(pathname);
  if (sheetRoute !== pathname) {
    setSheetRoute(pathname);
    setOpen(false);
  }

  // Don't let the page scroll behind the mobile sheet.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-[var(--z-nav)] transition-transform duration-[var(--duration-base)] ease-[var(--ease-swing)]",
        hidden && !open && "-translate-y-full",
      )}
    >
      <div
        className={cn(
          "border-b transition-colors duration-[var(--duration-base)] ease-[var(--ease-swing)]",
          "relative",
          lifted || open ? "border-line bg-bg/90 backdrop-blur-md" : "border-transparent",
        )}
      >
        <span
          ref={progressRef}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 -bottom-px h-px origin-left scale-x-0 bg-accent transition-opacity duration-[var(--duration-base)]",
            lifted && !open ? "opacity-100" : "opacity-0",
          )}
        />
        <div className="container-page flex h-[var(--nav-h)] items-center justify-between gap-6">
          <Link
            href="/"
            data-cursor="view"
            aria-label="MJFIRD home"
            className="shrink-0 font-display text-lg font-semibold tracking-[-0.04em] text-ink"
          >
            {logoType === "image" && logoUrl ? (
              <ThemedLogo
                darkUrl={logoUrl}
                lightUrl={logoUrlLight}
                className="h-7 w-auto max-w-[150px] object-contain"
                alt="MJFIRD home"
              />
            ) : (
              logoText
            )}
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-6 lg:flex xl:gap-8">
            {primary.map((link) => {
              // A section stays lit on its sub-pages: /shop on /shop/cart.
              const active = pathname === link.href || (link.href !== "/" && pathname.startsWith(`${link.href}/`));
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  data-cursor="view"
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "label relative py-1 transition-colors duration-[var(--duration-fast)]",
                    active ? "text-ink" : "hover:text-ink",
                  )}
                >
                  {link.label}
                  {active && (
                    <motion.span
                      layoutId="nav-active-rule"
                      transition={{ duration: 0.32, ease: easeFreeze }}
                      className="absolute -bottom-0.5 left-0 h-px w-full bg-accent"
                    />
                  )}
                </Link>
              );
            })}
            {overflow.length > 0 && <MoreMenu links={overflow} pathname={pathname} />}
          </nav>

          <div className="flex shrink-0 items-center gap-4 lg:gap-5">
            {slots && <SlotBadge state={slots} short href="/services" className="hidden xl:inline-flex" />}
            <AccountLink className="hidden lg:inline" />

            <NotificationBell />

            <ThemeToggle />

            <button
              type="button"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center text-ink lg:hidden"
            >
              <span className="relative block h-3 w-5">
                <span
                  className={cn(
                    "absolute left-0 block h-px w-5 bg-current transition-transform duration-[var(--duration-base)] ease-[var(--ease-freeze)]",
                    open ? "top-[6px] rotate-45" : "top-0",
                  )}
                />
                <span
                  className={cn(
                    "absolute left-0 block h-px w-5 bg-current transition-transform duration-[var(--duration-base)] ease-[var(--ease-freeze)]",
                    open ? "top-[6px] -rotate-45" : "top-[11px]",
                  )}
                />
              </span>
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.nav
            aria-label="Mobile"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: easeFreeze }}
            className="flex h-[calc(100svh-var(--nav-h))] flex-col overflow-y-auto border-b border-line bg-bg lg:hidden"
          >
            <div className="container-page flex flex-1 flex-col py-2">
              {sheetList.map((link, i) => {
                const active = pathname === link.href;
                return (
                <motion.div
                  key={link.href}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.42, ease: easeFreeze, delay: 0.04 + i * 0.035 }}
                >
                  <Link
                    href={link.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex items-baseline gap-4 border-b border-line py-4",
                      active ? "text-ink" : "text-ink-muted",
                    )}
                  >
                    <span className="mono-meta w-6 shrink-0">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="display-md flex-1 transition-colors group-active:text-accent">
                      {link.label}
                    </span>
                    {active ? (
                      <span aria-hidden="true" className="h-2 w-2 shrink-0 self-center bg-accent" />
                    ) : (
                      <span aria-hidden="true" className="text-ink-faint">
                        ↗
                      </span>
                    )}
                  </Link>
                </motion.div>
                );
              })}

              {/* On the phone sheet, Services leaves the list and becomes the
                  call to action: a filled accent button under the last link. */}
              {ctaLink && (
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.42, ease: easeFreeze, delay: 0.04 + sheetList.length * 0.035 }}
                  className="pt-6"
                >
                  <Link
                    href={ctaLink.href}
                    onClick={() => setOpen(false)}
                    aria-current={pathname === ctaLink.href ? "page" : undefined}
                    className="flex w-full items-center justify-between gap-4 bg-accent px-5 py-5 text-[#141416] transition-[filter] active:brightness-90"
                  >
                    {/* Dark ink on the orange in both themes; .display-sm would
                        otherwise repaint it with the theme's ink colour. */}
                    <span className="display-sm text-[1.75rem] text-[#141416]">Commission Me</span>
                    <span aria-hidden="true" className="text-[1.5rem]">↗</span>
                  </Link>
                </motion.div>
              )}

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, delay: 0.1 + (sheetList.length + (ctaLink ? 1 : 0)) * 0.035 }}
                className="mt-auto flex flex-col gap-6 pb-8 pt-10"
              >
                {slots && <SlotBadge state={slots} className="self-start" />}
                <AccountLink className="text-ink" onNavigate={() => setOpen(false)} />
              </motion.div>
            </div>

            {/* Socials stay pinned to the bottom of the screen while the sheet
                scrolls, so they are visible as soon as the menu opens. */}
            {socials.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: easeFreeze, delay: 0.16 }}
                className="sticky bottom-0 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)]"
              >
                <ul aria-label="Social profiles" className="container-page flex items-center gap-1 py-2">
                  {socials.map((social) => (
                    <li key={social.url} className="first:-ml-2.5">
                      <a
                        href={social.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={social.label}
                        title={social.label}
                        className="flex h-11 w-11 items-center justify-center text-ink-muted transition-colors active:text-accent"
                      >
                        <SocialIcon url={social.url} label={social.label} className="h-6 w-6" />
                      </a>
                    </li>
                  ))}
                </ul>
              </motion.div>
            )}
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

/* Desktop overflow: links past the bar's limit, so none is ever unreachable. */
function MoreMenu({ links, pathname }: { links: NavLink[]; pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = links.some((link) => link.href === pathname);

  const [route, setRoute] = useState(pathname);
  if (route !== pathname) {
    setRoute(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((v) => !v)}
        data-cursor="view"
        className={cn(
          "label relative inline-flex items-center gap-1.5 py-1 transition-colors duration-[var(--duration-fast)]",
          active || open ? "text-ink" : "hover:text-ink",
        )}
      >
        More
        <span aria-hidden="true" className={cn("text-[9px] transition-transform duration-[var(--duration-fast)]", open && "rotate-180")}>
          ▼
        </span>
        {active && <span className="absolute -bottom-0.5 left-0 h-px w-full bg-accent" />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: easeFreeze }}
            className="absolute left-1/2 top-full mt-4 min-w-48 -translate-x-1/2 border border-line bg-bg py-2 shadow-[var(--shadow-lg)]"
          >
            {links.map((link) => {
              const current = pathname === link.href;
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "label flex items-center justify-between gap-4 px-4 py-2.5 transition-colors hover:bg-bg-raised hover:text-ink",
                      current && "text-ink",
                    )}
                  >
                    {link.label}
                    {current && <span aria-hidden="true" className="h-1.5 w-1.5 bg-accent" />}
                  </Link>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
