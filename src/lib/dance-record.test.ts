import { test } from "node:test";
import assert from "node:assert/strict";
import { isWin, splitDanceResult } from "./dance-record";

test("dance result: splits at the first dash of any kind", () => {
  assert.deepEqual(splitDanceResult("1st — 2v2"), { headline: "1st", detail: "2v2" });
  assert.deepEqual(splitDanceResult("Judge - Kids 1v1"), { headline: "Judge", detail: "Kids 1v1" });
  assert.deepEqual(splitDanceResult("Top 8 – 1v1 — Bboy"), { headline: "Top 8", detail: "1v1 — Bboy" });
});

test("dance result: no dash means the whole text is the headline", () => {
  assert.deepEqual(splitDanceResult(" Workshop "), { headline: "Workshop", detail: "" });
  assert.deepEqual(splitDanceResult("Founder & host"), { headline: "Founder & host", detail: "" });
  assert.deepEqual(splitDanceResult(""), { headline: "", detail: "" });
  // A hyphen inside a word is not a separator.
  assert.deepEqual(splitDanceResult("Co-host"), { headline: "Co-host", detail: "" });
});

test("dance result: only first places count as wins", () => {
  for (const win of ["1st", "1st place", "Champion", "winner"]) assert.equal(isWin(win), true, win);
  for (const other of ["2nd", "Finalist", "Top 8", "11th", ""]) assert.equal(isWin(other), false, other);
});
