import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MigrationMissingError, runOrderEmails, type OrderEmailDeps } from "@/lib/commissions/order-emails-run";
import { RELEASE_DAY, dueInvites, followUpNote, paymentFollowUp, type UnpaidOrder } from "@/lib/commissions/order-emails";
import { paymentReadyEmailCopy } from "@/lib/commissions/payment-link";
import { renderEmailHtml } from "@/lib/email-template";

const at = (date: string, time = "14:00") => Date.parse(`${date}T${time}:00Z`);
const iso = (date: string, time = "14:00") => new Date(at(date, time)).toISOString();

const unpaid = (over: Partial<UnpaidOrder> = {}): UnpaidOrder => ({
  status: "awaiting_payment",
  accepted_at: iso("2026-12-01", "23:50"),
  payment_url_set_at: null,
  payment_reminders: 0,
  payment_reminded_at: null,
  payment_followup_paused: false,
  ...over,
});
const on = (date: string, order: UnpaidOrder, more: { canPay?: boolean; lastClientMessageAt?: string } = {}) =>
  paymentFollowUp(order, { now: at(date), canPay: true, ...more });

test("reminders on day 2 and 5, release on day 10", () => {
  assert.deepEqual(on("2026-12-02", unpaid()), { kind: "wait", sent: 0, heldThrough: "10 December" });
  assert.deepEqual(on("2026-12-03", unpaid()), { kind: "remind", step: 1, heldThrough: "10 December" });
  const once = unpaid({ payment_reminders: 1, payment_reminded_at: iso("2026-12-03") });
  assert.equal(on("2026-12-05", once)?.kind, "wait");
  assert.deepEqual(on("2026-12-06", once), { kind: "remind", step: 2, heldThrough: "10 December" });
  const twice = unpaid({ payment_reminders: 2, payment_reminded_at: iso("2026-12-06") });
  assert.equal(on("2026-12-10", twice)?.kind, "wait");
  assert.deepEqual(on("2026-12-11", twice), { kind: "release" });
});

test("an order that was already old still gets both reminders and full notice", () => {
  const old = unpaid({ accepted_at: iso("2026-11-01") });
  assert.deepEqual(on("2026-12-20", old), { kind: "remind", step: 1, heldThrough: "27 December" });
  const once = { ...old, payment_reminders: 1, payment_reminded_at: iso("2026-12-20") };
  assert.equal(on("2026-12-22", once)?.kind, "wait");
  assert.deepEqual(on("2026-12-23", once), { kind: "remind", step: 2, heldThrough: "27 December" });
  const twice = { ...old, payment_reminders: 2, payment_reminded_at: iso("2026-12-23") };
  assert.equal(on("2026-12-27", twice)?.kind, "wait");
  assert.equal(on("2026-12-28", twice)?.kind, "release");
});

test("nothing happens while paused, unpayable, paid, or before the migration", () => {
  assert.equal(on("2026-12-30", unpaid({ payment_followup_paused: true })), null);
  assert.equal(on("2026-12-30", unpaid(), { canPay: false }), null);
  assert.equal(on("2026-12-30", unpaid({ status: "in_progress" })), null);
  assert.equal(on("2026-12-30", unpaid({ payment_reminders: undefined })), null);
});

test("the count starts when the link arrives, and again when it is replaced", () => {
  const late = unpaid({ payment_url_set_at: iso("2026-12-08") });
  assert.equal(on("2026-12-09", late)?.kind, "wait");
  assert.deepEqual(on("2026-12-10", late), { kind: "remind", step: 1, heldThrough: "17 December" });
  const replaced = unpaid({ payment_url_set_at: iso("2026-12-08"), payment_reminders: 2, payment_reminded_at: iso("2026-12-06") });
  assert.deepEqual(on("2026-12-12", replaced), { kind: "remind", step: 1, heldThrough: "19 December" });
});

