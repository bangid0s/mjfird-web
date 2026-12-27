import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteClientReferences } from "./reference-cleanup-run";

type Row = Record<string, unknown> & { id: string };

/** Like PostgREST: never more than 1,000 rows at a time. */
function paged<T>(rows: () => T[]) {
  const q = {
    order: () => q,
    range: async (from: number, to: number) => ({ data: rows().slice(from, Math.min(to + 1, from + 1000)), error: null }),
  };
  return q;
}

/** Just enough of supabase-js: the file listing, the orders table, and the bucket. */
function fakeSupabase(files: { name: string; created_at: string }[], rows: Row[], stuck: string[] = []) {
  const stored = new Map(files.map((f) => [f.name, { ...f, size: 1000 }]));
  const client = {
    rpc: () => paged(() => [...stored.values()].sort((a, b) => (a.name < b.name ? -1 : 1))),
    from: () => {
      const q = {
        ...paged(() => rows),
        select: () => q,
        update: (patch: Partial<Row>) => ({
          eq: async (_: string, id: string) => (Object.assign(rows.find((r) => r.id === id)!, patch), { error: null }),
        }),
      };
      return q;
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => ({
          data: paths.filter((p) => !stuck.includes(p) && stored.delete(p)).map((name) => ({ name })),
          error: null,
        }),
      }),
    },
  };
  return { db: client as unknown as SupabaseClient, left: () => [...stored.keys()], rows };
}

const SEEN = Date.parse("2026-12-20T12:00:00Z");
const before = "2026-12-20T11:00:00Z";
const after = "2026-12-20T12:30:00Z";
const order = (id: string, status: string, reference_paths: string[], delivery_paths: string[] = []): Row => ({
  id, status, closed_at: null, reference_paths, delivery_paths, references_purged_count: 0,
});

test("deletes one client's references across orders, and nothing else", async () => {
  const files = ["u1/refs/a.png", "u1/refs/b.png", "u1/refs/loose.png", "u1/deliveries/o1/final.webp", "u2/refs/c.png"];
  const f = fakeSupabase(files.map((name) => ({ name, created_at: before })), [
    order("o1", "completed", ["u1/refs/a.png"], ["u1/deliveries/o1/final.webp"]),
    order("o2", "in_progress", ["u1/refs/b.png"]),
    order("o3", "pending", ["u2/refs/c.png"]),
  ]);
  const result = await deleteClientReferences(f.db, "u1", SEEN);

  assert.deepEqual({ removed: result.removed, bytes: result.bytes, failed: result.failed }, { removed: 3, bytes: 3000, failed: 0 });
  assert.deepEqual(f.left(), ["u1/deliveries/o1/final.webp", "u2/refs/c.png"], "deliveries and other clients stay");
  const [o1, o2, o3] = f.rows;
  assert.deepEqual([o1.reference_paths, o2.reference_paths, o3.reference_paths], [[], [], ["u2/refs/c.png"]]);
  assert.deepEqual(o1.delivery_paths, ["u1/deliveries/o1/final.webp"]);
  assert.equal(o2.references_purged_count, 1, "the order page can say what happened");
  assert.ok(o2.references_purged_at);
  assert.equal(o3.references_purged_at, undefined);
});

test("files uploaded after the page was loaded are kept", async () => {
  const f = fakeSupabase(
    [{ name: "u1/refs/seen.png", created_at: before }, { name: "u1/refs/new.png", created_at: after }],
    [order("o1", "pending", ["u1/refs/seen.png", "u1/refs/new.png"])],
  );
  assert.equal((await deleteClientReferences(f.db, "u1", SEEN)).removed, 1);
  assert.deepEqual(f.left(), ["u1/refs/new.png"]);
  assert.deepEqual(f.rows[0].reference_paths, ["u1/refs/new.png"]);
});

test("a file storage couldn't delete stays on its order", async () => {
  const f = fakeSupabase(
    ["u1/refs/a.png", "u1/refs/stuck.png"].map((name) => ({ name, created_at: before })),
    [order("o1", "completed", ["u1/refs/a.png", "u1/refs/stuck.png"])],
    ["u1/refs/stuck.png"],
  );
  const result = await deleteClientReferences(f.db, "u1", SEEN);
  assert.deepEqual([result.removed, result.failed], [1, 1]);
  assert.deepEqual(f.rows[0].reference_paths, ["u1/refs/stuck.png"]);
});

test("more files than one page still go completely", async () => {
  const f = fakeSupabase(
    Array.from({ length: 2345 }, (_, i) => ({ name: `u1/refs/${i}.webp`, created_at: before })),
    [order("o1", "completed", ["u1/refs/7.webp"])],
  );
  assert.equal((await deleteClientReferences(f.db, "u1", SEEN)).removed, 2345);
  assert.deepEqual(f.left(), []);
});

test("an unknown client deletes nothing", async () => {
  const f = fakeSupabase([{ name: "u1/refs/a.png", created_at: before }], [order("o1", "completed", ["u1/refs/a.png"])]);
  assert.equal((await deleteClientReferences(f.db, "u", SEEN)).removed, 0);
  assert.equal(f.left().length, 1);
});
