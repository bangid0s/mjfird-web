import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { defineTool, ToolError, type Tool } from "./protocol";
import { priceOf, toNumber, OPEN_STATUSES } from "@/lib/commissions/status";
import { AVAILABILITY } from "@/lib/services/storefront";
import { isQuoteRequest } from "@/lib/commissions/quote";
import { PaymentUrlError, normalizePaymentUrl } from "@/lib/commissions/payment-link";
import {
  OrderMoveError,
  acceptOrder,
  completeOrder,
  declineOrder,
  deliverOrder,
  moveStage,
  type EmailOutcome,
  type OrderMoveDeps,
} from "@/lib/commissions/order-moves";
import type { CommissionRequestRow } from "@/lib/supabase/types";

/*
  The admin MCP's tools. They run with the service-role key, so every query
  here is written for one reader: the site owner, through Claude and Fird HQ.

  Order steps go through src/lib/commissions/order-moves.ts, the same code the
  buttons in /admin use. The ones that email the client need `confirm: true`.

  Deliberately left out: marking paid, cancelling, refunds and messages. The
  database only allows those from a signed-in admin (a message written with
  this key would look like the client wrote it) — they stay in /admin.
*/

export type Refresh = (paths: string[]) => void;

/** Everything the order steps need besides the database. */
export type OrderDeps = Omit<OrderMoveDeps, "db">;

const COMMISSION_STATUSES = [
  "pending",
  "awaiting_payment",
  "in_progress",
  "delivered",
  "completed",
  "declined",
  "cancelled",
] as const;
const SHOP_ORDER_STATUSES = ["awaiting_payment", "paid", "refunded", "cancelled"] as const;
const INQUIRY_STATUSES = ["new", "read", "archived"] as const;

const limit = z.number().int().min(1).max(100).default(25).describe("How many rows to return (1–100).");

/** Start of the current (or offset) calendar month in Asia/Jakarta (UTC+7, no DST), as an ISO string. */
export function jakartaMonthStart(now = new Date(), monthOffset = 0): string {
  const shifted = new Date(now.getTime() + 7 * 3600_000);
  const start = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + monthOffset, 1) - 7 * 3600_000;
  return new Date(start).toISOString();
}

function money(n: number | string | null | undefined) {
  return Math.round((toNumber(n) ?? 0) * 100) / 100;
}

function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data as T;
}

const orderRef = z.number().int().min(1).describe("Order ref, as shown in /admin (starts at 1001).");
const confirmEmail = z
  .literal(true)
  .describe("Must be true. Set it only after Fird has confirmed this exact step for this exact order: the client is emailed right away.");
const clientNote = z.string().trim().max(2000).default("").describe("Optional note, shown to the client on their request page and in the email.");

async function loadOrder(db: SupabaseClient, ref: number): Promise<CommissionRequestRow> {
  const req = must(await db.from("commission_requests").select("*").eq("ref", ref).maybeSingle(), "commission_requests");
  if (!req) throw new ToolError(`No commission order with ref ${ref}.`);
  return req as CommissionRequestRow;
}

/** Problems the person can fix are shown as written; anything else stays in the logs. */
async function orderStep<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof OrderMoveError) throw new ToolError(err.message);
    throw err;
  }
}

function emailed(outcome: EmailOutcome): "sent" | "not_sent" | "unknown" {
  return outcome === true ? "sent" : outcome === false ? "not_sent" : "unknown";
}

function countOf(value: unknown) {
  return Array.isArray(value) ? value.length : 0;
}

