import assert from "node:assert/strict";
import test from "node:test";
import { normalizeNavHref } from "./nav-links";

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
