/*
  Order pipeline for the admin overview: every open commission and shop order
  sorted into kanban columns, with how long it has sat in its current phase
  and whether that's long enough to deserve a follow-up.

  Commission columns follow the real flow:
    Request → Waiting payment → (one column per work stage) → Delivered → Completed
  The work-stage columns come from the orders themselves (each order copies
  its service's stages, e.g. Sketch / Lineart / Colour / Final), so a service
  with its own stages still lands in the right place.

  Shop columns:
    Waiting payment → To ship → Shipped → Delivered / done
  Digital-only orders are done the moment they're paid (the buyer downloads).

  Pure functions: the page fetches rows, this decides where they go.
*/

import { DEFAULT_WORK_STAGES } from "@/lib/commissions/work-stages";
import type { CommissionRequestRow } from "@/lib/supabase/types";
import type { ShopOrderRow } from "@/lib/shop/types";

const DAY = 24 * 3600 * 1000;

export type PipelineCard = {
  id: string;
  href: string;
  ref: string;
  title: string;
  who: string;
  /** When it entered this phase (best available timestamp). */
  since: string;
  days: number;
  stuck: boolean;
  /** Who the next move belongs to — decides the follow-up wording. */
  waitingOn: "you" | "client" | "none";
  amount?: string;
};

export type PipelineColumn = {
  key: string;
  label: string;
  cards: PipelineCard[];
  /** Days in phase after which a card is flagged. null: never flagged. */
  stuckAfter: number | null;
  hint: string;
};

/** Days in a phase before a card is flagged for follow-up. */
export const STUCK_AFTER = {
  pending: 2,
  awaiting_payment: 3,
  stage: 5,
  delivered: 4,
  shop_unpaid: 2,
  shop_to_ship: 3,
  shop_shipped: 14,
} as const;

/** How long finished orders stay on the board. */
export const DONE_WINDOW_DAYS = 14;

type CommissionLike = Pick<
  CommissionRequestRow,
  | "id"
  | "ref"
  | "status"
  | "service_title"
  | "contact_name"
  | "created_at"
  | "updated_at"
  | "accepted_at"
  | "paid_at"
  | "delivered_at"
  | "completed_at"
  | "work_stages"
  | "stage_index"
>;

function daysSince(iso: string | null | undefined, now: number) {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : 0;
}

const stageKey = (name: string) => {
  const k = name.trim().toLowerCase();
  // "Colour", "Color", "Coloring", "Colouring" are the same column.
  if (/^colou?r(ing)?$/.test(k)) return "colour";
  if (/^final( render)?$/.test(k)) return "final";
  if (/^line ?art$/.test(k)) return "lineart";
  return k;
};

export function commissionPipeline(rows: CommissionLike[], now = Date.now()): PipelineColumn[] {
  // Stage columns: defaults first, then any custom stage an open order uses, in first-seen order.
  const stageCols = new Map<string, string>();
  for (const name of DEFAULT_WORK_STAGES) stageCols.set(stageKey(name), name);
  for (const r of rows) {
    if (r.status !== "in_progress") continue;
    for (const name of r.work_stages ?? []) {
      const key = stageKey(name);
      if (!stageCols.has(key)) stageCols.set(key, name);
    }
  }

  const columns: PipelineColumn[] = [
    { key: "pending", label: "Request", cards: [], stuckAfter: STUCK_AFTER.pending, hint: "Review and accept or decline" },
    { key: "awaiting_payment", label: "Waiting payment", cards: [], stuckAfter: STUCK_AFTER.awaiting_payment, hint: "Nudge the client to pay" },
    ...[...stageCols].map(([key, label]) => ({
      key: `stage:${key}`,
      label,
      cards: [] as PipelineCard[],
      stuckAfter: STUCK_AFTER.stage,
      hint: "Work in progress",
    })),
    { key: "delivered", label: "Delivered", cards: [], stuckAfter: STUCK_AFTER.delivered, hint: "Waiting for the client to confirm" },
    { key: "completed", label: "Completed", cards: [], stuckAfter: null, hint: `Last ${DONE_WINDOW_DAYS} days` },
  ];
  const byKey = new Map(columns.map((c) => [c.key, c]));

  for (const r of rows) {
    let key: string;
    let since: string;
    let waitingOn: PipelineCard["waitingOn"];
    switch (r.status) {
      case "pending":
        key = "pending";
        since = r.created_at;
        waitingOn = "you";
        break;
      case "awaiting_payment":
        key = "awaiting_payment";
        since = r.accepted_at ?? r.updated_at;
        waitingOn = "client";
        break;
      case "in_progress": {
        const stages = r.work_stages ?? [];
        const name = stages.length ? stages[Math.min(Math.max(r.stage_index ?? 0, 0), stages.length - 1)] : DEFAULT_WORK_STAGES[0];
        key = `stage:${stageKey(name)}`;
        // A stage move touches updated_at; the first stage starts at payment.
        since = (r.stage_index ?? 0) > 0 ? r.updated_at : (r.paid_at ?? r.updated_at);
        waitingOn = "you";
        break;
      }
      case "delivered":
        key = "delivered";
        since = r.delivered_at ?? r.updated_at;
        waitingOn = "client";
        break;
      case "completed":
        since = r.completed_at ?? r.updated_at;
        if (daysSince(since, now) > DONE_WINDOW_DAYS) continue;
        key = "completed";
        waitingOn = "none";
        break;
      default:
        continue;
    }
    const col = byKey.get(key);
    if (!col) continue;
    const days = daysSince(since, now);
    col.cards.push({
      id: r.id,
      href: `/admin/requests/${r.id}`,
      ref: `#${r.ref}`,
      title: r.service_title,
      who: r.contact_name,
      since,
      days,
      stuck: col.stuckAfter !== null && days >= col.stuckAfter,
      waitingOn,
    });
  }

  for (const col of columns) sortCards(col);
  // Custom stage columns nobody is in are noise; the default ones stay so the flow reads whole.
  const defaults = new Set(DEFAULT_WORK_STAGES.map((n) => `stage:${stageKey(n)}`));
  return columns.filter((c) => !c.key.startsWith("stage:") || defaults.has(c.key) || c.cards.length > 0);
}

