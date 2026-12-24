import type { SupabaseClient } from "@supabase/supabase-js";
import type { sendEmail } from "@/lib/email";
import { isQuoteRequest } from "@/lib/commissions/quote";
import { acceptEmailCopy, paymentWriteMessage, safePaymentUrl } from "@/lib/commissions/payment-link";
import { formatUSD } from "@/lib/services/storefront";
import type { CommissionRequestRow } from "@/lib/supabase/types";

/*
  The steps an order takes that don't touch money already paid: accept,
  decline, work stage, delivered, completed. Used by the buttons in /admin
  (the artist's own session) and by the admin MCP (service role, for Fird HQ),
  so both follow the same rules and send the same emails.

  Not here: marking paid, cancelling, refunds and messages. The database only
  allows those from a signed-in admin (is_admin()), so they stay in /admin.

  Every write names the status it expects, so two screens open at once can't
  move the same order twice or email the client twice.
*/

type Mail = Parameters<typeof sendEmail>[0];

/** true = sent, false = not sent, null = queued or not known yet. */
export type EmailOutcome = boolean | null;

export type OrderMoveDeps = {
  db: SupabaseClient;
  revalidate: (path: string, type?: "page" | "layout") => void;
  email: (mail: Mail) => EmailOutcome | Promise<EmailOutcome>;
  /** Runs slow extra work (the gallery image). /admin waits for it, the MCP does it after replying. */
  extra: (job: () => Promise<void>) => void | Promise<void>;
  /** Injected so this file never loads sharp by itself. */
  publishToGallery: (db: SupabaseClient, req: CommissionRequestRow) => Promise<{ status: string; reason?: string }>;
};

/** A problem the person can act on. The message is shown as is. */
export class OrderMoveError extends Error {}

const CHANGED = "This request changed. Refresh and try again.";

function dbProblem(message: string) {
  if (message.includes("capture_recorded")) return "PayPal already captured this payment.";
  if (message.includes("capture_in_progress")) return "PayPal checkout is in progress. Refresh to confirm before changing this request.";
  return paymentWriteMessage(message) ?? message;
}

export function refreshOrder({ revalidate }: Pick<OrderMoveDeps, "revalidate">, id: string) {
  revalidate("/admin/requests");
  revalidate(`/admin/requests/${id}`);
  revalidate(`/account/requests/${id}`);
  revalidate("/account");
}

/** Slot counting is bookkeeping: if it fails, the request change still stands, so log instead of erroring. */
export async function bumpSlots({ db, revalidate }: Pick<OrderMoveDeps, "db" | "revalidate">, serviceId: string | null, delta: 1 | -1) {
  if (!serviceId) return;
  try {
    const { data } = await db.from("services").select("slots_taken").eq("id", serviceId).single();
    if (!data) return;
    const { error } = await db
      .from("services")
      .update({ slots_taken: Math.max(0, (data.slots_taken ?? 0) + delta) })
      .eq("id", serviceId);
    if (error) console.error("[requests] slot count not updated:", error.message);
    revalidate("/services");
    revalidate("/services/[slug]", "page");
  } catch (err) {
    console.error("[requests] slot count not updated:", err instanceof Error ? err.message : err);
  }
}

/**
 * A shareable delivered order lands in the public gallery by itself. Runs
 * after the request is saved and never fails the action: a gallery problem
 * is logged, the delivery stands.
 */
export async function addToGalleryIfShareable(
  { db, revalidate, publishToGallery }: Pick<OrderMoveDeps, "db" | "revalidate" | "publishToGallery">,
  req: CommissionRequestRow,
) {
  const result = await publishToGallery(db, req);
  if (result.status === "added") {
    revalidate("/gallery");
    revalidate("/admin/gallery");
    revalidate("/services", "layout");
  } else if (result.status === "failed") {
    console.error(`Gallery: could not add request ${req.id}: ${result.reason}`);
  }
}

/** Writes only if the order is still where we think it is. */
async function writeFrom(
  db: SupabaseClient,
  req: Pick<CommissionRequestRow, "id" | "status">,
  patch: Partial<CommissionRequestRow>,
) {
  const { data, error } = await db.from("commission_requests").update(patch).eq("id", req.id).eq("status", req.status).select("id");
  if (error) throw new OrderMoveError(dbProblem(error.message));
  if (!data || data.length === 0) throw new OrderMoveError(CHANGED);
}

const viewRequest = (id: string) => ({ label: "View request", path: `/account/requests/${id}` });

