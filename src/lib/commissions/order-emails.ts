import { clientPaymentView } from "@/lib/commissions/payment-link";
import { OPEN_STATUSES, priceOf, toNumber } from "@/lib/commissions/status";
import { formatUSD } from "@/lib/services/storefront";
import type { CommissionRequestRow, CommissionStatus } from "@/lib/supabase/types";

/*
  When the automatic order emails go out, and what they say.

  Unpaid orders, counted from the day the client could first pay:
    day 2   first reminder
    day 5   second reminder
    day 10  slot released

  A release always comes at least RELEASE_GAP days after the second reminder.
  An order that was already old when this was switched on, or a run that was
  missed, therefore still gets both reminders and the full notice. A client who
  wrote back gets RELEASE_GAP days from their message too.

  Everything counts in whole UTC days, so the job starting a little earlier or
  later than yesterday never skips a step. It runs at 14:00 UTC, when the day
  before is over in every time zone: "held through 3 January" is then true
  wherever the client lives.

  Pure functions. order-emails-run.ts loads the rows and does the sending.
*/

export const FIRST_REMINDER_DAY = 2;
export const SECOND_REMINDER_DAY = 5;
export const RELEASE_DAY = 10;
/** Fewest days between the two reminders. */
export const REMINDER_GAP = 3;
/** Fewest days between the last reminder (or the client's last message) and the release. */
export const RELEASE_GAP = 5;

export const INVITE_AFTER_DAYS = 30;
/** Older than this and the moment has passed: no invite. */
export const INVITE_UNTIL_DAYS = 45;

const DAY = 24 * 3600 * 1000;

const dayOf = (at: number | string) => Math.floor((typeof at === "number" ? at : Date.parse(at)) / DAY);

