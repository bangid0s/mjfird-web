"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { addToCart, useCart } from "@/lib/shop/cart";
import { formatUsd } from "@/lib/shop/format";
import type { ShopProductRow } from "@/lib/shop/types";
import { trackEvent } from "@/lib/track";

export type ProductCardData = Pick<ShopProductRow, "id" | "slug" | "title" | "summary" | "cover_url" | "price" | "format_note" | "kind" | "stock">;

/** Stock at or under this reads as "Only N left" on the card and the product page. */
export const LOW_STOCK = 5;

/*
  The whole card is one link (a stretched ::after on the title), with the
  quick-add button lifted above it. A <button> can't live inside an <a>, so
  the card is an <article> and the link covers it instead of wrapping it.
*/
export default function ProductCard({ product, priority = false }: { product: ProductCardData; priority?: boolean }) {
  const physical = product.kind === "physical";
  const soldOut = physical && product.stock !== null && product.stock <= 0;
  const lowStock = physical && !soldOut && product.stock !== null && product.stock <= LOW_STOCK;
  const href = `/shop/${product.slug}`;

  return (
    <article className="group relative flex flex-col gap-4">
      <div className="relative aspect-[3/4] overflow-hidden border border-line bg-bg-raised-2">
        {product.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.cover_url}
            alt=""
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            className={cn(
              "h-full w-full object-cover transition-[transform,filter] duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] group-hover:scale-[1.03]",
              soldOut && "grayscale opacity-70",
            )}
          />
        ) : (
          <span aria-hidden="true" className="absolute inset-0 grid place-items-center font-display text-5xl font-semibold text-ink-faint">
            {product.title.trim().charAt(0).toUpperCase()}
          </span>
        )}

        <span className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <span className="spec whitespace-nowrap bg-bg/90 px-2 py-1 text-ink backdrop-blur-sm">{physical ? (<>Print<span className="hidden sm:inline"> · Ships</span></>) : "Digital"}</span>
          {soldOut ? (
            <span className="spec whitespace-nowrap bg-ink px-2 py-1 text-bg">Sold out</span>
          ) : lowStock ? (
            <span className="spec whitespace-nowrap bg-accent px-2 py-1 text-accent-ink"><span className="hidden sm:inline">Only </span>{product.stock} left</span>
          ) : null}
        </span>

        {/*
          Quick add slides up on hover. Touch screens skip it: a permanent bar
          would cover the artwork, and a tap opens the product page anyway.
          Keyboard users still reach it (focus-within shows it).
        */}
        {!soldOut ? (
          <div className="absolute inset-x-3 bottom-3 z-10 hidden translate-y-2 opacity-0 transition-[opacity,transform] duration-[var(--duration-base)] ease-[var(--ease-freeze)] group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:translate-y-0 group-hover:opacity-100 [@media(hover:hover)]:block">
            <QuickAdd productId={product.id} title={product.title} kind={physical ? "physical" : "digital"} />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-body-lg font-medium text-balance text-ink transition-colors duration-[var(--duration-fast)] group-hover:text-accent">
            <Link href={href} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none [&:focus-visible]:after:outline [&:focus-visible]:after:outline-2 [&:focus-visible]:after:outline-offset-4 [&:focus-visible]:after:outline-accent">
              {product.title}
            </Link>
          </h3>
          {product.summary ? <p className="line-clamp-2 text-body-sm text-pretty text-ink-muted">{product.summary}</p> : null}
          {product.format_note ? <p className="meta hidden sm:block">{product.format_note}</p> : null}
        </div>
        <p className={cn("shrink-0 text-body tabular-nums sm:text-body-lg", soldOut ? "text-ink-faint line-through" : "text-ink")}>
          <span className="sr-only">Price </span>
          {formatUsd(product.price)}
        </p>
      </div>
    </article>
  );
}

function QuickAdd({ productId, title, kind }: { productId: string; title: string; kind: "digital" | "physical" }) {
  const lines = useCart();
  const [added, setAdded] = useState(false);
  const inCart = lines.find((l) => l.productId === productId);
  const base = "spec relative flex w-full items-center justify-center gap-2 px-4 py-3 backdrop-blur-sm";

  // A digital item is one licence: once it's in the cart, the button becomes a way to it.
  if (kind === "digital" && inCart) {
    return (
      <Link href="/shop/cart" className={cn(base, "border border-line bg-bg/90 text-ink hover:border-ink")}>
        <span aria-hidden="true">✓</span> In cart · View
      </Link>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          addToCart(productId, 1, kind === "digital");
          trackEvent("add_to_cart", { item_id: productId, source: "shop_grid" });
          setAdded(true);
          window.setTimeout(() => setAdded(false), 1600);
        }}
        className={cn(base, added ? "bg-ink text-bg" : "bg-accent text-accent-ink hover:brightness-110")}
      >
        {added ? (
          <>
            <span aria-hidden="true">✓</span> Added{kind === "physical" && inCart ? ` · ${inCart.quantity} in cart` : ""}
          </>
        ) : (
          <>
            Add to cart<span className="sr-only">: {title}</span>
          </>
        )}
      </button>
      <span role="status" className="sr-only">
        {added ? `${title} added to your cart.` : ""}
      </span>
    </>
  );
}
