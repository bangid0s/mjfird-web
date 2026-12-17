import assert from "node:assert/strict";
import test from "node:test";
import { groupByYear, splitTimeline } from "@/lib/timeline";

const e = (year: string, label = year) => ({ year, label });

test("groupByYear merges neighbouring entries of the same year", () => {
  const groups = groupByYear([e("2026", "a"), e("2026", "b"), e("2025", "c"), e("2025", "d"), e("2024", "e")]);
  assert.deepEqual(
    groups.map((g) => [g.year, g.items.map((i) => i.label)]),
    [
      ["2026", ["a", "b"]],
      ["2025", ["c", "d"]],
      ["2024", ["e"]],
    ],
  );
});

test("groupByYear keeps order and does not merge a year that recurs later", () => {
  const groups = groupByYear([e("2025", "a"), e("2024", "b"), e("2025", "c")]);
  assert.deepEqual(groups.map((g) => g.year), ["2025", "2024", "2025"]);
});

test("groupByYear ignores stray whitespace around the year", () => {
  assert.equal(groupByYear([e("2025 "), e(" 2025")]).length, 1);
});

test("groupByYear of nothing is nothing", () => {
  assert.deepEqual(groupByYear([]), []);
});

test("splitTimeline still puts newest first when given oldest first", () => {
  const { recent } = splitTimeline([e("2019"), e("2020"), e("2021")], 2);
  assert.deepEqual(recent.map((i) => i.year), ["2021", "2020"]);
});
