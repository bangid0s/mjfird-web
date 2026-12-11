import { test } from "node:test";
import assert from "node:assert/strict";
import { commissionPipeline, shopPipeline, stuckCount } from "./admin/pipeline";
import { fillTemplate, commissionTemplatesFor, shopTemplatesFor, firstName } from "./admin/reply-templates";

const NOW = new Date("2026-12-11T12:00:00Z").getTime();
const ago = (days: number) => new Date(NOW - days * 24 * 3600 * 1000).toISOString();

const base = {
  service_title: "Character sheet",
  contact_name: "Alex Doe",
  created_at: ago(1),
  updated_at: ago(1),
  accepted_at: null,
  paid_at: null,
  delivered_at: null,
  completed_at: null,
  work_stages: [] as string[],
  stage_index: 0,
};

test("commissions land in the column of their status and work stage", () => {
  const cols = commissionPipeline(
    [
      { ...base, id: "a", ref: 1, status: "pending" },
      { ...base, id: "b", ref: 2, status: "awaiting_payment", accepted_at: ago(4) },
      { ...base, id: "c", ref: 3, status: "in_progress", work_stages: ["Sketch", "Lineart", "Colour", "Final"], stage_index: 1, updated_at: ago(2) },
      { ...base, id: "d", ref: 4, status: "in_progress", work_stages: ["Sketch", "Lineart", "Coloring", "Final render"], stage_index: 2 },
      { ...base, id: "e", ref: 5, status: "delivered", delivered_at: ago(6) },
      { ...base, id: "f", ref: 6, status: "completed", completed_at: ago(3) },
      { ...base, id: "g", ref: 7, status: "completed", completed_at: ago(40) },
      { ...base, id: "h", ref: 8, status: "declined" },
    ],
    NOW,
  );
  const where = (id: string) => cols.find((c) => c.cards.some((x) => x.id === id))?.label;
  assert.deepEqual(
    cols.map((c) => c.label),
    ["Request", "Waiting payment", "Sketch", "Lineart", "Colour", "Final", "Delivered", "Completed"],
  );
  assert.equal(where("a"), "Request");
  assert.equal(where("b"), "Waiting payment");
  assert.equal(where("c"), "Lineart");
  assert.equal(where("d"), "Colour", "Coloring and Colour share a column");
  assert.equal(where("e"), "Delivered");
  assert.equal(where("f"), "Completed");
  assert.equal(where("g"), undefined, "old completed orders drop off");
  assert.equal(where("h"), undefined, "declined orders are not on the board");
});

test("orders that sit too long in a phase are flagged, stuck first", () => {
  const cols = commissionPipeline(
    [
      { ...base, id: "fresh", ref: 1, status: "awaiting_payment", accepted_at: ago(1) },
      { ...base, id: "old", ref: 2, status: "awaiting_payment", accepted_at: ago(5) },
    ],
    NOW,
  );
  const col = cols.find((c) => c.key === "awaiting_payment")!;
  assert.deepEqual(col.cards.map((c) => [c.id, c.stuck, c.days]), [["old", true, 5], ["fresh", false, 1]]);
  assert.equal(col.cards[0].waitingOn, "client");
  assert.equal(stuckCount(cols), 1);
});

test("a custom stage gets its own column only while someone is in it", () => {
  const cols = commissionPipeline(
    [{ ...base, id: "x", ref: 1, status: "in_progress", work_stages: ["Thumbnail", "Render"], stage_index: 0 }],
    NOW,
  );
  const labels = cols.map((c) => c.label);
  assert.ok(labels.includes("Thumbnail"));
  assert.ok(!labels.includes("Render"));
});

test("shop orders split into unpaid, to ship, shipped and done", () => {
  const o = { contact_email: "b@x.com", total: "12.5", created_at: ago(1), paid_at: ago(1), shipped_at: null };
  const cols = shopPipeline(
    [
      { ...o, id: "u", ref: 1, status: "awaiting_payment", fulfillment_status: null, paid_at: null, created_at: ago(3) },
      { ...o, id: "t", ref: 2, status: "paid", fulfillment_status: "unfulfilled", paid_at: ago(4) },
      { ...o, id: "s", ref: 3, status: "paid", fulfillment_status: "shipped", shipped_at: ago(2) },
      { ...o, id: "d", ref: 4, status: "paid", fulfillment_status: null },
      { ...o, id: "r", ref: 5, status: "refunded", fulfillment_status: null },
    ],
    NOW,
  );
  const where = (id: string) => cols.find((c) => c.cards.some((x) => x.id === id))?.key;
  assert.equal(where("u"), "unpaid");
  assert.equal(where("t"), "to_ship");
  assert.equal(where("s"), "shipped");
  assert.equal(where("d"), "done");
  assert.equal(where("r"), undefined);
  assert.equal(stuckCount(cols), 2, "3 days unpaid and 4 days unshipped are both overdue");
  assert.equal(cols[1].cards[0].amount, "$12.50");
});

test("templates fill in names and links, and drop lines with nothing to say", () => {
  const out = fillTemplate("Hi {client}!\nPay here: {payment_link}\n{delivery_link}\n\nThanks, {artist}", {
    client: "Alex",
    artist: "M.J Fird",
  });
  assert.equal(out, "Hi Alex!\n\nThanks, M.J Fird");
  assert.equal(fillTemplate("Order {ref} is ready.", { ref: "#12" }), "Order #12 is ready.");
  assert.equal(fillTemplate("Thanks for {service}!", {}), "Thanks for!");
  assert.equal(firstName("  Alex   Doe "), "Alex");
});

test("the current status's templates come first", () => {
  const groups = commissionTemplatesFor("delivered");
  assert.equal(groups[0].group, "Delivered");
  assert.equal(groups.length, 5);
  assert.deepEqual(commissionTemplatesFor("declined").map((g) => g.group)[0], "New request");
  assert.equal(shopTemplatesFor({ status: "paid", fulfillment_status: "shipped" })[0].id, "shop-shipped");
  assert.equal(shopTemplatesFor({ status: "refunded", fulfillment_status: null }).length, 0);
});
