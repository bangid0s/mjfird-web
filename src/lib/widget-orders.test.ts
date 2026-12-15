import { test } from "node:test";
import assert from "node:assert/strict";
import { widgetFeed, firstName } from "./widget-orders";

const NOW = Date.parse("2026-12-15T10:00:00Z");
const base = {
  service_title: "DnD Character Art",
  contact_name: "Jane Doe",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-10T00:00:00Z",
  accepted_at: null,
  paid_at: "2026-12-02T00:00:00Z",
  delivered_at: null,
  completed_at: null,
  delivery_days: 14,
  sharing: "public",
  work_stages: ["Sketch", "Lineart", "Colour", "Final"],
  stage_index: 1,
};

test("in-progress order shows first name, stage and due date, nothing private", () => {
  const feed = widgetFeed([{ ...base, ref: 7, status: "in_progress" } as never], NOW);
  assert.equal(feed.orders.length, 1);
  const o = feed.orders[0];
  assert.equal(o.name, "Jane");
  assert.equal(o.stage, 1);
  assert.deepEqual(o.stages, ["Sketch", "Lineart", "Colour", "Final"]);
  assert.equal(o.due, "2026-12-16");
  assert.deepEqual(Object.keys(o).sort(), ["due", "name", "ref", "service", "since", "stage", "stages", "status"]);
});

test("NDA orders hide name and service", () => {
  const o = widgetFeed([{ ...base, ref: 8, status: "in_progress", sharing: "nda" } as never], NOW).orders[0];
  assert.equal(o.name, "Private");
  assert.equal(o.service, "Private order");
});

test("declined, cancelled and old completed orders are left out", () => {
  const feed = widgetFeed([
    { ...base, ref: 1, status: "declined" },
    { ...base, ref: 2, status: "cancelled" },
    { ...base, ref: 3, status: "completed", completed_at: "2026-11-01T00:00:00Z" },
    { ...base, ref: 4, status: "completed", completed_at: "2026-12-12T00:00:00Z" },
  ] as never, NOW);
  assert.deepEqual(feed.orders.map((o) => o.ref), [4]);
});

test("active orders come before delivered ones", () => {
  const feed = widgetFeed([
    { ...base, ref: 1, status: "delivered", delivered_at: "2026-12-14T00:00:00Z" },
    { ...base, ref: 2, status: "in_progress" },
    { ...base, ref: 3, status: "pending" },
  ] as never, NOW);
  assert.deepEqual(feed.orders.map((o) => o.ref), [2, 3, 1]);
});

test("firstName falls back when empty", () => {
  assert.equal(firstName("  "), "Client");
  assert.equal(firstName("Ana Maria"), "Ana");
});
