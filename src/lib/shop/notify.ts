import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMISSION_EMAIL, sendEmail } from "@/lib/email";
import { notifyStudio } from "@/lib/notifications/studio";
import { countryName } from "@/lib/shop/countries";
import { formatUsd } from "@/lib/shop/format";
import type { ShippingAddress, ShopProductKind } from "@/lib/shop/types";

type EmailItem = { title: string; quantity?: number; kind?: ShopProductKind };

type EmailOrder = {
  id: string;
  ref: number;
  total: unknown;
  contact_email: string;
  shipping_amount?: unknown;
  shipping_label?: string | null;
  shipping_address?: ShippingAddress | null;
};

const itemText = (i: EmailItem) => (i.quantity && i.quantity > 1 ? `${i.title} × ${i.quantity}` : i.title);

export function addressLines(a: ShippingAddress): string[] {
  return [
    a.name,
    a.phone,
    a.line1,
    a.line2,
    [a.city, a.region, a.postal_code].filter(Boolean).join(", "),
    countryName(a.country),
  ].filter((l) => l && l.trim());
}

/**
 * Copy for a settled shop order. Pure, so it can be tested without email.
 * Accepts plain titles (digital-only orders) or items with kind and quantity.
 */
export function shopPurchaseEmails(order: EmailOrder, entries: (string | EmailItem)[]) {
  const items: EmailItem[] = entries.map((e) => (typeof e === "string" ? { title: e } : e));
  const digital = items.filter((i) => i.kind !== "physical");
  const physical = items.filter((i) => i.kind === "physical");
  const list = items.length ? items.map(itemText).join(", ") : "your purchase";
  const digitalList = digital.map(itemText).join(", ");
  const physicalList = physical.map(itemText).join(", ");

  const clientLines = [`Thanks for your order (MJFS-${order.ref}, ${formatUsd(order.total)}).`];
  if (digital.length) {
    clientLines.push(`${digitalList} ${digital.length > 1 ? "are" : "is"} now in your account. Sign in and open Purchases to download.`);
    clientLines.push("Downloads only work from your own account, so keep your sign-in to yourself.");
  }
  if (physical.length) {
    clientLines.push(
      `${physicalList} will be packed and sent${order.shipping_label ? ` by ${order.shipping_label}` : ""}. You'll get another email with the tracking number once it ships.`,
    );
    if (order.shipping_address) clientLines.push(`Shipping to: ${addressLines(order.shipping_address).join(", ")}`);
  }

  const studioLines = [`Order MJFS-${order.ref}`, `Buyer: ${order.contact_email || "unknown email"}`, `Items: ${list}`];
  if (physical.length) {
    studioLines.push(`To ship: ${physicalList}`);
    studioLines.push(`Shipping: ${order.shipping_label || "?"} (${formatUsd(order.shipping_amount ?? 0) || "$0"} paid)`);
    if (order.shipping_address) studioLines.push(...addressLines(order.shipping_address));
  }

  return {
    client: {
      subject: physical.length ? `Order confirmed: MJFS-${order.ref}` : `Your download is ready: ${list}`,
      lines: clientLines,
      cta: { label: "Open my purchases", path: "/account/purchases" },
    },
    studio: {
      subject: `${physical.length ? "Shop order to ship" : "Shop sale"}: ${list} (${formatUsd(order.total)})`,
      lines: studioLines,
      cta: physical.length ? { label: "Open the order", path: `/admin/shop/orders/${order.id}` } : { label: "Open shop orders", path: "/admin/shop" },
    },
  };
}

/** Copy for the buyer once the parcel is handed to the courier. */
export function shopShippedEmail(
  order: { ref: number; shipping_label?: string | null },
  tracking: { carrier: string; number: string; url: string },
  items: EmailItem[],
) {
  const list = items.map(itemText).join(", ") || "Your order";
  return {
    subject: `Shipped: order MJFS-${order.ref}`,
    lines: [
      `${list} ${items.length > 1 ? "are" : "is"} on the way.`,
      `Courier: ${tracking.carrier || order.shipping_label || "see your account"}`,
      `Tracking number: ${tracking.number}`,
      ...(tracking.url ? [`Track it here: ${tracking.url}`] : []),
      "Shipping abroad? Your country may ask for import duty or tax on arrival. That's paid to the courier or customs.",
    ],
    cta: { label: "See my order", path: "/account/purchases" },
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
      admin
        .from("shop_orders")
        .select("id, ref, total, contact_email, status, shipping_amount, shipping_label, shipping_address")
        .eq("id", checkout.shop_order_id)
        .maybeSingle(),
      admin.from("shop_order_items").select("title, quantity, kind").eq("order_id", checkout.shop_order_id),
    ]);
    if (!order || order.status !== "paid") return;
    const copy = shopPurchaseEmails(
      order as EmailOrder,
      ((items ?? []) as { title: string; quantity: number | null; kind: ShopProductKind | null }[]).map((i) => ({
        title: String(i.title),
        quantity: i.quantity ?? 1,
        kind: i.kind ?? "digital",
      })),
    );
    await Promise.all([
      order.contact_email ? sendEmail({ to: order.contact_email, ...copy.client }) : Promise.resolve(),
      notifyStudio("payment", { to: COMMISSION_EMAIL, ...copy.studio, replyTo: order.contact_email || undefined }),
    ]);
  } catch (err) {
    console.error("[email] shop notification failed", err instanceof Error ? err.message : err);
  }
}
