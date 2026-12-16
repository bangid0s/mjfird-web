"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { addToCart, useCart } from "@/lib/shop/cart";
import { formatUsd } from "@/lib/shop/format";
import type { ShopProductRow } from "@/lib/shop/types";
import { trackEvent } from "@/lib/track";

export type ProductCardData = Pick<ShopProductRow, "id" | "slug" | "title" | "summary" | "cover_url" | "price" | "format_note" | "kind" | "stock">;

/** Stock at or under this shows the stock meter on the card. */
export const LOW_STOCK = 5;

/*
  Product card — "spec tag".

  Anatomy, top to bottom, all inside one hairline frame:
    rail    Nº index · kind (or Sold out)          mono, hairline under
    plate   the cover, matted like a framed print;  the mat closes and
            accent crop marks land on hover
    title   display-sm, summary clamped to 2 lines, stock meter when low
    strip   format | price | cart                   a datasheet row

  The whole card is one link (a stretched ::after on the title); the cart
  button sits above it. The cart lives in the strip, not over the art, so it
  is there on touch screens too and never covers the work.

  Tokens only: line / line-strong / ink / accent, the motion durations and
  ease-freeze, no radius, no shadow. The accent is used as marks and fills,
  never small text, as the system asks: the cart cell stays neutral at rest
  and takes the accent only with its card's hover, so a grid isn't a wall of
  orange buttons.
*/
export default function ProductCard({ product, index, priority = false }: { product: ProductCardData; index: number; priority?: boolean }) {
  const physical = product.kind === "physical";
  const soldOut = physical && product.stock !== null && product.stock <= 0;
  const lowStock = physical && !soldOut && product.stock !== null && product.stock <= LOW_STOCK;
  const href = `/shop/${product.slug}`;

  return (
    <article
      className={cn(
        "group relative flex h-full flex-col border border-line bg-bg-raised transition-colors duration-[var(--duration-base)] ease-[var(--ease-swing)]",
        soldOut ? "hover:border-line-strong" : "hover:border-ink",
      )}
    >
      {/* Rail */}
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2 sm:px-4">
        <span className="mono-meta text-ink">
          <span className="hidden sm:inline">Nº </span>
          {String(index + 1).padStart(2, "0")}
        </span>
        {soldOut ? (
          <span className="spec bg-ink px-1.5 text-bg">Sold out</span>
        ) : (
          <span className="spec flex items-center gap-1.5 text-ink-muted">
            <span aria-hidden="true" className={cn("h-1.5 w-1.5", physical ? "bg-ink" : "border border-ink")} />
            {physical ? "Print" : "Digital"}
          </span>
        )}
      </div>

      {/* Plate: matted cover */}
      <div className="relative p-2.5 transition-[padding] duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] sm:p-4 sm:group-hover:p-2.5">
        <div className="relative aspect-square overflow-hidden bg-bg-raised-2">
          {product.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.cover_url}
              alt=""
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : undefined}
              className={cn(
                "h-full w-full object-cover transition-[transform,filter] duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] group-hover:scale-[1.04]",
                soldOut && "grayscale opacity-60",
              )}
            />
          ) : (
            <span aria-hidden="true" className="absolute inset-0 grid place-items-center font-display text-6xl font-semibold tracking-[-0.04em] text-ink-faint">
              {product.title.trim().charAt(0).toUpperCase()}
            </span>
          )}
        </div>
        {soldOut ? null : <CropMarks />}
      </div>

      {/* Title */}
      <div className="flex flex-1 flex-col gap-1.5 px-3 pb-4 pt-1 sm:px-4 sm:pb-5">
        <h3 className="display-sm text-[1.0625rem] leading-tight sm:text-[length:var(--text-display-sm)]">
          <Link
            href={href}
            data-cursor="view"
            className="transition-colors duration-[var(--duration-fast)] group-hover:text-accent-strong after:absolute after:inset-0 after:z-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
          >
            {product.title}
          </Link>
        </h3>
        {product.summary ? <p className="line-clamp-2 hidden text-body-sm text-pretty text-ink-muted sm:block">{product.summary}</p> : null}
        {lowStock ? <StockMeter left={product.stock ?? 0} /> : null}
      </div>

      {/* Strip */}
      <div className="flex items-stretch border-t border-line">
        {product.format_note ? (
          <span className="spec hidden min-w-0 flex-1 items-center truncate border-r border-line px-4 text-ink-muted sm:flex">{product.format_note}</span>
        ) : (
          <span className="hidden flex-1 sm:block" />
        )}
        <p className={cn("flex flex-1 items-center px-3 py-3 font-display text-body-lg font-semibold tabular-nums sm:flex-none sm:px-4", soldOut ? "text-ink-faint line-through" : "text-ink")}>
          <span className="sr-only">Price </span>
          {formatUsd(product.price)}
        </p>
        {soldOut ? null : <CartButton productId={product.id} title={product.title} kind={physical ? "physical" : "digital"} />}
      </div>
    </article>
  );
}

