export type NavLink = { label: string; href: string };

/**
 * The bar shows the first `max` links; the rest go to a "More" menu (desktop)
 * and the sheet (phone). One link over the limit still fits on the bar: a
 * "More" menu holding a single link would hide it for nothing.
 */
export function partitionNavLinks(links: NavLink[], max = 5): { primary: NavLink[]; overflow: NavLink[] } {
  const seen = new Set<string>();
  const unique = links.filter((l) => {
    if (seen.has(l.href)) return false;
    seen.add(l.href);
    return true;
  });
  if (unique.length <= max + 1) return { primary: unique, overflow: [] };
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
