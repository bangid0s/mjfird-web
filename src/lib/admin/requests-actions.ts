"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email";
import { manualAdvanceConflict, manualWritePlan, priceOf, toNumber } from "@/lib/commissions/status";
import {
  acceptOrder,
  addToGalleryIfShareable,
  bumpSlots,
  completeOrder,
  declineOrder,
  deliverOrder,
  moveStage,
  refreshOrder,
  type OrderMoveDeps,
} from "@/lib/commissions/order-moves";
import {
  PaymentUrlError,
  normalizePaymentUrl,
  paymentReadyEmailCopy,
  paymentWriteMessage,
  safePaymentUrl,
} from "@/lib/commissions/payment-link";
import { DeliveryUrlError, normalizeDeliveryUrl } from "@/lib/commissions/delivery-link";
import { readPaypalSandboxConfig } from "@/lib/payments/config";
import { formatUSD } from "@/lib/services/storefront";
import type { CommissionRequestRow } from "@/lib/supabase/types";
import { publishDeliveryToGallery } from "@/lib/commissions/delivery-gallery-run";

type State = { error?: string } | undefined;

/*
  Why the admin buttons felt stuck:
  - Every action awaited the client email (Resend) before the page could
    refresh, with no timeout. Emails now go out with after(), once the
    response — and the refreshed page — is already on its way.
  - The refresh was the last line, so anything failing after the database
    write left a changed request on an unchanged screen. Refresh now runs
    right after the write.
  - Thrown errors reach the browser as a generic message in production, so
    actions return { error } instead and the real reason is shown.
*/

/** Sends the email after the response is sent, so a slow mail API never holds up the screen. */
function emailLater(args: Parameters<typeof sendEmail>[0]) {
  after(() => sendEmail(args));
}

async function guard(fn: () => Promise<void>): Promise<State> {
  try {
    await fn();
    return undefined;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong. Please try again." };
  }
}

async function load(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("commission_requests").select("*").eq("id", id).single();
  if (!data) throw new Error("Request not found.");
  return { supabase, req: data as CommissionRequestRow };
}

/** What the shared order steps need, running as the signed-in artist. */
function moves(supabase: Awaited<ReturnType<typeof createClient>>): OrderMoveDeps {
  return {
    db: supabase,
    revalidate: revalidatePath,
    email: (mail) => {
      emailLater(mail);
      return null;
    },
    extra: (job) => job(),
    publishToGallery: publishDeliveryToGallery,
  };
}

function refresh(id: string) {
  refreshOrder({ revalidate: revalidatePath }, id);
}

function missingDbObject(message: string, name: string) {
  return message.includes(name) && message.includes("does not exist");
}

async function checkoutTableState(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { error } = await supabase.from("commission_paypal_checkouts").select("request_id").limit(1);
  if (!error) return "present" as const;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  if (code === "42P01" || missingDbObject(error.message, "commission_paypal_checkouts")) return "absent" as const;
  return "unknown" as const;
}

export async function acceptRequest(id: string, formData: FormData): Promise<State> {
  return guard(() => acceptRequestNow(id, formData));
}

async function acceptRequestNow(id: string, formData: FormData) {
  const { supabase, req } = await load(id);
  const raw = Number.parseFloat(String(formData.get("final_price") ?? ""));
  await acceptOrder(moves(supabase), req, {
    finalPrice: Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : priceOf(req),
    note: String(formData.get("artist_note") ?? "").trim(),
    paymentUrl: readPaymentUrl(formData),
  });
}

function readPaymentUrl(formData: FormData) {
  try {
    return normalizePaymentUrl(String(formData.get("payment_url") ?? ""));
  } catch (err) {
    throw new Error(err instanceof PaymentUrlError ? err.message : "Use an https link on paypal.com or paypal.me.");
  }
}

/** Paste, replace, or clear the PayPal link. Does not change status or price. */
export async function setPaymentUrl(id: string, formData: FormData): Promise<State> {
  return guard(() => setPaymentUrlNow(id, formData));
}