/* Registration marks at the plate's corners: the print-shop tell. */
function CropMarks() {
  const corner =
    "absolute h-3 w-3 border-accent opacity-0 transition-[opacity,transform] duration-[var(--duration-base)] ease-[var(--ease-freeze)] group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-100";
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-1 hidden sm:block">
      <span className={cn(corner, "left-0 top-0 -translate-x-1 -translate-y-1 border-l-2 border-t-2")} />
      <span className={cn(corner, "right-0 top-0 translate-x-1 -translate-y-1 border-r-2 border-t-2")} />
      <span className={cn(corner, "bottom-0 left-0 -translate-x-1 translate-y-1 border-b-2 border-l-2")} />
      <span className={cn(corner, "bottom-0 right-0 translate-x-1 translate-y-1 border-b-2 border-r-2")} />
    </span>
  );
}

/* Low stock as a meter of LOW_STOCK ticks rather than a shouty badge. */
function StockMeter({ left }: { left: number }) {
  return (
    <p className="mt-1 flex items-center gap-2">
      <span aria-hidden="true" className="flex gap-0.5">
        {Array.from({ length: LOW_STOCK }, (_, i) => (
          <span key={i} className={cn("h-2.5 w-1.5", i < left ? "bg-accent" : "bg-line-strong")} />
        ))}
      </span>
      <span className="spec text-ink">Only {left} left</span>
    </p>
  );
}

function CartButton({ productId, title, kind }: { productId: string; title: string; kind: "digital" | "physical" }) {
  const lines = useCart();
  const [added, setAdded] = useState(false);
  const inCart = lines.find((l) => l.productId === productId);
  const cell =
    "spec relative z-10 flex shrink-0 items-center justify-center gap-2 border-l border-line px-3.5 transition-colors duration-[var(--duration-fast)] sm:px-4";

  // A digital item is one licence: once it's in the cart, the cell becomes a way to it.
  if (kind === "digital" && inCart && !added) {
    return (
      <Link href="/shop/cart" className={cn(cell, "text-ink hover:bg-ink hover:text-bg")} aria-label={`${title} is in your cart. View cart`}>
        <span aria-hidden="true">✓</span>
        <span className="hidden lg:inline">In cart</span>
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
        className={cn(
          cell,
          added ? "bg-ink text-bg" : "text-ink group-hover:bg-accent group-hover:text-accent-ink focus-visible:bg-accent focus-visible:text-accent-ink hover:brightness-110",
        )}
      >
        <span aria-hidden="true" className="text-[15px] leading-none">
          {added ? "✓" : "+"}
        </span>
        <span aria-hidden="true" className="hidden lg:inline">
          {added ? "Added" : "Cart"}
        </span>
        <span className="sr-only">{`Add ${title} to cart`}</span>
      </button>
      <span role="status" className="sr-only">
        {added ? `${title} added to your cart${kind === "physical" && inCart ? `, ${inCart.quantity} in cart` : ""}.` : ""}
      </span>
    </>
  );
}
