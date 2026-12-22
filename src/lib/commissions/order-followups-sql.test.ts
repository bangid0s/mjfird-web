import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../../../supabase/migrations/0064_order_followups.sql", import.meta.url), "utf8");
const ID = "11111111-1111-4111-8111-111111111111";
const SERVICE = "33333333-3333-4333-8333-333333333333";

async function createDb(paypal: boolean) {
  const pg = new PGlite();
  await pg.exec(`
    create type commission_status as enum ('pending', 'awaiting_payment', 'in_progress', 'delivered', 'completed', 'declined', 'cancelled');
    create table services (id uuid primary key, slots_taken integer not null default 0);
    create table client_profiles (id uuid primary key);
    create table commission_requests (
      id uuid primary key, service_id uuid, status commission_status not null, payment_url_set_at timestamptz
    );
    create table commission_messages (request_id uuid, from_admin boolean, created_at timestamptz default now());
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    grant usage on schema public to anon, authenticated, service_role;
    ${paypal ? "create table commission_paypal_checkouts (request_id uuid primary key, capture_pending boolean, capture_disposition text, capture_id text);" : ""}
  `);
  await pg.exec(migration);
  await pg.exec(migration);
  /** Puts the order back to "due for release", changed by `set`, then tries. */
  const release = async (set = "", extra = "") => {
    await pg.exec(`
      delete from commission_messages; delete from commission_requests; delete from services;
      insert into services values ('${SERVICE}', 2);
      insert into commission_requests (id, service_id, status, payment_url_set_at, payment_reminders, payment_reminded_at)
      values ('${ID}', '${SERVICE}', 'awaiting_payment', now() - interval '20 days', 2, now() - interval '5 days');
      ${set ? `update commission_requests set ${set};` : ""} ${extra}
    `);
    const { rows } = await pg.query<{ done: boolean }>(`select release_unpaid_commission_request('${ID}') as done`);
    const { rows: after } = await pg.query<{ status: string; released: boolean; slots: number }>(
      `select r.status, r.released_at is not null as released, s.slots_taken as slots from commission_requests r, services s`,
    );
    return { done: rows[0].done, ...after[0] };
  };
  return { pg, release };
}

test("0064: a due order is released once and its slot comes back", async () => {
  for (const paypal of [false, true]) {
    const { pg, release } = await createDb(paypal);
    assert.deepEqual(await release(), { done: true, status: "cancelled", released: true, slots: 1 });
    const again = await pg.query<{ done: boolean }>(`select release_unpaid_commission_request('${ID}') as done`);
    assert.equal(again.rows[0].done, false);
  }
});

test("0064: anything that changed in the meantime keeps the slot", async () => {
  const { release } = await createDb(true);
  const kept = { done: false, status: "awaiting_payment", released: false, slots: 2 };
  assert.deepEqual(await release("payment_followup_paused = true"), kept);
  assert.deepEqual(await release("payment_reminders = 1"), kept);
  assert.deepEqual(await release("payment_reminded_at = now() - interval '3 days'"), kept);
  assert.deepEqual(await release("payment_url_set_at = now() - interval '1 day'"), kept);
  assert.deepEqual(await release("", `insert into commission_messages values ('${ID}', false, now());`), kept);
  assert.equal((await release("status = 'in_progress'")).status, "in_progress");
  assert.equal((await release("", `insert into commission_messages values ('${ID}', true, now());`)).done, true, "my own message doesn't count");
  assert.deepEqual(await release("", `insert into commission_paypal_checkouts values ('${ID}', true, 'open', null);`), kept);
});

test("0064: only the server can release", async () => {
  const { pg } = await createDb(false);
  for (const [role, allowed] of [["anon", false], ["authenticated", false], ["service_role", true]] as const) {
    const { rows } = await pg.query<{ ok: boolean }>(
      "select has_function_privilege($1, 'public.release_unpaid_commission_request(uuid)', 'execute') as ok", [role]);
    assert.equal(rows[0].ok, allowed, role);
  }
});