async function setPaymentUrlNow(id: string, formData: FormData) {
  const { supabase, req } = await load(id);
  if (req.status !== "pending" && req.status !== "awaiting_payment") {
    throw new Error("The payment link can only be changed while the request is pending or awaiting payment.");
  }
  const paymentUrl = readPaymentUrl(formData);
  const previous = safePaymentUrl(req.payment_url);
  const { error } = await supabase.rpc("set_commission_payment_url", { p_request_id: id, p_url: paymentUrl });
  if (error) throw new Error(paymentWriteMessage(error.message) ?? error.message);

  if (req.status === "awaiting_payment" && paymentUrl && paymentUrl !== previous) {
    const amount = toNumber(req.final_price);
    const mail = paymentReadyEmailCopy({
      contactName: req.contact_name,
      serviceTitle: req.service_title,
      ref: req.ref,
      priceLabel: amount === null ? null : formatUSD(amount),
      requestId: id,
    });
    emailLater({ to: req.contact_email, subject: mail.subject, lines: mail.lines, cta: mail.cta });
  }
  refresh(id);
}

/** Turn the automatic reminders and slot release off or on for one unpaid order. */
export async function setPaymentFollowUp(id: string, on: boolean): Promise<State> {
  return guard(async () => {
    const supabase = await createClient();
    const { error } = await supabase
      .from("commission_requests")
      // Back on starts from the first reminder, so the client gets the full notice again.
      .update(on ? { payment_followup_paused: false, payment_reminders: 0, payment_reminded_at: null } : { payment_followup_paused: true })
      .eq("id", id)
      .eq("status", "awaiting_payment");
    if (error) throw new Error(error.message);
    refresh(id);
  });
}

export async function declineRequest(id: string, formData: FormData): Promise<State> {
  return guard(() => declineRequestNow(id, formData));
}

async function declineRequestNow(id: string, formData: FormData) {
  const { supabase, req } = await load(id);
  await declineOrder(moves(supabase), req, String(formData.get("artist_note") ?? "").trim());
}

/** Move a request one step along the happy path. */
export async function advanceRequest(id: string): Promise<State> {
  return guard(() => advanceRequestNow(id));
}

