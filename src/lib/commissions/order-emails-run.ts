import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMISSION_EMAIL, type sendEmail } from "@/lib/email";
import type { notifyStudio } from "@/lib/notifications/studio";
import { priceOf } from "@/lib/commissions/status";
import {
  INVITE_AFTER_DAYS,
  INVITE_UNTIL_DAYS,
  dueInvites,
  orderFollowUp,
  paymentReminderCopy,
  reorderInviteCopy,
  slotReleasedCopy,
} from "@/lib/commissions/order-emails";
import { formatUSD } from "@/lib/services/storefront";
import type { CommissionRequestRow } from "@/lib/supabase/types";

/*
  The daily order emails (/api/cron/order-emails), with the service-role client.
  order-emails.ts decides what is due.

  Each email is claimed in the database before it is sent, and the claim is
  undone if sending fails. Two runs at once can't send it twice, a failed one is
  tried again the next day, and a slot is never released on the strength of a
  reminder that didn't go out.
*/

export type OrderEmailDeps = {
  db: SupabaseClient;
  send: typeof sendEmail;
  notify: typeof notifyStudio;
  /** Whether PayPal checkout is on the request page, for orders without a payment link. */
  checkoutAvailable: (req: CommissionRequestRow) => boolean;
  /** Ids of the services taking requests today. */
  openServiceIds: () => Promise<string[]>;
  now?: number;
};

export type OrderEmailResult = { reminders: number; released: number; invites: number; errors: string[] };

export class MigrationMissingError extends Error {}

const DAY = 24 * 3600 * 1000;

export async function runOrderEmails(deps: OrderEmailDeps): Promise<OrderEmailResult> {
  const result: OrderEmailResult = { reminders: 0, released: 0, invites: 0, errors: [] };
  await followUpUnpaid(deps, result);
  await inviteBack(deps, result);
  return result;
}

function failOn(error: { code?: string; message: string } | null, what: string) {
  if (!error) return;
  if (error.code === "42703") throw new MigrationMissingError("Run supabase/migrations/0064_order_followups.sql first.");
  throw new Error(`Couldn't load ${what}: ${error.message}`);
}

/** One order going wrong must not stop the others. */
async function each<T extends { ref: number }>(rows: T[], result: OrderEmailResult, work: (row: T) => Promise<void>) {
  for (const row of rows) {
    try {
      await work(row);
    } catch (err) {
      result.errors.push(`#${row.ref}: ${err instanceof Error ? err.message : "failed"}`);
    }
  }
}

async function followUpUnpaid({ db, send, notify, checkoutAvailable, now = Date.now() }: OrderEmailDeps, result: OrderEmailResult) {
  const { data, error } = await db
    .from("commission_requests")
    .select("*")
    .eq("status", "awaiting_payment")
    .eq("payment_followup_paused", false);
  failOn(error, "unpaid orders");
  const orders = (data ?? []) as CommissionRequestRow[];
  if (orders.length === 0) return;

  const { data: messages, error: messagesError } = await db
    .from("commission_messages")
    .select("request_id, created_at")
    .eq("from_admin", false)
    .in("request_id", orders.map((o) => o.id))
    .order("created_at");
  failOn(messagesError, "messages");
  // Oldest first, so the last one written stays.
  const lastMessage = new Map((messages ?? []).map((m) => [m.request_id as string, m.created_at as string]));

  await each(orders, result, async (order) => {
    const due = orderFollowUp(order, {
      now,
      checkoutAvailable: checkoutAvailable(order),
      lastClientMessageAt: lastMessage.get(order.id),
    });
    if (due?.kind === "remind") {
      if (!(await claimReminder(db, order, due.step, now))) return;
      const mail = paymentReminderCopy(order, due.step, due.heldThrough);
      if (!(await send({ to: order.contact_email, replyTo: COMMISSION_EMAIL, ...mail }))) {
        await undoReminder(db, order);
        throw new Error("payment reminder not sent");
      }
      result.reminders += 1;
      // The artist's turn to look: the money may be in PayPal already.
      if (due.step === 2) {
        await notify("reminder", {
          to: COMMISSION_EMAIL,
          subject: `#${order.ref} still unpaid: slot held through ${due.heldThrough}`,
          lines: [
            `${order.contact_name} just got the second reminder for ${order.service_title} (${formatUSD(priceOf(order))}).`,
            `If nothing changes, the request closes after ${due.heldThrough} and the slot is free again.`,
            "Paid already? Mark it paid. Agreed on more time? Turn off the automatic follow-up on the request page.",
          ],
          cta: { label: "Open request", path: `/admin/requests/${order.id}` },
        });
      }
    } else if (due?.kind === "release") {
      const { data: released, error: releaseError } = await db.rpc("release_unpaid_commission_request", { p_request_id: order.id });
      if (releaseError) throw new Error(releaseError.message);
      if (released !== true) return;
      result.released += 1;
      const [told] = await Promise.all([
        send({ to: order.contact_email, replyTo: COMMISSION_EMAIL, ...slotReleasedCopy(order) }),
        notify("cancelled", {
          to: COMMISSION_EMAIL,
          subject: `#${order.ref} released: payment never came`,
          lines: [
            `${order.contact_name}'s ${order.service_title} (${formatUSD(priceOf(order))}) was closed after two reminders. The slot is free again.`,
            "If the PayPal link was an invoice, cancel it there so it can't be paid by mistake.",
          ],
          cta: { label: "Open request", path: `/admin/requests/${order.id}` },
        }),
      ]);
      if (!told) throw new Error("slot released, but the client email was not sent");
    }
  });
}

