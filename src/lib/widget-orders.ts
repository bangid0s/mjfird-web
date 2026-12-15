import { DEFAULT_WORK_STAGES } from "@/lib/commissions/work-stages";
import type { CommissionRequestRow } from "@/lib/supabase/types";

/*
  Public order feed for the "Fird HQ Orders" iPhone widget (GET /api/widget/orders).

  The widget can't carry a secret, so this feed is readable by anyone who finds
  the address. It only shares what's safe to show on a status board:
  the client's first name, the service, where the order is and its deadline.
  Never emails, prices, briefs, references or delivery links. Orders the client
  marked NDA ("sharing = nda") show no name and no service at all.

  Pure function: the route fetches rows, this decides what leaves the server.
*/

const DAY = 24 * 3600 * 1000;
export const WIDGET_DONE_DAYS = 14;
export const WIDGET_MAX_ORDERS = 30;

export type WidgetOrder = {
  ref: number;
  name: string;
  service: string;
  /** pending | awaiting_payment | in_progress | delivered | completed */
  status: string;
  /** Work stages of the order (in_progress only), e.g. Sketch / Lineart / Colour / Final. */
  stages: string[];
  /** 0-based index into stages while in progress. */
  stage: number;
  /** YYYY-MM-DD (studio time), paid_at + delivery_days. Null when unknown. */
  due: string | null;
  /** YYYY-MM-DD when it entered its current status. */
  since: string;
};

export type WidgetFeed = { at: string; orders: WidgetOrder[] };

type Row = Pick<
  CommissionRequestRow,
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
  | "delivery_days"
  | "sharing"
  | "work_stages"
  | "stage_index"
>;

const SHOWN = new Set(["pending", "awaiting_payment", "in_progress", "delivered", "completed"]);
const ORDER: Record<string, number> = { in_progress: 0, awaiting_payment: 1, pending: 2, delivered: 3, completed: 4 };

/** Calendar date in the studio's zone (Asia/Jakarta). */
export function studioDate(iso: string | null | undefined, zone = "Asia/Jakarta"): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** First word of the contact name, at most 20 characters. */
export function firstName(name: string | null | undefined) {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  return first.slice(0, 20) || "Client";
}

export function widgetFeed(rows: Row[], now = Date.now()): WidgetFeed {
  const orders: WidgetOrder[] = [];
  for (const r of rows) {
    if (!SHOWN.has(r.status)) continue;
    const since =
      r.status === "completed" ? r.completed_at ?? r.updated_at
      : r.status === "delivered" ? r.delivered_at ?? r.updated_at
      : r.status === "in_progress" ? ((r.stage_index ?? 0) > 0 ? r.updated_at : r.paid_at ?? r.updated_at)
      : r.status === "awaiting_payment" ? r.accepted_at ?? r.updated_at
      : r.created_at;
    if (r.status === "completed" && now - new Date(since).getTime() > WIDGET_DONE_DAYS * DAY) continue;
    const secret = r.sharing === "nda";
    const stages = r.status === "in_progress" ? (r.work_stages?.length ? r.work_stages : DEFAULT_WORK_STAGES).map((s) => String(s).slice(0, 20)) : [];
    const due = r.paid_at && r.delivery_days ? studioDate(new Date(new Date(r.paid_at).getTime() + r.delivery_days * DAY).toISOString()) : null;
    orders.push({
      ref: r.ref,
      name: secret ? "Private" : firstName(r.contact_name),
      service: secret ? "Private order" : String(r.service_title ?? "Commission").slice(0, 40),
      status: r.status,
      stages,
      stage: stages.length ? Math.min(Math.max(r.stage_index ?? 0, 0), stages.length - 1) : 0,
      due,
      since: studioDate(since) ?? "",
    });
  }
  orders.sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || (a.due ?? "9").localeCompare(b.due ?? "9") || b.since.localeCompare(a.since));
  return { at: new Date(now).toISOString(), orders: orders.slice(0, WIDGET_MAX_ORDERS) };
}
