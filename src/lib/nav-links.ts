export type NavLink = { label: string; href: string };

/** The bar shows the first few links; everything else overflows into the menu sheet. */
export function partitionNavLinks(links: NavLink[], max = 5): { primary: NavLink[]; overflow: NavLink[] } {
  const seen = new Set<string>();
  const unique = links.filter((l) => {
    if (seen.has(l.href)) return false;
    seen.add(l.href);
    return true;
  });
  return { primary: unique.slice(0, max), overflow: unique.slice(max) };
}

/**
 * A menu path as the admin might type it, made into a site path:
 * "shop", "/shop/", "mjfird.com/shop" and "https://www.mjfird.com/shop" all
 * become "/shop". Links to other sites return "" and are dropped.
 */
export function normalizeNavHref(raw: string, siteHost: string): string {
  let value = raw.trim();
  if (!value) return "";
  const host = siteHost.replace(/^www\./i, "").toLowerCase();
  const absolute = value.match(/^(?:https?:\/\/)?(?:www\.)?([^/?#\s]+\.[^/?#\s]+)(.*)$/i);
  if (absolute && !value.startsWith("/")) {
    if (absolute[1].toLowerCase() !== host) return "";
    value = absolute[2] || "/";
  }
  if (!value.startsWith("/")) {
    if (!/^[\w-]/.test(value)) return "";
    value = `/${value}`;
  }
  if (value.startsWith("//")) return "";
  return value.length > 1 ? value.replace(/\/+$/, "") || "/" : value;
}

/** Public pages that must stay reachable from the footer even when the menu leaves them out. */
const FOOTER_PAGES: NavLink[] = [
  { label: "Gallery", href: "/gallery" },
  { label: "Reviews", href: "/reviews" },
  { label: "Blog", href: "/blog" },
  { label: "Break-Boy", href: "/dance" },
];

/** The footer sitemap: the menu in its own order, then every public page the menu skips. */
export function footerNavLinks(menu: NavLink[]): NavLink[] {
  const { primary } = partitionNavLinks([...menu, ...FOOTER_PAGES], Infinity);
  return primary;
}

/**
 * Whether a menu link is the section being viewed. A section stays lit on its
 * sub-pages (/shop on /shop/cart). The gallery is a tab of Work, so it lights
 * Work, unless the menu carries its own gallery link.
 */
export function isNavActive(pathname: string, href: string, links: NavLink[]): boolean {
  const within = (base: string) => pathname === base || (base !== "/" && pathname.startsWith(`${base}/`));
  if (within(href)) return true;
  return href === "/work" && within("/gallery") && !links.some((l) => l.href === "/gallery");
}