test("a client who wrote back gets more time", () => {
  const twice = unpaid({ payment_reminders: 2, payment_reminded_at: iso("2026-12-06") });
  assert.deepEqual(on("2026-12-11", twice, { lastClientMessageAt: iso("2026-12-10") }), { kind: "wait", sent: 2, heldThrough: "14 December" });
  assert.equal(on("2026-12-15", twice, { lastClientMessageAt: iso("2026-12-10") })?.kind, "release");
});

test("the emails promise the number of days the rules use", () => {
  const mail = paymentReadyEmailCopy({ contactName: "A", serviceTitle: "B", ref: 1, priceLabel: null, requestId: "x" });
  assert.ok(mail.lines.some((l) => l.includes(`${RELEASE_DAY} days`)));
  assert.match(followUpNote(on("2026-12-02", unpaid())!, false), /^0 of 2 reminders sent\. Slot held through 10 December/);
  assert.match(followUpNote(null, true), /^Off/);
});

test("only emails with an opt-out carry the unsubscribe link", () => {
  const base = { subject: "S", lines: ["Hi A,", "Body"], siteUrl: "https://x.test" };
  assert.doesNotMatch(renderEmailHtml(base), /unsubscribe/);
  assert.match(renderEmailHtml({ ...base, unsubscribeUrl: "https://x.test/unsubscribe/1" }), /href="https:\/\/x\.test\/unsubscribe\/1"/);
});

type Row = Record<string, unknown> & { id: string };
const done = (id: string, client: string, completed: string, over: Partial<Row> = {}): Row => ({
  id, ref: 1, client_id: client, status: "completed", service_id: "s1", created_at: iso("2026-10-01"), completed_at: iso(completed),
  reorder_invited_at: null, contact_name: "Ann", contact_email: `${client}@example.com`, service_title: "Bust Up", ...over,
});
const invites = (rows: Row[], optedOut: string[] = [], open = ["s1"]) =>
  dueInvites(rows as never[], { now: at("2026-12-20"), optedOut: new Set(optedOut), openServices: new Set(open) }).map((r: Row) => r.id);

test("one invite, 30 days after finishing", () => {
  assert.deepEqual(invites([done("a", "c", "2026-11-20")]), ["a"]);
  assert.deepEqual(invites([done("a", "c", "2026-11-21")]), [], "29 days");
  assert.deepEqual(invites([done("a", "c", "2026-11-04")]), [], "46 days: too late");
  assert.deepEqual(invites([done("a", "c", "2026-11-20", { reorder_invited_at: iso("2026-12-20") })]), []);
  assert.deepEqual(invites([done("a", "c", "2026-11-20")], ["c"]), [], "opted out");
  assert.deepEqual(invites([done("a", "c", "2026-11-20")], [], []), [], "service closed");
});

test("no invite for a client who is already back", () => {
  const first = done("a", "c", "2026-11-18");
  assert.deepEqual(invites([first, done("b", "c", "2026-11-20", { created_at: iso("2026-11-10") })]), ["b"], "only the newest");
  for (const status of ["pending", "awaiting_payment", "in_progress", "delivered", "cancelled"]) {
    assert.deepEqual(invites([first, done("b", "c", "2026-11-20", { status, completed_at: null, created_at: iso("2026-12-01") })]), [], status);
  }
  assert.deepEqual(invites([first, done("b", "other", "2026-12-19")]), ["a"], "someone else's order doesn't count");
});