export function buildTools(db: SupabaseClient, refresh: Refresh, order: OrderDeps): Tool[] {
  const moves: OrderMoveDeps = { ...order, db };
  return [
    defineTool({
      name: "get_overview",
      title: "Studio overview",
      description:
        "Snapshot of mjfird.com right now: open commission orders by status, new inquiries, and money received this month and last month (commissions + shop, USD, by paid date, Asia/Jakarta months).",
      input: z.object({}),
      async run() {
        const thisMonth = jakartaMonthStart();
        const lastMonth = jakartaMonthStart(new Date(), -1);

        const open = must(
          await db.from("commission_requests").select("status").in("status", [...OPEN_STATUSES]),
          "commission_requests",
        ) as { status: string }[];
        const byStatus: Record<string, number> = {};
        for (const r of open) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;

        const paidCommissions = must(
          await db.from("commission_requests").select("paid_at,final_price,estimated_total").gte("paid_at", lastMonth),
          "commission_requests",
        ) as { paid_at: string; final_price: number | null; estimated_total: number }[];
        const paidShop = must(
          await db.from("shop_orders").select("paid_at,total").gte("paid_at", lastMonth).in("status", ["paid"]),
          "shop_orders",
        ) as { paid_at: string; total: number }[];

        const sum = <T>(rows: T[], from: string, to: string | null, at: (r: T) => string, value: (r: T) => number) =>
          money(rows.filter((r) => at(r) >= from && (!to || at(r) < to)).reduce((s, r) => s + value(r), 0));

        const month = (from: string, to: string | null) => {
          const commissions = sum(paidCommissions, from, to, (r) => r.paid_at, priceOf);
          const shop = sum(paidShop, from, to, (r) => r.paid_at, (r) => toNumber(r.total) ?? 0);
          return { commissions_usd: commissions, shop_usd: shop, total_usd: money(commissions + shop) };
        };

        const { count: newInquiries } = await db.from("inquiries").select("id", { count: "exact", head: true }).eq("status", "new");
        const { count: waitlist } = await db.from("slot_waitlist").select("id", { count: "exact", head: true });

        return {
          open_commissions: { total: open.length, by_status: byStatus },
          new_inquiries: newInquiries ?? 0,
          slot_waitlist_signups: waitlist ?? null,
          received_this_month: month(thisMonth, null),
          received_last_month: month(lastMonth, thisMonth),
          note: "Income only counts payments recorded on mjfird.com (not Ko-fi, VGen, Upwork or bank transfers marked outside the site).",
        };
      },
    }),

    defineTool({
      name: "list_commission_orders",
      title: "List commission orders",
      description:
        "Commission requests placed on mjfird.com/services, newest activity first. Filter by status, or leave it empty for every open order (pending, awaiting payment, in progress, delivered).",
      input: z.object({
        status: z.enum(COMMISSION_STATUSES).optional().describe("Only this status. Omit for all open orders."),
        limit,
      }),
      async run({ status, limit }) {
        let q = db
          .from("commission_requests")
          .select(
            "ref,status,service_title,package_name,contact_name,contact_email,estimated_total,final_price,currency,waitlisted,created_at,updated_at,paid_at,delivered_at,delivery_days,work_stages,stage_index,package_id,sharing,delivery_paths,delivery_url",
          )
          .order("updated_at", { ascending: false })
          .limit(limit);
        q = status ? q.eq("status", status) : q.in("status", [...OPEN_STATUSES]);
        const rows = must(await q, "commission_requests") as Record<string, unknown>[];
        return rows.map((r) => {
          const stages = Array.isArray(r.work_stages) ? (r.work_stages as string[]) : [];
          const i = typeof r.stage_index === "number" ? r.stage_index : null;
          return {
            ref: r.ref,
            status: r.status,
            service: r.service_title,
            package: r.package_name,
            client: r.contact_name,
            email: r.contact_email,
            price_usd: priceOf(r as { final_price: number | null; estimated_total: number }),
            price_is_final: r.final_price !== null,
            waitlisted: r.waitlisted,
            stage: stages.length && i !== null ? `${stages[i] ?? "?"} (${i + 1}/${stages.length})` : null,
            stages,
            is_quote: isQuoteRequest(r as { package_id?: string | null }),
            sharing: r.sharing ?? null,
            has_delivery: countOf(r.delivery_paths) > 0 || Boolean(r.delivery_url),
            created_at: r.created_at,
            updated_at: r.updated_at,
            paid_at: r.paid_at,
            delivered_at: r.delivered_at,
            delivery_days: r.delivery_days,
            admin_url: `/admin/requests`,
          };
        });
      },
    }),

    defineTool({
      name: "get_commission_order",
      title: "Get one commission order",
      description: "Full details of one commission order by its ref number (e.g. 1042): brief, answers, add-ons, license, pricing, dates and the message thread with the client.",
      input: z.object({ ref: z.number().int().min(1).describe("Order ref, as shown in /admin (starts at 1001).") }),
      async run({ ref }) {
        const req = must(
          await db.from("commission_requests").select("*").eq("ref", ref).maybeSingle(),
          "commission_requests",
        ) as Record<string, unknown> | null;
        if (!req) throw new ToolError(`No commission order with ref ${ref}.`);
        const messages = must(
          await db
            .from("commission_messages")
            .select("from_admin,body,created_at")
            .eq("request_id", req.id as string)
            .order("created_at", { ascending: true })
            .limit(100),
          "commission_messages",
        ) as { from_admin: boolean; body: string; created_at: string }[];

        // Internal ids and the private payment link stay out of the reply.
        const { reference_paths, delivery_paths, ...rest } = req;
        delete rest.client_id;
        delete rest.payment_url;
        return {
          ...rest,
          price_usd: priceOf(req as { final_price: number | null; estimated_total: number }),
          reference_files: Array.isArray(reference_paths) ? reference_paths.length : 0,
          delivered_files: Array.isArray(delivery_paths) ? delivery_paths.length : 0,
          admin_url: `/admin/requests/${req.id}`,
          messages: messages.map((m) => ({ from: m.from_admin ? "Fird" : "client", at: m.created_at, body: m.body })),
        };
      },
    }),

    defineTool({
      name: "set_commission_stage",
      title: "Move an order to a work stage",
      description:
        "Moves an order that is in progress to one of its work stages (e.g. Sketch → Lineart). Sends no email. Moving forward leaves a notification in the client's mjfird.com account.",
      writes: true,
      input: z.object({
        ref: orderRef,
        stage: z.number().int().min(1).max(20).describe("Stage number, counting from 1, as in list_commission_orders: 2 = the second stage."),
      }),
      async run({ ref, stage }) {
        const req = await loadOrder(db, ref);
        await orderStep(() => moveStage(moves, req, stage - 1));
        const stages = req.work_stages ?? [];
        return { ref, status: req.status, stage: `${stages[stage - 1]} (${stage}/${stages.length})`, stages };
      },
    }),

    defineTool({
      name: "accept_commission_order",
      title: "Accept an order and email the client the price",
      description:
        "Accepts a pending order with its final price in USD and EMAILS THE CLIENT. The order moves to awaiting payment and takes a slot. Can't be undone here.",
      writes: true,
      contactsClient: true,
      input: z.object({
        ref: orderRef,
        final_price: z.number().positive().max(100000).describe("Final price in USD. The client sees this price."),
        payment_url: z.string().max(2000).optional().describe("Optional https link on paypal.com or paypal.me for this order."),
        note: clientNote,
        confirm: confirmEmail,
      }),
      async run({ ref, final_price, payment_url, note }) {
        let paymentUrl: string | null;
        try {
          paymentUrl = normalizePaymentUrl(payment_url);
        } catch (err) {
          throw new ToolError(err instanceof PaymentUrlError ? err.message : "Use an https link on paypal.com or paypal.me.");
        }
        const finalPrice = money(final_price);
        if (!(finalPrice > 0)) throw new ToolError("Enter a price above $0.");
        const req = await loadOrder(db, ref);
        const done = await orderStep(() => acceptOrder(moves, req, { finalPrice, note, paymentUrl }));
        return { ref, status: "awaiting_payment", price_usd: finalPrice, email: emailed(done.emailed) };
      },
    }),

    defineTool({
      name: "decline_commission_order",
      title: "Decline an order and email the client",
      description: "Declines a pending order and EMAILS THE CLIENT, with the note if there is one. Can't be undone.",
      writes: true,
      contactsClient: true,
      input: z.object({ ref: orderRef, note: clientNote, confirm: confirmEmail }),
      async run({ ref, note }) {
        const req = await loadOrder(db, ref);
        const done = await orderStep(() => declineOrder(moves, req, note));
        return { ref, status: "declined", email: emailed(done.emailed) };
      },
    }),

    defineTool({
      name: "deliver_commission_order",
      title: "Mark an order delivered and email the client",
      description:
        "Marks an order in progress as delivered and EMAILS THE CLIENT that their files are ready. Refuses while the order has no files or delivery link (add those in /admin). If the client allowed sharing, the finished image also goes to the public gallery. Can't be undone.",
      writes: true,
      contactsClient: true,
      input: z.object({ ref: orderRef, confirm: confirmEmail }),
      async run({ ref }) {
        const req = await loadOrder(db, ref);
        if (req.status === "in_progress" && countOf(req.delivery_paths) === 0 && !req.delivery_url) {
          throw new ToolError(`#${ref} has no finished files yet. Upload them or add a delivery link in mjfird.com/admin first, because the email tells the client they're ready.`);
        }
        const done = await orderStep(() => deliverOrder(moves, req));
        return { ref, status: "delivered", email: emailed(done.emailed) };
      },
    }),

    defineTool({
      name: "complete_commission_order",
      title: "Mark an order completed and email the client",
      description: "Closes a delivered order, frees its slot and EMAILS THE CLIENT a thank-you with the review link. Can't be undone.",
      writes: true,
      contactsClient: true,
      input: z.object({ ref: orderRef, confirm: confirmEmail }),
      async run({ ref }) {
        const req = await loadOrder(db, ref);
        const done = await orderStep(() => completeOrder(moves, req));
        return { ref, status: "completed", email: emailed(done.emailed) };
      },
    }),

    defineTool({
      name: "list_inquiries",
      title: "List contact inquiries",
      description: "Messages from the contact form (project inquiries), newest first.",
      input: z.object({
        status: z.enum(INQUIRY_STATUSES).optional().describe("Omit for new + read (not archived)."),
        limit,
      }),
      async run({ status, limit }) {
        let q = db
          .from("inquiries")
          .select("id,name,email,project_type,budget,found_via,message,status,created_at")
          .order("created_at", { ascending: false })
          .limit(limit);
        q = status ? q.eq("status", status) : q.in("status", ["new", "read"]);
        return must(await q, "inquiries");
      },
    }),

    defineTool({
      name: "set_inquiry_status",
      title: "Mark an inquiry new / read / archived",
      description: "Changes an inquiry's status in the admin inbox. Sends nothing to the sender.",
      writes: true,
      input: z.object({
        id: z.string().uuid().describe("Inquiry id from list_inquiries."),
        status: z.enum(INQUIRY_STATUSES),
      }),
      async run({ id, status }) {
        const row = must(await db.from("inquiries").update({ status }).eq("id", id).select("id,name,status").maybeSingle(), "inquiries");
        if (!row) throw new ToolError("No inquiry with that id.");
        refresh(["/admin/inquiries", "/admin"]);
        return row;
      },
    }),

    defineTool({
      name: "list_services",
      title: "List services",
      description: "Every commission service on mjfird.com/services with status, availability, slots and package prices.",
      input: z.object({}),
      async run() {
        const rows = must(
          await db
            .from("services")
            .select("slug,title,category,status,availability,slots_total,slots_taken,packages,sort_order,updated_at")
            .order("sort_order", { ascending: true }),
          "services",
        ) as Record<string, unknown>[];
        return rows.map((s) => {
          const packages = Array.isArray(s.packages) ? (s.packages as Record<string, unknown>[]) : [];
          const prices = packages.map((p) => toNumber(p.price as number)).filter((n): n is number => n !== null && n > 0);
          return {
            slug: s.slug,
            title: s.title,
            category: s.category,
            status: s.status,
            availability: s.availability,
            slots: s.slots_total == null ? null : `${s.slots_taken}/${s.slots_total} taken`,
            from_usd: prices.length ? Math.min(...prices) : null,
            packages: packages.map((p) => ({ name: p.name, price_usd: toNumber(p.price as number), delivery_days: p.delivery_days ?? null })),
            url: `/services/${s.slug}`,
            updated_at: s.updated_at,
          };
        });
      },
    }),

    defineTool({
      name: "set_service_availability",
      title: "Open / waitlist / close a service",
      description:
        "Sets whether a service takes new orders: open, waitlist, or closed. Optionally changes its total monthly slots. Visible on mjfird.com/services right away.",
      writes: true,
      input: z.object({
        slug: z.string().min(1).describe("Service slug from list_services."),
        availability: z.enum(AVAILABILITY),
        slots_total: z.number().int().min(0).max(999).nullable().optional().describe("New slot limit; null = unlimited. Omit to keep it."),
      }),
      async run({ slug, availability, slots_total }) {
        const patch: Record<string, unknown> = { availability };
        if (slots_total !== undefined) patch.slots_total = slots_total;
        const row = must(
          await db.from("services").update(patch).eq("slug", slug).select("slug,title,availability,slots_total,slots_taken").maybeSingle(),
          "services",
        );
        if (!row) throw new ToolError(`No service with slug "${slug}". Use list_services to see slugs.`);
        refresh(["/admin/services", "/services", "/", `/services/${slug}`]);
        return row;
      },
    }),

    defineTool({
      name: "list_shop_products",
      title: "List shop products",
      description: "Products on mjfird.com/shop (digital and physical), with price, status, stock and number of downloadable files.",
      input: z.object({}),
      async run() {
        const rows = must(
          await db
            .from("shop_products")
            .select("id,slug,title,kind,price,status,stock,sort_order,updated_at,shop_product_files(count)")
            .order("sort_order", { ascending: true }),
          "shop_products",
        ) as Record<string, unknown>[];
        return rows.map(({ shop_product_files, ...p }) => ({
          ...p,
          price: money(p.price as number),
          files: Array.isArray(shop_product_files) ? ((shop_product_files[0] as { count?: number })?.count ?? 0) : 0,
          url: `/shop/${p.slug}`,
        }));
      },
    }),

    defineTool({
      name: "update_shop_product",
      title: "Change a shop product's price or status",
      description:
        "Changes a product's price (USD), publish status (draft/published) and/or stock. Refuses to publish a digital product that has no files to download.",
      writes: true,
      input: z.object({
        slug: z.string().min(1).describe("Product slug from list_shop_products."),
        price: z.number().positive().max(10000).optional(),
        status: z.enum(["draft", "published"]).optional(),
        stock: z.number().int().min(0).nullable().optional().describe("Physical products only; null = unlimited."),
      }),
      async run({ slug, price, status, stock }) {
        if (price === undefined && status === undefined && stock === undefined) throw new ToolError("Nothing to change.");
        const product = must(
          await db.from("shop_products").select("id,kind,shop_product_files(count)").eq("slug", slug).maybeSingle(),
          "shop_products",
        ) as { id: string; kind: string; shop_product_files: { count: number }[] } | null;
        if (!product) throw new ToolError(`No product with slug "${slug}".`);
        const files = product.shop_product_files?.[0]?.count ?? 0;
        if (status === "published" && product.kind === "digital" && files === 0)
          throw new ToolError("This digital product has no files yet. Upload them in /admin/shop before publishing.");
        if (stock !== undefined && product.kind !== "physical") throw new ToolError("Stock only applies to physical products.");

        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (price !== undefined) patch.price = Math.round(price * 100) / 100;
        if (status !== undefined) patch.status = status;
        if (stock !== undefined) patch.stock = stock;
        const row = must(
          await db.from("shop_products").update(patch).eq("id", product.id).select("slug,title,price,status,stock").single(),
          "shop_products",
        );
        refresh(["/admin/shop", "/shop", `/shop/${slug}`]);
        return row;
      },
    }),

    defineTool({
      name: "list_shop_orders",
      title: "List shop orders",
      description: "Orders from mjfird.com/shop, newest first, with their items and (for physical items) shipping status.",
      input: z.object({
        status: z.enum(SHOP_ORDER_STATUSES).optional().describe("Omit for every status."),
        limit,
      }),
      async run({ status, limit }) {
        let q = db
          .from("shop_orders")
          .select("ref,status,total,currency,contact_email,created_at,paid_at,fulfillment_status,shipping_country,shop_order_items(title,unit_price,kind,quantity)")
          .order("created_at", { ascending: false })
          .limit(limit);
        if (status) q = q.eq("status", status);
        return must(await q, "shop_orders");
      },
    }),
  ];
}
