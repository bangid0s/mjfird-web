import type { Metadata } from "next";
import Link from "next/link";
import AccountShell from "@/components/account/AccountShell";
import { requireUser } from "@/lib/auth/session";
import { accountShellData } from "@/lib/account/shell";
import { countryName } from "@/lib/shop/countries";
import { getLibrary, getShippedOrders, type BuyerOrder } from "@/lib/shop/data";
import { formatBytes, formatUsd } from "@/lib/shop/format";

export const metadata: Metadata = { title: "My purchases", robots: { index: false } };

const ERRORS: Record<string, string> = {
  missing: "That file isn't in your purchases. If you bought it, refresh and try again.",
  unavailable: "That file couldn't be fetched right now. Try again in a minute.",
};

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { supabase, user } = await requireUser("/account/purchases");
  const { error } = await searchParams;
  const [shell, library, orders] = await Promise.all([accountShellData(supabase, user), getLibrary(supabase, user.id), getShippedOrders(supabase, user.id)]);

  return (
    <AccountShell active="purchases" {...shell}>
      {error && ERRORS[error] ? (
        <p role="alert" className="mb-8 border border-error/50 px-4 py-3 text-body-sm text-ink">
          {ERRORS[error]}
        </p>
      ) : null}

      {orders.length ? <ShippedOrders orders={orders} /> : null}

      {library.length === 0 && orders.length > 0 ? null : library.length === 0 ? (
        <div className="flex flex-col items-start gap-5">
          <p className="max-w-lg text-body-lg text-pretty text-ink-muted">
            Nothing here yet. Digital books, comics and other downloads you buy in the shop show up here, ready to download.
          </p>
          <Link href="/shop" className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
            Browse the shop
          </Link>
        </div>
      ) : (
        <>
          {orders.length ? <h2 className="label mb-4 text-ink">Downloads</h2> : null}
          <p className="mb-8 max-w-2xl text-body-sm text-ink-muted">
            Your downloads live here and only work while you&apos;re signed in to this account. Each button makes a fresh link that
            expires after a minute, so download from here whenever you need a copy.
          </p>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {library.map((entry) => (
              <li key={entry.product.id} className="flex flex-col gap-5 py-6 sm:flex-row sm:items-start">
                <span className="relative block aspect-[3/4] w-24 shrink-0 overflow-hidden bg-bg-raised-2">
                  {entry.product.cover_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={entry.product.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : null}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    {entry.product.status === "published" ? (
                      <Link href={`/shop/${entry.product.slug}`} className="text-body-lg font-medium text-ink hover:text-accent">
                        {entry.product.title}
                      </Link>
                    ) : (
                      <span className="text-body-lg font-medium text-ink">{entry.product.title}</span>
                    )}
                    <span className="meta">
                      Order MJFS-{entry.orderRef}
                      {entry.paidAt ? ` · ${shortDate(entry.paidAt)}` : ""}
                      {entry.product.format_note ? ` · ${entry.product.format_note}` : ""}
                    </span>
                  </div>
                  {entry.files.length === 0 ? (
                    <p className="text-body-sm text-ink-muted">Files are being prepared. You&apos;ll get an email when they&apos;re ready.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {entry.files.map((file) => (
                        <li key={file.id} className="flex flex-wrap items-center justify-between gap-3 border border-line px-4 py-3">
                          <span className="min-w-0 truncate text-body-sm text-ink">
                            {file.file_name}
                            {file.size_bytes ? <span className="ml-2 text-ink-faint">{formatBytes(file.size_bytes)}</span> : null}
                          </span>
                          <a
                            href={`/account/purchases/download/${file.id}`}
                            rel="nofollow"
                            className="label shrink-0 bg-accent px-4 py-2 text-accent-ink hover:brightness-110"
                          >
                            Download
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </AccountShell>
  );
}

const FULFILLMENT: Record<string, string> = {
  unfulfilled: "Being packed",
  shipped: "Shipped",
  delivered: "Delivered",
};

function ShippedOrders({ orders }: { orders: BuyerOrder[] }) {
  return (
    <section className="mb-14 flex flex-col gap-4">
      <h2 className="label text-ink">Orders on the way</h2>
      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {orders.map((order) => {
          const status = order.status === "refunded" ? "Refunded" : (FULFILLMENT[order.fulfillment_status ?? ""] ?? "Being packed");
          const physical = order.items.filter((i) => i.kind === "physical");
          return (
            <li key={order.id} className="flex flex-col gap-3 py-5">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <span className="text-body font-medium text-ink">Order MJFS-{order.ref}</span>
                <span className="spec bg-bg-raised-2 px-2 py-1 text-ink">{status}</span>
              </div>
              <p className="text-body-sm text-ink-muted">
                {physical.map((i) => `${i.title}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`).join(", ")}
              </p>
              <p className="meta">
                {[
                  shortDate(order.paid_at ?? order.created_at),
                  order.shipping_label,
                  order.shipping_country ? countryName(order.shipping_country) : "",
                  `Total ${formatUsd(order.total)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {order.tracking_number ? (
                <p className="text-body-sm text-ink">
                  Tracking{order.tracking_carrier ? ` (${order.tracking_carrier})` : ""}:{" "}
                  {order.tracking_url ? (
                    <a href={order.tracking_url} target="_blank" rel="noopener noreferrer" className="font-mono underline underline-offset-4 hover:text-accent">
                      {order.tracking_number}
                    </a>
                  ) : (
                    <span className="font-mono">{order.tracking_number}</span>
                  )}
                  {order.shipped_at ? <span className="text-ink-faint"> · sent {shortDate(order.shipped_at)}</span> : null}
                </p>
              ) : order.status === "paid" ? (
                <p className="text-body-sm text-ink-muted">Paid. You&apos;ll get an email with the tracking number once it ships.</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
