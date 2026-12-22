import assert from "node:assert/strict";
import test from "node:test";
import { footerNavLinks, isNavActive, normalizeNavHref } from "./nav-links";

test("normalizeNavHref turns what an admin types into a site path", () => {
  const host = "mjfird.com";
  assert.equal(normalizeNavHref("/shop", host), "/shop");
  assert.equal(normalizeNavHref("shop", host), "/shop");
  assert.equal(normalizeNavHref(" /shop/ ", host), "/shop");
  assert.equal(normalizeNavHref("https://mjfird.com/shop", host), "/shop");
  assert.equal(normalizeNavHref("https://www.mjfird.com/shop/", host), "/shop");
  assert.equal(normalizeNavHref("mjfird.com", host), "/");
  assert.equal(normalizeNavHref("/", host), "/");
  assert.equal(normalizeNavHref("https://elsewhere.example/shop", host), "");
  assert.equal(normalizeNavHref("//evil.example", host), "");
  assert.equal(normalizeNavHref("", host), "");
});

const menu = [
  { label: "Services", href: "/services" },
  { label: "Work", href: "/work" },
];

test("footerNavLinks keeps pages the menu skips, without repeating or renaming menu links", () => {
  assert.deepEqual(footerNavLinks(menu).map((l) => l.href), ["/services", "/work", "/gallery", "/reviews", "/blog", "/dance"]);
  const withBlog = [{ label: "Journal", href: "/blog" }, ...menu];
  const links = footerNavLinks(withBlog);
  assert.equal(links.filter((l) => l.href === "/blog").length, 1);
  assert.equal(links[0].label, "Journal");
});

test("isNavActive lights a section on its sub-pages, and Work on the gallery", () => {
  assert.equal(isNavActive("/work/some-project", "/work", menu), true);
  assert.equal(isNavActive("/workshop", "/work", menu), false);
  assert.equal(isNavActive("/gallery/some-piece", "/work", menu), true);
  assert.equal(isNavActive("/gallery", "/services", menu), false);
  // A menu with its own gallery link lights that one instead.
  assert.equal(isNavActive("/gallery", "/work", [...menu, { label: "Gallery", href: "/gallery" }]), false);
});