type ShopLike = Pick<ShopOrderRow, "id" | "ref" | "status" | "contact_email" | "created_at" | "paid_at" | "shipped_at" | "fulfillment_status" | "total">;

export function shopPipeline(rows: ShopLike[], now = Date.now()): PipelineColumn[] {
  const columns: PipelineColumn[] = [
    { key: "unpaid", label: "Waiting payment", cards: [], stuckAfter: STUCK_AFTER.shop_unpaid, hint: "Checkout started, not paid" },
    { key: "to_ship", label: "To ship", cards: [], stuckAfter: STUCK_AFTER.shop_to_ship, hint: "Paid — pack and ship" },
    { key: "shipped", label: "Shipped", cards: [], stuckAfter: STUCK_AFTER.shop_shipped, hint: "On the way" },
    { key: "done", label: "Delivered / done", cards: [], stuckAfter: null, hint: `Last ${DONE_WINDOW_DAYS} days` },
  ];
  const byKey = new Map(columns.map((c) => [c.key, c]));

  for (const o of rows) {
    let key: string;
    let since: string;
    let waitingOn: PipelineCard["waitingOn"];
    if (o.status === "awaiting_payment") {
      key = "unpaid";
      since = o.created_at;
      waitingOn = "client";
    } else if (o.status === "paid") {
      if (o.fulfillment_status === "unfulfilled") {
        key = "to_ship";
        since = o.paid_at ?? o.created_at;
        waitingOn = "you";
      } else if (o.fulfillment_status === "shipped") {
        key = "shipped";
        since = o.shipped_at ?? o.paid_at ?? o.created_at;
        waitingOn = "none";
      } else {
        // Delivered physical, or digital-only (no fulfilment step).
        since = o.fulfillment_status === "delivered" ? (o.shipped_at ?? o.paid_at ?? o.created_at) : (o.paid_at ?? o.created_at);
        if (daysSince(since, now) > DONE_WINDOW_DAYS) continue;
        key = "done";
        waitingOn = "none";
      }
    } else {
      continue;
    }
    const col = byKey.get(key)!;
    const days = daysSince(since, now);
    col.cards.push({
      id: o.id,
      href: `/admin/shop/orders/${o.id}`,
      ref: `MJFS-${o.ref}`,
      title: o.fulfillment_status ? "Physical order" : "Digital order",
      who: o.contact_email,
      since,
      days,
      stuck: col.stuckAfter !== null && days >= col.stuckAfter,
      waitingOn,
      amount: `$${Number(o.total).toFixed(2)}`,
    });
  }
  for (const col of columns) sortCards(col);
  return columns;
}

/** Stuck first, then oldest first: the top card is always the one to look at. */
function sortCards(col: PipelineColumn) {
  // Finished columns read newest first.
  if (col.stuckAfter === null) return col.cards.sort((a, b) => a.days - b.days || b.ref.localeCompare(a.ref));
  col.cards.sort((a, b) => Number(b.stuck) - Number(a.stuck) || b.days - a.days || a.ref.localeCompare(b.ref));
}

export function stuckCount(columns: PipelineColumn[]) {
  return columns.reduce((n, c) => n + c.cards.filter((x) => x.stuck).length, 0);
}

/** ISO timestamp n days back, for "since" filters in queries. */
export function daysAgoIso(n: number, now = Date.now()) {
  return new Date(now - n * DAY).toISOString();
}
