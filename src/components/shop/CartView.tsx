"use client";

import Link from "next/link";
import { removeFromCart, setQuantity, useCart } from "@/lib/shop/cart";
import { formatUsd } from "@/lib/shop/format";
import type { CatalogItem } from "@/lib/shop/data";

export type { CatalogItem };

/** Joins the browser's cart with the server's catalog. Lines for products no longer on sale come back as missing. */
export function cartItems(lines: { productId: string; quantity: number }[], catalog: CatalogItem[]) {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const items = lines.flatMap((l) => {
    const product = byId.get(l.productId);
    return product ? [{ product, quantity: product.kind === "digital" ? 1 : l.quantity }] : [];
  });
  const missing = lines.filter((l) => !byId.has(l.productId)).map((l) => l.productId);
  const subtotal = items.reduce((sum, i) => sum + Math.round(Number(i.product.price) * 100) * i.quantity, 0) / 100;
  return { items, missing, subtotal, hasPhysical: items.some((i) => i.product.kind === "physical") };
}

export function LineThumb({ url }: { url: string | null }) {
  return (
    <span className="block h-20 w-16 shrink-0 overflow-hidden bg-bg-raised-2">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : null}
    </span>
  );
}

export default function CartView({ catalog }: { catalog: CatalogItem[] }) {
  const lines = useCart();
  const { items, missing, subtotal, hasPhysical } = cartItems(lines, catalog);

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-start gap-5 border-t border-line pt-10">
        <p className="text-body-lg text-ink-muted">Your cart is empty.</p>
        <Link href="/shop" className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
          Browse the shop
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-16">
      <div className="flex flex-col gap-4">
        {missing.length ? (
          <p role="status" className="flex flex-wrap items-center justify-between gap-3 border border-accent/40 px-4 py-3 text-body-sm text-ink">
            {missing.length === 1 ? "One item is" : `${missing.length} items are`} no longer for sale.
            <button type="button" onClick={() => missing.forEach(removeFromCart)} className="label text-ink underline underline-offset-4">
              Remove {missing.length === 1 ? "it" : "them"}
            </button>
          </p>
        ) : null}
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {items.map(({ product, quantity }) => {
            const soldOut = product.kind === "physical" && product.stock !== null && product.stock < quantity;
            return (
              <li key={product.id} className="flex gap-4 py-5">
                <LineThumb url={product.cover_url} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-start justify-between gap-4">
                    <Link href={`/shop/${product.slug}`} className="text-body font-medium text-ink hover:text-accent">
                      {product.title}
                    </Link>
                    <span className="shrink-0 tabular-nums text-ink">{formatUsd((Number(product.price) * quantity).toFixed(2))}</span>
                  </div>
                  <span className="meta">{product.kind === "digital" ? "Digital download" : "Shipped to you"}</span>
                  <div className="flex flex-wrap items-center gap-4">
                    {product.kind === "physical" ? (
                      <label className="flex items-center gap-2 text-body-sm text-ink-muted">
                        Qty
                        <select
                          value={quantity}
                          onChange={(e) => setQuantity(product.id, Number(e.target.value))}
                          className="border border-line bg-bg-raised px-2 py-1 text-ink"
                        >
                          {Array.from({ length: Math.max(quantity, Math.min(10, product.stock ?? 10), 1) }, (_, i) => i + 1)
                            .map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                        </select>
                      </label>
                    ) : null}
                    <button type="button" onClick={() => removeFromCart(product.id)} className="text-body-sm text-ink-faint hover:text-error">
                      Remove
                    </button>
                  </div>
                  {soldOut ? (
                    <p className="text-body-sm text-error">
                      {product.stock === 0 ? "Sold out. Remove it to check out." : `Only ${product.stock} left. Lower the quantity to check out.`}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <aside className="flex flex-col gap-4 self-start border border-line p-6">
        <div className="flex items-baseline justify-between">
          <span className="text-body text-ink-muted">Subtotal</span>
          <span className="display-sm tabular-nums">{formatUsd(subtotal.toFixed(2)) || "$0"}</span>
        </div>
        <p className="text-body-sm text-ink-muted">
          {hasPhysical ? "Shipping is worked out at checkout from your address and the parcel weight." : "Digital items: no shipping."}
        </p>
        <Link
          href="/shop/checkout"
          aria-disabled={items.length === 0}
          className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110"
        >
          Checkout
        </Link>
        <Link href="/shop" className="label text-center text-ink-muted hover:text-ink">
          Keep shopping
        </Link>
      </aside>
    </div>
  );
}