/* A small in-memory stand-in for the Supabase client: just the calls the job makes. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const tests: ((r: Row) => boolean)[] = [];
    let patch: Record<string, unknown> | null = null;
    const q = {
      select: () => q,
      update: (p: Record<string, unknown>) => ((patch = p), q),
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
      is: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
      in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), q),
      not: (k: string) => (tests.push((r) => r[k] != null), q),
      gte: (k: string, v: string) => (tests.push((r) => String(r[k]) >= v), q),
      lte: (k: string, v: string) => (tests.push((r) => String(r[k]) <= v), q),
      order: () => q,
      then: (resolve: (v: unknown) => void) => {
        const rows = (tables[name] ?? []).filter((r) => tests.every((t) => t(r)));
        if (patch) rows.forEach((r) => Object.assign(r, patch));
        resolve({ data: rows.map((r) => ({ ...r })), error: null });
      },
    };
    return q;
  };
  const rpc = async (_name: string, args: { p_request_id: string }) => {
    Object.assign(tables.commission_requests.find((r) => r.id === args.p_request_id)!, { status: "cancelled" });
    return { data: true, error: null };
  };
  return { from, rpc } as unknown as SupabaseClient;
}

function job(tables: Record<string, Row[]>, send: OrderEmailDeps["send"]) {
  const alerts: string[] = [];
  const run = (now: number) =>
    runOrderEmails({
      db: fakeDb(tables), send, now,
      notify: async (event) => void alerts.push(event),
      checkoutAvailable: () => false,
      openServiceIds: async () => ["s1"],
    });
  return { run, alerts };
}
const order = (over: Partial<Row> = {}): Row => ({
  ...unpaid({ accepted_at: iso("2026-11-27", "03:06"), payment_url_set_at: iso("2026-11-27", "03:06") }),
  id: "o1", ref: 1018, client_id: "c1", contact_name: "Ann", contact_email: "ann@example.com", service_title: "Custom Illustration",
  final_price: 200, estimated_total: 0, payment_url: "https://paypal.me/x", created_at: iso("2026-11-27"), ...over,
});

test("day by day: an old unpaid order gets two reminders, then one release", async () => {
  const tables = { commission_requests: [order()], commission_messages: [] };
  const sent: string[] = [];
  const { run, alerts } = job(tables, async (m) => (sent.push(m.subject), true));
  for (let d = 0; d < 14; d++) {
    const result = await run(at("2026-12-23") + d * 24 * 3600 * 1000);
    assert.deepEqual(result.errors, []);
    await run(at("2026-12-23", "14:30") + d * 24 * 3600 * 1000);
    if (sent.length) sent.push(`d${d}`);
  }
  assert.deepEqual(sent.filter((s, i) => !/^d\d+$/.test(s) || !/^d\d+$/.test(sent[i - 1] ?? "")), [
    "Payment reminder: Custom Illustration (#1018)", "d0",
    "Last reminder: your slot is held through 30 December (#1018)", "d3",
    "Your slot was released: Custom Illustration (#1018)", "d8",
  ]);
  assert.deepEqual(alerts, ["reminder", "cancelled"]);
});

test("a reminder that fails to send is tried again and never counts toward a release", async () => {
  const tables = { commission_requests: [order()], commission_messages: [] };
  const { run } = job(tables, async () => false);
  for (let d = 0; d < 20; d++) {
    const result = await run(at("2026-12-23") + d * 24 * 3600 * 1000);
    assert.equal(result.errors.length, 1);
  }
  assert.equal(tables.commission_requests[0].status, "awaiting_payment");
  assert.equal(tables.commission_requests[0].payment_reminders, 0);
});

test("the invite goes out once, with an opt-out, and is retried after a failure", async () => {
  const tables = { commission_requests: [done("a", "c", "2026-11-20")], client_profiles: [{ id: "c", reorder_emails_off_at: null }] };
  let works = false;
  const mails: Parameters<OrderEmailDeps["send"]>[0][] = [];
  const { run } = job(tables, async (m) => works && Boolean(mails.push(m)));
  assert.equal((await run(at("2026-12-20"))).errors.length, 1);
  works = true;
  assert.equal((await run(at("2026-12-21"))).invites, 1);
  assert.equal((await run(at("2026-12-22"))).invites, 0);
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].unsubscribe, { page: "/unsubscribe/a", oneClick: "/api/email/unsubscribe/a" });
  assert.equal(mails[0].cta?.path, "/account/requests/a/reorder");
});

test("without the migration the job stops before doing anything", async () => {
  const q = { select: () => q, eq: () => q, then: (r: (v: unknown) => void) => r({ data: null, error: { code: "42703", message: "column" } }) };
  const db = { from: () => q } as unknown as SupabaseClient;
  await assert.rejects(
    runOrderEmails({ db, send: async () => true, notify: async () => {}, checkoutAvailable: () => false, openServiceIds: async () => [] }),
    MigrationMissingError,
  );
});