/** Take this reminder, unless another run or a pause got there first. */
async function claimReminder(db: SupabaseClient, order: CommissionRequestRow, step: 1 | 2, now: number) {
  const update = db
    .from("commission_requests")
    .update({ payment_reminders: step, payment_reminded_at: new Date(now).toISOString() })
    .eq("id", order.id)
    .eq("status", "awaiting_payment")
    .eq("payment_followup_paused", false);
  const { data, error } = await (
    order.payment_reminded_at ? update.eq("payment_reminded_at", order.payment_reminded_at) : update.is("payment_reminded_at", null)
  ).select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

async function undoReminder(db: SupabaseClient, order: CommissionRequestRow) {
  const { error } = await db
    .from("commission_requests")
    .update({ payment_reminders: order.payment_reminders, payment_reminded_at: order.payment_reminded_at })
    .eq("id", order.id);
  if (error) throw new Error(`reminder not sent, and still marked as sent: ${error.message}`);
}

async function inviteBack({ db, send, openServiceIds, now = Date.now() }: OrderEmailDeps, result: OrderEmailResult) {
  const daysAgo = (days: number) => new Date(now - days * DAY).toISOString();
  const { data: finished, error } = await db
    .from("commission_requests")
    .select("client_id")
    .eq("status", "completed")
    .is("reorder_invited_at", null)
    // A day wider on both sides: dueInvites() counts whole days.
    .gte("completed_at", daysAgo(INVITE_UNTIL_DAYS + 1))
    .lte("completed_at", daysAgo(INVITE_AFTER_DAYS - 1));
  failOn(error, "completed orders");
  const clients = [...new Set((finished ?? []).map((r) => r.client_id as string))];
  if (clients.length === 0) return;

  const [{ data: rows, error: rowsError }, { data: off, error: offError }, open] = await Promise.all([
    db.from("commission_requests").select("*").in("client_id", clients),
    db.from("client_profiles").select("id").in("id", clients).not("reorder_emails_off_at", "is", null),
    openServiceIds(),
  ]);
  failOn(rowsError, "client orders");
  failOn(offError, "email choices");

  const due = dueInvites((rows ?? []) as CommissionRequestRow[], {
    now,
    optedOut: new Set((off ?? []).map((p) => p.id as string)),
    openServices: new Set(open),
  });
  await each(due, result, async (order) => {
    const mark = (at: string | null) => db.from("commission_requests").update({ reorder_invited_at: at }).eq("id", order.id);
    const { data: claimed, error: claimError } = await mark(new Date(now).toISOString()).is("reorder_invited_at", null).select("id");
    if (claimError) throw new Error(claimError.message);
    if (!claimed?.length) return;
    const sent = await send({
      to: order.contact_email,
      replyTo: COMMISSION_EMAIL,
      ...reorderInviteCopy(order),
      unsubscribe: { page: `/unsubscribe/${order.id}`, oneClick: `/api/email/unsubscribe/${order.id}` },
    });
    if (!sent) {
      const { error: undoError } = await mark(null);
      throw new Error(undoError ? `invite not sent, and still marked as sent: ${undoError.message}` : "invite not sent");
    }
    result.invites += 1;
  });
}
