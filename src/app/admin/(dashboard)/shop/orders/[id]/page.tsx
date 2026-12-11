import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/admin/PageHeader";
import { Field, FieldSection, fieldInputClasses } from "@/components/admin/Field";
import CopyTextButton from "@/components/admin/CopyTextButton";
import ActionForm from "@/components/admin/shop/ActionForm";
import ConfirmButton from "@/components/admin/shop/ConfirmButton";
import { markShopOrderDelivered, markShopOrderRefunded, markShopOrderShipped } from "@/lib/admin/shop-actions";
import QuickReplies from "@/components/admin/QuickReplies";
import { shopReplyGroups } from "@/lib/admin/reply-templates";
import { SITE_URL } from "@/lib/site-url";
import { countryName } from "@/lib/shop/countries";
import { formatUsd } from "@/lib/shop/format";
import { addressLines } from "@/lib/shop/notify";
import { CARRIER_LABEL, type ShippingCarrier, type ShopOrderItemRow, type ShopOrderRow } from "@/lib/shop/types";

const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

const STATUS: Record<ShopOrderRow["status"], string> = {
  awaiting_payment: "Not paid",
  paid: "Paid",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

const FULFILLMENT: Record<string, string> = { unfulfilled: "To ship", shipped: "Shipped", delivered: "Delivered" };

export default async function ShopOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: orderRow }, { data: itemRows }, { data: me }] = await Promise.all([
    supabase.from("shop_orders").select("*").eq("id", id).maybeSingle(),
    supabase.from("shop_order_items").select("*").eq("order_id", id),
    supabase.from("profile").select("name").limit(1).maybeSingle(),
  ]);
  if (!orderRow) notFound();
  const order = orderRow as ShopOrderRow;
  const items = ((itemRows as ShopOrderItemRow[] | null) ?? []).map((i) => ({ ...i, quantity: i.quantity ?? 1, kind: i.kind ?? "digital" }));

  let carrierGuess = "";
  if (order.shipping_method_id) {
    const { data: method } = await supabase.from("shop_shipping_methods").select("carrier").eq("id", order.shipping_method_id).maybeSingle();
    const carrier = method?.carrier as ShippingCarrier | undefined;
    if (carrier && carrier !== "other") carrierGuess = CARRIER_LABEL[carrier];
  }

  const address = order.shipping_address;
  const addressText = address ? addressLines(address).join("\n") : "";

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        title={`Order MJFS-${order.ref}`}
        eyebrow={[STATUS[order.status], order.fulfillment_status ? FULFILLMENT[order.fulfillment_status] : null].filter(Boolean).join(" · ")}
        backHref="/admin/shop"
        backLabel="Shop"
      />

      <div className="grid gap-10 lg:grid-cols-2">
        <FieldSection title="Buyer">
          <p className="text-body text-ink">
            <Link href={`/admin/clients/${order.client_id}`} className="hover:text-accent">
              {order.contact_email || "Client"}
            </Link>
          </p>
          <p className="text-body-sm text-ink-muted">
            Ordered {dateTime(order.created_at)}
            {order.paid_at ? ` · paid ${dateTime(order.paid_at)}` : ""}
          </p>
          {order.contact_email && (
            <QuickReplies
              groups={shopReplyGroups(order, ((me?.name as string | undefined) ?? "").trim() || "MJFIRD", SITE_URL)}
              mailto={`mailto:${order.contact_email}?subject=${encodeURIComponent(`Your order MJFS-${order.ref}`)}`}
            />
          )}
        </FieldSection>

        <FieldSection title="Items">
          <ul className="flex flex-col divide-y divide-line border-y border-line text-body-sm">
            {items.map((i) => (
              <li key={i.id} className="flex justify-between gap-4 py-2.5">
                <span className="text-ink">
                  {i.title}
                  {i.quantity > 1 ? ` × ${i.quantity}` : ""}
                  <span className="ml-2 text-ink-faint">{i.kind === "physical" ? "ship" : "download"}</span>
                </span>
                <span className="tabular-nums text-ink">{formatUsd((Number(i.unit_price) * i.quantity).toFixed(2))}</span>
              </li>
            ))}
            {order.fulfillment_status ? (
              <li className="flex justify-between gap-4 py-2.5">
                <span className="text-ink-muted">Shipping · {order.shipping_label || "—"}</span>
                <span className="tabular-nums text-ink">{formatUsd(order.shipping_amount) || "$0"}</span>
              </li>
            ) : null}
            <li className="flex justify-between gap-4 py-2.5 font-medium">
              <span className="text-ink">Total</span>
              <span className="tabular-nums text-ink">{formatUsd(order.total)}</span>
            </li>
          </ul>
        </FieldSection>
      </div>

      {order.fulfillment_status ? (
        <div className="grid gap-10 lg:grid-cols-2">
          <FieldSection title="Ship to" description="Copy this onto the courier's form or label.">
            {address ? (
              <pre className="whitespace-pre-wrap border border-line bg-bg-raised px-4 py-3 font-body text-body-sm text-ink select-all">{addressText}</pre>
            ) : (
              <p className="text-body-sm text-ink-muted">No address on this order.</p>
            )}
            {address ? <CopyTextButton text={addressText} label="Copy address" /> : null}
            {order.shipping_country && order.shipping_country !== "ID" ? (
              <p className="text-[13px] text-ink-faint">
                Overseas to {countryName(order.shipping_country)}. Fill the customs form (CN22/CN23) with each item&apos;s customs description and
                its price.
              </p>
            ) : null}
          </FieldSection>

          <FieldSection
            title={order.tracking_number ? "Tracking" : "Mark as shipped"}
            description={
              order.status === "paid"
                ? "Saving emails the buyer the tracking number. Save again to correct it."
                : "Only paid orders can be shipped."
            }
          >
            {order.status === "paid" ? (
              <ActionForm
                action={markShopOrderShipped.bind(null, order.id)}
                submitLabel={order.tracking_number ? "Update tracking" : "Mark shipped and email buyer"}
                savedLabel="Saved."
              >
                <Field label="Courier">
                  <input name="tracking_carrier" defaultValue={order.tracking_carrier || carrierGuess} className={fieldInputClasses} placeholder="J&T Express" />
                </Field>
                <Field label="Tracking number (resi)">
                  <input name="tracking_number" required defaultValue={order.tracking_number} className={`${fieldInputClasses} font-mono`} />
                </Field>
                <Field label="Tracking link — optional, the courier's tracking page for this parcel">
                  <input name="tracking_url" type="url" defaultValue={order.tracking_url} className={fieldInputClasses} placeholder="https://" />
                </Field>
                <label className="flex items-center gap-2 text-body-sm text-ink-muted">
                  <input type="checkbox" name="notify" value="off" className="accent-[var(--color-accent)]" />
                  Don&apos;t email the buyer this time
                </label>
              </ActionForm>
            ) : null}
            {order.shipped_at ? <p className="text-[13px] text-ink-faint">Shipped {dateTime(order.shipped_at)}</p> : null}
            {order.status === "paid" && order.fulfillment_status === "shipped" ? (
              <ConfirmButton label="Mark delivered" confirmLabel="Yes, it arrived" tone="neutral" action={markShopOrderDelivered.bind(null, order.id)} />
            ) : null}
          </FieldSection>
        </div>
      ) : null}

      {order.status === "paid" ? (
        <section className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-8">
          <p className="max-w-xl text-body-sm text-ink-muted">
            Refund in PayPal first, then mark it here. That locks any downloads on this order. It doesn&apos;t put stock back: edit the product if
            the item returned.
          </p>
          <ConfirmButton label="Mark refunded" confirmLabel="Mark refunded" pendingLabel="Saving…" action={markShopOrderRefunded.bind(null, order.id)} />
        </section>
      ) : null}
    </div>
  );
}