/** pending → awaiting_payment, with the final price. Emails the client. `paymentUrl` is already normalized. */
export async function acceptOrder(
  deps: OrderMoveDeps,
  req: CommissionRequestRow,
  input: { finalPrice: number; note: string; paymentUrl: string | null },
): Promise<{ emailed: EmailOutcome }> {
  if (req.status !== "pending") throw new OrderMoveError("Only pending requests can be accepted.");
  if (isQuoteRequest(req) && !(input.finalPrice > 0)) {
    throw new OrderMoveError("This is a custom quote. Enter the price before accepting.");
  }
  await writeFrom(deps.db, req, {
    status: "awaiting_payment",
    final_price: input.finalPrice,
    artist_note: input.note,
    accepted_at: new Date().toISOString(),
    ...(input.paymentUrl && { payment_url: input.paymentUrl }),
  });
  refreshOrder(deps, req.id);
  await bumpSlots(deps, req.service_id, 1);

  const mail = acceptEmailCopy({
    contactName: req.contact_name,
    serviceTitle: req.service_title,
    packageName: req.package_name,
    ref: req.ref,
    priceLabel: formatUSD(input.finalPrice),
    note: input.note,
    paymentReady: Boolean(input.paymentUrl || safePaymentUrl(req.payment_url)),
    requestId: req.id,
  });
  return { emailed: await deps.email({ to: req.contact_email, subject: mail.subject, lines: mail.lines, cta: mail.cta }) };
}

/** pending → declined. Emails the client. */
export async function declineOrder(deps: OrderMoveDeps, req: CommissionRequestRow, note: string): Promise<{ emailed: EmailOutcome }> {
  if (req.status !== "pending") throw new OrderMoveError("Only pending requests can be declined.");
  await writeFrom(deps.db, req, { status: "declined", artist_note: note });
  refreshOrder(deps, req.id);
  return {
    emailed: await deps.email({
      to: req.contact_email,
      subject: `About your request for ${req.service_title} (#${req.ref})`,
      lines: [
        `Hi ${req.contact_name},`,
        `Thank you for your request for ${req.service_title}. Unfortunately I'm not able to take it on this time.`,
        ...(note ? [note] : []),
      ],
      cta: viewRequest(req.id),
    }),
  };
}

/** in_progress → delivered. Emails the client; a shareable piece goes to the gallery. */
export async function deliverOrder(deps: OrderMoveDeps, req: CommissionRequestRow): Promise<{ emailed: EmailOutcome }> {
  if (req.status !== "in_progress") throw new OrderMoveError("Only orders in progress can be marked delivered.");
  const deliveredAt = new Date().toISOString();
  await writeFrom(deps.db, req, { status: "delivered", delivered_at: deliveredAt });
  refreshOrder(deps, req.id);
  const emailed = await deps.email({
    to: req.contact_email,
    subject: `Your ${req.service_title} is ready (#${req.ref})`,
    lines: [`Hi ${req.contact_name},`, "Your files are ready — open your request to download them."],
    cta: viewRequest(req.id),
  });
  await deps.extra(() => addToGalleryIfShareable(deps, { ...req, status: "delivered", delivered_at: deliveredAt }));
  return { emailed };
}

/** delivered → completed. Frees the slot and emails the client a thank-you with the review link. */
export async function completeOrder(deps: OrderMoveDeps, req: CommissionRequestRow): Promise<{ emailed: EmailOutcome }> {
  if (req.status !== "delivered") throw new OrderMoveError("Only delivered orders can be marked completed.");
  await writeFrom(deps.db, req, { status: "completed", completed_at: new Date().toISOString() });
  refreshOrder(deps, req.id);
  await bumpSlots(deps, req.service_id, -1);
  return {
    emailed: await deps.email({
      to: req.contact_email,
      subject: `Completed: ${req.service_title} (#${req.ref})`,
      lines: [
        `Hi ${req.contact_name},`,
        "This commission is now complete. Thank you so much!\n\nIf you have a minute, you can leave a short review from your request page. It helps other clients feel confident ordering, and you choose whether it's shown publicly.",
      ],
      cta: viewRequest(req.id),
    }),
  };
}

/** Moves the progress marker (0-based). No email: going forward leaves a notification in the client's account. */
export async function moveStage(deps: Pick<OrderMoveDeps, "db" | "revalidate">, req: CommissionRequestRow, index: number) {
  const stages = req.work_stages ?? [];
  if (req.status !== "in_progress" || stages.length === 0) {
    throw new OrderMoveError("Stages are only used while a request is in progress.");
  }
  if (!Number.isInteger(index) || index < 0 || index >= stages.length) throw new OrderMoveError("That stage doesn't exist.");
  const { data, error } = await deps.db
    .from("commission_requests")
    .update({ stage_index: index })
    .eq("id", req.id)
    .eq("status", "in_progress")
    .select("id");
  if (error) {
    throw new OrderMoveError(
      error.message.includes("stage_index") && /does not exist|schema cache/.test(error.message)
        ? "Work stages need the database update: run supabase/migrations/0047_work_stages.sql, then try again."
        : dbProblem(error.message),
    );
  }
  if (!data || data.length === 0) throw new OrderMoveError(CHANGED);
  refreshOrder(deps, req.id);
}