/** "3 January". Dates in these emails are days, not moments. */
const dayLabel = (day: number) =>
  new Date(day * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

// ---------- unpaid orders ----------

export type UnpaidOrder = Pick<
  CommissionRequestRow,
  "status" | "accepted_at" | "payment_url_set_at" | "payment_reminders" | "payment_reminded_at" | "payment_followup_paused"
>;

export type FollowUp =
  | { kind: "remind"; step: 1 | 2; heldThrough: string }
  | { kind: "release" }
  /** Nothing today. */
  | { kind: "wait"; sent: number; heldThrough: string };

/**
 * What today asks for on one unpaid order, or null when it isn't followed up:
 * not awaiting payment, paused, or the client has no way to pay yet.
 */
export function paymentFollowUp(
  order: UnpaidOrder,
  input: { now: number; canPay: boolean; lastClientMessageAt?: string | null },
): FollowUp | null {
  // Undefined until migration 0064: then nothing is followed up at all.
  if (order.status !== "awaiting_payment" || order.payment_reminders === undefined || order.payment_followup_paused) return null;
  if (!input.canPay || !order.accepted_at) return null;

  const today = dayOf(input.now);
  const payable = Math.max(Date.parse(order.accepted_at), order.payment_url_set_at ? Date.parse(order.payment_url_set_at) : 0);
  const start = dayOf(payable);

  // A new payment link starts the count again.
  const reminded = order.payment_reminded_at && Date.parse(order.payment_reminded_at) >= payable ? order.payment_reminded_at : null;
  const sent = reminded ? order.payment_reminders : 0;
  const lastReminder = reminded ? dayOf(reminded) : null;

  // The day each step happens, or will happen at the earliest.
  const first = sent >= 1 ? null : Math.max(start + FIRST_REMINDER_DAY, today);
  const second = sent >= 2 ? null : Math.max(start + SECOND_REMINDER_DAY, (first ?? lastReminder!) + REMINDER_GAP, today);
  const release = Math.max(
    start + RELEASE_DAY,
    (second ?? lastReminder!) + RELEASE_GAP,
    input.lastClientMessageAt ? dayOf(input.lastClientMessageAt) + RELEASE_GAP : 0,
  );

  const heldThrough = dayLabel(release - 1);
  if (first === today) return { kind: "remind", step: 1, heldThrough };
  if (first === null && second === today) return { kind: "remind", step: 2, heldThrough };
  if (second === null && today >= release) return { kind: "release" };
  return { kind: "wait", sent, heldThrough };
}

/** paymentFollowUp() for a whole order row, working out whether the client can pay. */
export function orderFollowUp(
  order: UnpaidOrder & Pick<CommissionRequestRow, "payment_url" | "final_price">,
  input: { now?: number; checkoutAvailable: boolean; lastClientMessageAt?: string | null },
) {
  const view = clientPaymentView({
    status: order.status,
    paymentUrl: order.payment_url,
    finalPrice: order.final_price,
    checkoutAvailable: input.checkoutAvailable,
  });
  return paymentFollowUp(order, {
    now: input.now ?? Date.now(),
    canPay: (toNumber(order.final_price) ?? 0) > 0 && (view.kind === "link" || view.kind === "checkout"),
    lastClientMessageAt: input.lastClientMessageAt,
  });
}

/** Where the follow-up stands, for the admin request page. */
export function followUpNote(followUp: FollowUp | null, paused: boolean): string {
  if (paused) return "Off for this order: no reminders, and the slot stays held until you cancel.";
  if (!followUp) return "Starts once there is a price and a payment link.";
  if (followUp.kind === "release") return "Both reminders are sent and the time is up. The slot is released on the next daily run (21:00 WIB).";
  const sent = followUp.kind === "remind" ? followUp.step - 1 : followUp.sent;
  return `${sent} of 2 reminders sent. Slot held through ${followUp.heldThrough}, then released if still unpaid.`;
}

type Mail = { subject: string; lines: string[]; cta: { label: string; path: string } };
type MailOrder = Pick<CommissionRequestRow, "id" | "ref" | "contact_name" | "service_title" | "final_price" | "estimated_total">;

export function paymentReminderCopy(order: MailOrder, step: 1 | 2, heldThrough: string): Mail {
  const price = formatUSD(priceOf(order));
  const cta = { label: `Pay ${price}`, path: `/account/requests/${order.id}` };
  const paid = "Already paid? Thank you, and please ignore this. I confirm payments by hand, so it can take a little while to show.";
  if (step === 1) {
    return {
      subject: `Payment reminder: ${order.service_title} (#${order.ref})`,
      lines: [
        `Hi ${order.contact_name},`,
        `Your ${order.service_title} is accepted and I'm holding a slot for you. Work starts as soon as the ${price} payment comes through.`,
        `I'll hold the slot through ${heldThrough}.`,
        "Need more time, or a different way to pay? Reply to this email or write on your request page.",
        paid,
      ],
      cta,
    };
  }
  return {
    subject: `Last reminder: your slot is held through ${heldThrough} (#${order.ref})`,
    lines: [
      `Hi ${order.contact_name},`,
      `Your ${order.service_title} (${price}) is still waiting for payment. I'm holding your slot through ${heldThrough}. After that it goes to the next person.`,
      "Still want it but need more time? Just tell me, here or on your request page, and I'll keep it for you.",
      "Changed your mind? No problem, and nothing to do. The request closes by itself.",
      paid,
    ],
    cta,
  };
}

export function slotReleasedCopy(order: MailOrder): Mail {
  return {
    subject: `Your slot was released: ${order.service_title} (#${order.ref})`,
    lines: [
      `Hi ${order.contact_name},`,
      `The payment for your ${order.service_title} didn't arrive, so I've closed the request and given the slot back. You don't owe anything.`,
      "Your brief is saved. If you'd still like the piece, you can order again with everything already filled in.",
      "Please don't use the old payment link. If you did pay, reply to this email and I'll sort it out right away.",
    ],
    cta: { label: "Order again", path: reorderHref(order.id) },
  };
}

// ---------- order again ----------

export const reorderHref = (requestId: string) => `/account/requests/${requestId}/reorder`;

/** A finished or cancelled order can be started again. A declined one can't: the answer was no. */
export const canReorder = (status: CommissionStatus) => status === "completed" || status === "cancelled";

type InviteRow = Pick<
  CommissionRequestRow,
  "id" | "client_id" | "status" | "created_at" | "completed_at" | "reorder_invited_at" | "service_id"
>;

/**
 * Completed orders whose client should get the "order again" email today: one
 * per order, once, and never while they have a newer or still-open request.
 */
export function dueInvites<T extends InviteRow>(
  rows: T[],
  input: { now: number; optedOut: Set<string>; openServices: Set<string> },
): T[] {
  const today = dayOf(input.now);
  const byClient = new Map<string, T[]>();
  for (const r of rows) byClient.set(r.client_id, [...(byClient.get(r.client_id) ?? []), r]);

  return rows.filter((r) => {
    if (r.status !== "completed" || !r.completed_at || r.reorder_invited_at) return false;
    if (input.optedOut.has(r.client_id) || !r.service_id || !input.openServices.has(r.service_id)) return false;
    const age = today - dayOf(r.completed_at);
    if (age < INVITE_AFTER_DAYS || age > INVITE_UNTIL_DAYS) return false;
    return byClient.get(r.client_id)!.every((other) => other.id === r.id || !supersedes(other, r));
  });
}

/** Whether `other` makes an invite about `done` pointless. */
function supersedes(other: InviteRow, done: InviteRow) {
  if ((OPEN_STATUSES as CommissionStatus[]).includes(other.status)) return true;
  return other.created_at > done.created_at || (other.completed_at ?? "") > done.completed_at!;
}

export function reorderInviteCopy(order: Pick<CommissionRequestRow, "id" | "ref" | "contact_name" | "service_title">): Mail {
  return {
    subject: "Need another piece? Your last brief is saved",
    lines: [
      `Hi ${order.contact_name},`,
      `It's been about a month since I finished your ${order.service_title} (#${order.ref}). I hope you're enjoying it!`,
      "If you have another piece in mind, you can start from that brief. Everything you wrote is already filled in, so you only change what's different.",
      "No rush, and nothing to do if you don't need anything.",
    ],
    cta: { label: "Order again", path: reorderHref(order.id) },
  };
}
