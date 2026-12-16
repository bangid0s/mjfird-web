import assert from "node:assert/strict";
import test from "node:test";
import { normalizeNavHref, partitionNavLinks } from "./nav-links";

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

test("partitionNavLinks keeps one extra link on the bar, more go to overflow", () => {
  const links = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `L${i}`, href: `/l${i}` }));
  assert.equal(partitionNavLinks(links(7), 6).primary.length, 7);
  assert.equal(partitionNavLinks(links(7), 6).overflow.length, 0);
  const eight = partitionNavLinks(links(8), 6);
  assert.equal(eight.primary.length, 6);
  assert.deepEqual(eight.overflow.map((l) => l.href), ["/l6", "/l7"]);
});