async function advanceRequestNow(id: string) {
  const { supabase, req } = await load(id);
  if (req.status === "in_progress") {
    await deliverOrder(moves(supabase), req);
    return;
  }
  if (req.status === "delivered") {
    await completeOrder(moves(supabase), req);
    return;
  }
  if (req.status !== "awaiting_payment") throw new Error("Nothing to advance.");

  const { error } = await supabase.rpc("mark_commission_paid_manual", { p_request_id: id });
  if (error && missingDbObject(error.message, "mark_commission_paid_manual")) {
    const plan = manualWritePlan({
      rpcMissing: true,
      checkoutTable: await checkoutTableState(supabase),
      paypalEnabled: readPaypalSandboxConfig() !== null,
    });
    if (plan !== "legacy") throw new Error("PayPal checkout can't change this request until its database functions are installed.");
    const { data: updated, error: legacyError } = await supabase
      .from("commission_requests")
      .update({ status: "in_progress", paid_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "awaiting_payment")
      .select("id");
    if (legacyError || !updated || updated.length === 0) throw new Error("This request changed. Refresh and try again.");
  } else if (error) {
    throw new Error(manualAdvanceConflict(error.message));
  }

  emailLater({
    to: req.contact_email,
    subject: `Work has started on #${req.ref}`,
    lines: [`Hi ${req.contact_name},`, "Payment is confirmed and I've started on your commission."],
    cta: { label: "View request", path: `/account/requests/${id}` },
  });
  refresh(id);
}

export async function cancelRequestAsAdmin(id: string): Promise<State> {
  return guard(() => cancelRequestAsAdminNow(id));
}

async function cancelRequestAsAdminNow(id: string) {
  const { supabase, req } = await load(id);
  if (["completed", "declined", "cancelled"].includes(req.status)) throw new Error("Already closed.");
  const { error } = await supabase.rpc("admin_cancel_commission_request", { p_request_id: id });
  if (error && missingDbObject(error.message, "admin_cancel_commission_request")) {
    const plan = manualWritePlan({
      rpcMissing: true,
      checkoutTable: await checkoutTableState(supabase),
      paypalEnabled: readPaypalSandboxConfig() !== null,
    });
    if (plan !== "legacy") throw new Error("PayPal checkout can't change this request until its database functions are installed.");
    const { error: legacyError } = await supabase.from("commission_requests").update({ status: "cancelled" }).eq("id", id);
    if (legacyError) throw new Error("This request changed. Refresh and try again.");
    if (req.status !== "pending") await bumpSlots(moves(supabase), req.service_id, -1);
  } else if (error) {
    throw new Error(manualAdvanceConflict(error.message));
  }
  refresh(id);
}

export async function saveArtistNote(id: string, formData: FormData): Promise<State> {
  return guard(() => saveArtistNoteNow(id, formData));
}

async function saveArtistNoteNow(id: string, formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("commission_requests")
    .update({ artist_note: String(formData.get("artist_note") ?? "").trim() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  refresh(id);
}

export async function addDeliveryFiles(id: string, paths: string[]): Promise<State> {
  return guard(() => addDeliveryFilesNow(id, paths));
}

async function addDeliveryFilesNow(id: string, paths: string[]) {
  const { supabase, req } = await load(id);
  const valid = paths.filter((p) => p.startsWith(`${req.client_id}/deliveries/${id}/`) && !p.includes(".."));
  const { error } = await supabase
    .from("commission_requests")
    .update({ delivery_paths: [...req.delivery_paths, ...valid] })
    .eq("id", id);
  if (error) throw new Error(error.message);
  refresh(id);
  // Files added after the request was already marked Delivered still count.
  if (req.status === "delivered" || req.status === "completed") {
    await addToGalleryIfShareable(moves(supabase), { ...req, delivery_paths: [...req.delivery_paths, ...valid] });
  }
}

/** Paste, replace, or clear the drop link for finished files. */
export async function setDeliveryUrl(id: string, formData: FormData): Promise<State> {
  return guard(() => setDeliveryUrlNow(id, formData));
}

async function setDeliveryUrlNow(id: string, formData: FormData) {
  let url: string | null;
  try {
    url = normalizeDeliveryUrl(String(formData.get("delivery_url") ?? ""));
  } catch (err) {
    throw new Error(err instanceof DeliveryUrlError ? err.message : "Use a full https:// link.");
  }
  const { supabase } = await load(id);
  const { error } = await supabase.from("commission_requests").update({ delivery_url: url }).eq("id", id);
  if (error) {
    if (missingDbObject(error.message, "delivery_url") || error.message.includes("'delivery_url' column")) {
      throw new Error("Run supabase/migrations/0040_delivery_link_and_hero_cta.sql first, then save again.");
    }
    throw new Error(error.message);
  }
  refresh(id);
}

export async function removeDeliveryFile(id: string, path: string): Promise<State> {
  return guard(() => removeDeliveryFileNow(id, path));
}

async function removeDeliveryFileNow(id: string, path: string) {
  const { supabase, req } = await load(id);
  await supabase.storage.from("commissions").remove([path]);
  await supabase
    .from("commission_requests")
    .update({ delivery_paths: req.delivery_paths.filter((p) => p !== path) })
    .eq("id", id);
  refresh(id);
}

export async function postAdminMessage(id: string, _prev: State, formData: FormData): Promise<State> {
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { error: "Write a message first." };
  const { supabase, req } = await load(id);
  const { error } = await supabase.from("commission_messages").insert({ request_id: id, body });
  if (error) return { error: error.message };

  emailLater({
    to: req.contact_email,
    subject: `New message about your request #${req.ref}`,
    lines: [`Hi ${req.contact_name},`, body],
    cta: { label: "Reply", path: `/account/requests/${id}` },
  });
  refresh(id);
  return undefined;
}

// ---------- work stages (0047_work_stages.sql) ----------

/** Set which stage the order is at. Moving forward notifies the client (database trigger). */
export async function setWorkStage(id: string, index: number): Promise<State> {
  return guard(async () => {
    const { supabase, req } = await load(id);
    await moveStage(moves(supabase), req, index);
  });
}
