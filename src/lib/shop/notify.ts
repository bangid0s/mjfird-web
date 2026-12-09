import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMISSION_EMAIL, sendEmail } from "@/lib/email";
import { notifyStudio } from "@/lib/notifications/studio";
import { formatUsd } from "@/lib/shop/format";

/** Copy for a settled shop order. Pure, so it can be tested without email. */
export function shopPurchaseEmails(order: { id: string; ref: number; total: unknown; contact_email: string }, titles: string[]) {
  const list = titles.length ? titles.join(", ") : "your purchase";
  return {
    client: {
      subject: `Your download is ready: ${list}`,
      lines: [
        `Thanks for your order (MJFS-${order.ref}, ${formatUsd(order.total)}).`,
        `${list} ${titles.length > 1 ? "are" : "is"} now in your account. Sign in and open Purchases to download.`,
        "Downloads only work from your own account, so keep your sign-in to yourself.",
      ],
      cta: { label: "Open my purchases", path: "/account/purchases" },
    },
    studio: {
      subject: `Shop sale: ${list} (${formatUsd(order.total)})`,
      lines: [`Order MJFS-${order.ref}`, `Buyer: ${order.contact_email || "unknown email"}`, `Items: ${list}`],
      cta: { label: "Open shop orders", path: "/admin/shop" },
    },
  };
}

/**
 * Emails buyer and studio once a shop order is paid. Service-role client: the
 * webhook has no session. Never throws, so an email problem never turns a
 * settled payment into an error.
 */
export async function notifyShopPurchase(admin: SupabaseClient, paypalOrderId: string) {
  try {
    const { data: checkout } = await admin.from("shop_paypal_checkouts").select("shop_order_id").eq("order_id", paypalOrderId).maybeSingle();
    if (!checkout?.shop_order_id) return;
    const [{ data: order }, { data: items }] = await Promise.all([
      admin.from("shop_orders").select("id, ref, total, contact_email, status").eq("id", checkout.shop_order_id).maybeSingle(),
      admin.from("shop_order_items").select("title").eq("order_id", checkout.shop_order_id),
    ]);
    if (!order || order.status !== "paid") return;
    const copy = shopPurchaseEmails(order, (items ?? []).map((i) => String(i.title)));
    await Promise.all([
      order.contact_email ? sendEmail({ to: order.contact_email, ...copy.client }) : Promise.resolve(),
      notifyStudio("payment", { to: COMMISSION_EMAIL, ...copy.studio, replyTo: order.contact_email || undefined }),
    ]);
  } catch (err) {
    console.error("[email] shop notification failed", err instanceof Error ? err.message : err);
  }
}
