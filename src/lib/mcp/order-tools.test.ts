import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CommissionRequestRow } from "@/lib/supabase/types";
import { handleRpc, type Tool } from "./protocol";
import { buildTools } from "./tools";

/*
  The order tools against the site's real database rules: every migration is
  applied, and the queries run as service_role with nobody signed in, exactly
  like the MCP route. Triggers, checks and the PayPal guard are the real ones.
*/

const CLIENT = "22222222-2222-4222-8222-222222222222";
const SERVICE = "66666666-6666-4666-8666-666666666666";
const migrations = new URL("../../../supabase/migrations/", import.meta.url);

let pg: PGlite;
let db: SupabaseClient;

type Row = Record<string, unknown>;
type Reply = { data: Row | Row[] | null; error: { message: string } | null };

/** Just enough of supabase-js for these tools, as SQL under service_role. */
function supabaseOver(database: PGlite): SupabaseClient {
  const from = (table: string) => {
    const where: [string, unknown][] = [];
    let cols = "*";
    let patch: Row | null = null;
    const run = async (one: false | "single" | "maybe"): Promise<Reply> => {
      const args: unknown[] = [];
      const bind = (v: unknown) => `$${args.push(v)}`;
      const set = patch && Object.entries(patch).map(([k, v]) => `${k} = ${bind(v)}`).join(", ");
      const cond = where.map(([k, v]) => `${k} = ${bind(v)}`).join(" and ") || "true";
      try {
        await database.exec("set role service_role");
        const { rows } = await database.query<Row>(
          patch ? `update ${table} set ${set} where ${cond} returning ${cols}` : `select ${cols} from ${table} where ${cond}`,
          args,
        );
        if (!one) return { data: rows, error: null };
        if (rows.length === 0) return one === "maybe" ? { data: null, error: null } : { data: null, error: { message: "no rows" } };
        return { data: rows[0], error: null };
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      } finally {
        await database.exec("reset role");
      }
    };
    const q = {
      select: (c: string) => ((cols = c), q),
      update: (p: Row) => ((patch = p), q),
      eq: (k: string, v: unknown) => (where.push([k, v]), q),
      single: () => run("single"),
      maybeSingle: () => run("maybe"),
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => run(false).then(ok, bad),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const mails: { to: string; subject: string; lines: string[]; cta?: { path: string } }[] = [];
const gallery: CommissionRequestRow[] = [];
let mailWorks: boolean | null = true;
let tools: Tool[];

async function call(name: string, args: Row) {
  const reply = (await handleRpc(tools, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  const text = reply.result.content[0].text;
  return reply.result.isError ? { error: text } : { ok: JSON.parse(text) as Row };
}

async function order(status: string, extra: Row = {}) {
  const row: Row = {
    client_id: CLIENT,
    service_id: SERVICE,
    service_title: "Character art",
    service_slug: "character-art",
    package_id: "p1",
    package_name: "Half Body",
    package_price: 60,
    estimated_total: 60,
    contact_name: "Ana",
    contact_email: "ana@example.com",
    brief: "A knight with a lantern",
    status,
    ...extra,
  };
  const keys = Object.keys(row);
  const { rows } = await pg.query<{ id: string; ref: number }>(
    `insert into commission_requests (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id, ref`,
    keys.map((k) => row[k]),
  );
  await pg.exec("delete from notifications");
  return rows[0];
}

async function read(ref: number) {
  const { rows } = await pg.query<Row>("select * from commission_requests where ref = $1", [ref]);
  return rows[0];
}
async function slots() {
  const { rows } = await pg.query<{ slots_taken: number }>("select slots_taken from services where id = $1", [SERVICE]);
  return rows[0].slots_taken;
}
async function notices() {
  const { rows } = await pg.query<{ kind: string }>("select kind from notifications where user_id = $1", [CLIENT]);
  return rows.map((r) => r.kind);
}

before(async () => {
  pg = new PGlite({ extensions: { pgcrypto } });
  // The parts of Supabase the migrations expect to find.
  await pg.exec(`
    create schema auth; create schema storage;
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}',
      raw_app_meta_data jsonb default '{}', created_at timestamptz default now(), email_confirmed_at timestamptz, last_sign_in_at timestamptz);
    create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid, provider text, provider_id text,
      identity_data jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
    create function storage.foldername(name text) returns text[] language sql as $$
      select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    create publication supabase_realtime;
    grant usage on schema public, auth, storage to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  await pg.exec(`
    insert into auth.users (id, email) values ('${CLIENT}', 'ana@example.com');
    insert into client_profiles (id) values ('${CLIENT}') on conflict do nothing;
    insert into services (id, title, slug) values ('${SERVICE}', 'Character art', 'character-art');
  `);
  db = supabaseOver(pg);
  tools = buildTools(db, () => {}, {
    revalidate: () => {},
    email: async (mail) => {
      mails.push(mail);
      return mailWorks;
    },
    extra: (job) => job(),
    publishToGallery: async (_db, req) => {
      gallery.push(req);
      return { status: "skipped" };
    },
  });
});

beforeEach(async () => {
  mails.length = 0;
  gallery.length = 0;
  mailWorks = true;
  await pg.exec(`update services set slots_taken = 1 where id = '${SERVICE}'`);
});

const EMAIL_TOOLS = ["accept_commission_order", "decline_commission_order", "deliver_commission_order", "complete_commission_order"];

test("tools that email a client are marked destructive, the others aren't", async () => {
  const r = (await handleRpc(tools, { jsonrpc: "2.0", id: 1, method: "tools/list" })) as {
    result: { tools: { name: string; annotations: { destructiveHint: boolean; readOnlyHint: boolean } }[] };
  };
  const destructive = r.result.tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name);
  assert.deepEqual(destructive.sort(), [...EMAIL_TOOLS].sort());
  assert.equal(r.result.tools.find((t) => t.name === "set_commission_stage")?.annotations.readOnlyHint, false);
});

test("nothing that emails a client runs without confirm: true", async () => {
  for (const [name, status] of [
    ["accept_commission_order", "pending"],
    ["decline_commission_order", "pending"],
    ["deliver_commission_order", "in_progress"],
    ["complete_commission_order", "delivered"],
  ]) {
    const { ref } = await order(status, { delivery_url: "https://example.com/files" });
    for (const confirm of [undefined, false, "yes"]) {
      const r = await call(name, { ref, final_price: 60, ...(confirm !== undefined && { confirm }) });
      assert.match(r.error ?? "", /confirm/, name);
    }
    assert.equal((await read(ref)).status, status);
  }
  assert.equal(mails.length, 0);
});

test("accept sets the price, takes a slot, emails once and notifies the client", async () => {
  const { ref, id } = await order("pending");
  const r = await call("accept_commission_order", {
    ref, final_price: 75.5, payment_url: "https://paypal.me/MJFird", note: "Extra prop included.", confirm: true,
  });
  assert.deepEqual(r.ok, { ref, status: "awaiting_payment", price_usd: 75.5, email: "sent" });
  const row = await read(ref);
  assert.equal(row.status, "awaiting_payment");
  assert.equal(Number(row.final_price), 75.5);
  assert.equal(row.payment_url, "https://paypal.me/MJFird");
  assert.equal(row.artist_note, "Extra prop included.");
  assert.ok(row.accepted_at);
  assert.equal(await slots(), 2);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "ana@example.com");
  assert.match(mails[0].subject, /Accepted: Character art .*75\.50/);
  assert.ok(mails[0].lines.includes("Extra prop included."));
  assert.equal(mails[0].cta?.path, `/account/requests/${id}`);
  assert.deepEqual(await notices(), ["request_accepted"]);

  const again = await call("accept_commission_order", { ref, final_price: 10, confirm: true });
  assert.equal(again.error, "Only pending requests can be accepted.");
  assert.equal(mails.length, 1);
  assert.equal(Number((await read(ref)).final_price), 75.5);
});

test("accept refuses a missing or zero price and links that aren't PayPal", async () => {
  const { ref } = await order("pending", { package_id: "custom-quote", estimated_total: 0 });
  assert.ok((await call("accept_commission_order", { ref, confirm: true })).error);
  assert.ok((await call("accept_commission_order", { ref, final_price: 0, confirm: true })).error);
  assert.ok((await call("accept_commission_order", { ref, final_price: 0.001, confirm: true })).error);
  const link = await call("accept_commission_order", { ref, final_price: 50, payment_url: "https://paypal.com.evil.com/x", confirm: true });
  assert.match(link.error ?? "", /paypal/);
  assert.equal((await read(ref)).status, "pending");
  assert.equal(mails.length, 0);
});

test("two screens accepting at once: one wins, one email", async () => {
  const { ref } = await order("pending");
  const results = await Promise.all([
    call("accept_commission_order", { ref, final_price: 60, confirm: true }),
    call("accept_commission_order", { ref, final_price: 90, confirm: true }),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(mails.length, 1);
  assert.equal(await slots(), 2);
});

test("decline emails the client with the note and takes no slot", async () => {
  const { ref } = await order("pending");
  const r = await call("decline_commission_order", { ref, note: "Fully booked until March.", confirm: true });
  assert.equal(r.ok?.status, "declined");
  assert.equal((await read(ref)).status, "declined");
  assert.ok(mails[0].lines.includes("Fully booked until March."));
  assert.equal(await slots(), 1);
  const open = await order("in_progress");
  assert.equal((await call("decline_commission_order", { ref: open.ref, confirm: true })).error, "Only pending requests can be declined.");
});

test("stages move both ways without email; only forward notifies the client", async () => {
  const { ref } = await order("in_progress");
  const r = await call("set_commission_stage", { ref, stage: 2 });
  assert.equal(r.ok?.stage, "Lineart (2/4)");
  assert.equal((await read(ref)).stage_index, 1);
  assert.deepEqual(await notices(), ["stage_started"]);
  await call("set_commission_stage", { ref, stage: 1 });
  assert.equal((await read(ref)).stage_index, 0);
  assert.deepEqual(await notices(), ["stage_started"]);
  assert.equal(mails.length, 0);
  assert.equal((await call("set_commission_stage", { ref, stage: 5 })).error, "That stage doesn't exist.");
  const waiting = await order("awaiting_payment");
  assert.match((await call("set_commission_stage", { ref: waiting.ref, stage: 2 })).error ?? "", /in progress/);
});

test("deliver needs finished files, then emails and offers the piece to the gallery", async () => {
  const empty = await order("in_progress");
  assert.match((await call("deliver_commission_order", { ref: empty.ref, confirm: true })).error ?? "", /no finished files yet/);
  assert.equal((await read(empty.ref)).status, "in_progress");
  assert.equal(mails.length, 0);

  const { ref } = await order("in_progress", { delivery_paths: ["c/deliveries/x/final.png"], sharing: "public" });
  const r = await call("deliver_commission_order", { ref, confirm: true });
  assert.deepEqual(r.ok, { ref, status: "delivered", email: "sent" });
  assert.ok((await read(ref)).delivered_at);
  assert.match(mails[0].subject, /is ready/);
  assert.equal(gallery.length, 1);
  assert.equal(gallery[0].status, "delivered");
});

test("complete frees the slot and thanks the client", async () => {
  const { ref } = await order("delivered");
  const r = await call("complete_commission_order", { ref, confirm: true });
  assert.equal(r.ok?.status, "completed");
  assert.equal(await slots(), 0);
  assert.match(mails[0].subject, /^Completed/);
  const early = await order("in_progress");
  assert.equal((await call("complete_commission_order", { ref: early.ref, confirm: true })).error, "Only delivered orders can be marked completed.");
});

test("an email that fails is reported and the order still moves", async () => {
  const { ref } = await order("delivered");
  mailWorks = false;
  assert.equal((await call("complete_commission_order", { ref, confirm: true })).ok?.email, "not_sent");
  assert.equal((await read(ref)).status, "completed");
  const slow = await order("delivered");
  mailWorks = null;
  assert.equal((await call("complete_commission_order", { ref: slow.ref, confirm: true })).ok?.email, "unknown");
});

test("a PayPal payment being captured blocks the move, and no email goes out", async () => {
  const { ref, id } = await order("pending");
  await pg.query("insert into commission_paypal_checkouts (request_id, amount, currency, capture_pending) values ($1, 60, 'USD', true)", [id]);
  assert.match((await call("decline_commission_order", { ref, confirm: true })).error ?? "", /PayPal checkout is in progress/);
  assert.equal((await read(ref)).status, "pending");
  assert.equal(mails.length, 0);
});

test("an unknown ref is a clear error", async () => {
  assert.equal((await call("set_commission_stage", { ref: 999999, stage: 1 })).error, "No commission order with ref 999999.");
});
