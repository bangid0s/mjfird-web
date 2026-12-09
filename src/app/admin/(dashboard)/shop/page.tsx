import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import PageHeader, { HeaderAction } from "@/components/admin/PageHeader";
import EmptyState from "@/components/admin/EmptyState";
import ConfirmButton from "@/components/admin/shop/ConfirmButton";
import { markShopOrderRefunded } from "@/lib/admin/shop-actions";
import { formatUsd } from "@/lib/shop/format";
import type { ShopOrderRow, ShopProductRow } from "@/lib/shop/types";

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

const STATUS_LABEL: Record<ShopOrderRow["status"], string> = {
  awaiting_payment: "Not paid",
  paid: "Paid",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

export default async function AdminShopPage() {
  const supabase = await createClient();
  const [{ data: productRows, error }, { data: orderRows }, { data: fileRows }, { data: downloadRows }] = await Promise.all([
    supabase.from("shop_products").select("*").order("sort_order").order("created_at", { ascending: false }),
    supabase.from("shop_orders").select("*, shop_order_items(title)").neq("status", "cancelled").order("created_at", { ascending: false }).limit(50),
    supabase.from("shop_product_files").select("product_id"),
    supabase.from("shop_downloads").select("client_id, file_id").limit(5000),
  ]);

  if (error) {
    return (
      <div>
        <PageHeader title="Shop" />
        <p className="border border-accent/40 bg-bg-raised px-4 py-3 text-body-sm text-ink">
          The shop tables aren&apos;t in the database yet. Apply <code>supabase/migrations/0058_shop_digital.sql</code> in the Supabase SQL editor, then reload.
        </p>
      </div>
    );
  }

  const products = (productRows as ShopProductRow[]) ?? [];
  const orders = (orderRows as (ShopOrderRow & { shop_order_items: { title: string }[] })[]) ?? [];
  const fileCount = new Map<string, number>();
  for (const row of fileRows ?? []) fileCount.set(String(row.product_id), (fileCount.get(String(row.product_id)) ?? 0) + 1);
  const downloadsByClient = new Map<string, number>();
  for (const row of downloadRows ?? []) downloadsByClient.set(String(row.client_id), (downloadsByClient.get(String(row.client_id)) ?? 0) + 1);

  const paid = orders.filter((o) => o.status === "paid");
  const revenue = paid.reduce((sum, o) => sum + Number(o.total), 0);

  return (
    <div className="flex flex-col gap-14">
      <div>
        <PageHeader
          title="Shop"
          description="Digital products sold at /shop. Buyers pay with PayPal and download from their account; the files are never public."
          action={<HeaderAction href="/admin/shop/new">New product</HeaderAction>}
        />

        {products.length === 0 ? (
          <EmptyState
            title="No products yet"
            description="Add a digital book, comic or art pack, upload its files, then publish it."
            ctaHref="/admin/shop/new"
            ctaLabel="Add a product"
          />
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {products.map((p) => {
              const files = fileCount.get(p.id) ?? 0;
              return (
                <li key={p.id}>
                  <Link href={`/admin/shop/${p.id}`} className="flex items-center gap-4 py-4 hover:bg-bg-raised">
                    <span className="block h-16 w-12 shrink-0 overflow-hidden bg-bg-raised-2">
                      {p.cover_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.cover_url} alt="" className="h-full w-full object-cover" />
                      ) : null}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-body font-medium text-ink">{p.title}</span>
                      <span className="text-[13px] text-ink-faint">
                        /shop/{p.slug} · {files} file{files === 1 ? "" : "s"}
                        {p.status === "published" && files === 0 ? " · add files before buyers download" : ""}
                      </span>
                    </span>
                    <span className="text-body-sm tabular-nums text-ink">{formatUsd(p.price)}</span>
                    <span className={p.status === "published" ? "text-body-sm text-success" : "text-body-sm text-ink-faint"}>
                      {p.status === "published" ? "On sale" : "Draft"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-body-lg font-semibold text-ink">Recent orders</h2>
          <p className="text-body-sm text-ink-muted">
            {paid.length} paid · {formatUsd(revenue.toFixed(2)) || "$0"} in the last {orders.length} orders
          </p>
        </div>
        {orders.length === 0 ? (
          <p className="text-body-sm text-ink-muted">No orders yet.</p>
        ) : (
          <div className="overflow-x-auto border border-line">
            <table className="w-full min-w-[40rem] text-left text-body-sm">
              <thead className="border-b border-line text-ink-faint">
                <tr>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Buyer</th>
                  <th className="px-4 py-3 font-medium">Items</th>
                  <th className="px-4 py-3 font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Downloads</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3 tabular-nums text-ink">
                      MJFS-{o.ref}
                      <span className="block text-[13px] text-ink-faint">{shortDate(o.paid_at ?? o.created_at)}</span>
                    </td>
                    <td className="px-4 py-3 text-ink">
                      <Link href={`/admin/clients/${o.client_id}`} className="hover:text-accent">
                        {o.contact_email || "Client"}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{o.shop_order_items.map((i) => i.title).join(", ")}</td>
                    <td className="px-4 py-3 tabular-nums text-ink">{formatUsd(o.total)}</td>
                    <td className="px-4 py-3 text-ink-muted">{STATUS_LABEL[o.status]}</td>
                    <td className="px-4 py-3 tabular-nums text-ink-muted" title="All downloads by this buyer">
                      {o.status === "paid" ? (downloadsByClient.get(o.client_id) ?? 0) : ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {o.status === "paid" ? (
                        <ConfirmButton
                          label="Mark refunded"
                          confirmLabel="Lock downloads"
                          pendingLabel="Saving…"
                          action={markShopOrderRefunded.bind(null, o.id)}
                        />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[13px] text-ink-faint">
          &ldquo;Mark refunded&rdquo; only locks the buyer&apos;s downloads. Send the money back in PayPal first. A high download count on one
          buyer can mean an account is being shared.
        </p>
      </section>
    </div>
  );
}
