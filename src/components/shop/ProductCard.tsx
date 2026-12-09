import Link from "next/link";
import { formatUsd } from "@/lib/shop/format";
import type { ShopProductRow } from "@/lib/shop/types";

export default function ProductCard({ product }: { product: Pick<ShopProductRow, "slug" | "title" | "summary" | "cover_url" | "price" | "format_note" | "kind" | "stock"> }) {
  return (
    <Link href={`/shop/${product.slug}`} className="group flex flex-col gap-4">
      <span className="relative block aspect-[3/4] overflow-hidden bg-bg-raised-2">
        {product.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.cover_url}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-[var(--duration-expressive)] group-hover:scale-[1.03]"
          />
        ) : (
          <span aria-hidden="true" className="absolute inset-0 grid place-items-center font-display text-3xl font-semibold text-ink-faint">
            {product.title.trim().charAt(0).toUpperCase()}
          </span>
        )}
        <span className="spec absolute left-3 top-3 bg-bg/90 px-2 py-1 text-ink">{product.kind === "physical" ? "Physical" : "Digital"}</span>
        {product.kind === "physical" && product.stock !== null && product.stock <= 0 ? (
          <span className="spec absolute right-3 top-3 bg-ink px-2 py-1 text-bg">Sold out</span>
        ) : null}
      </span>
      <span className="flex items-start justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-body-lg font-medium text-ink group-hover:text-accent">{product.title}</span>
          {product.summary ? <span className="text-body-sm text-pretty text-ink-muted">{product.summary}</span> : null}
          {product.format_note ? <span className="meta">{product.format_note}</span> : null}
        </span>
        <span className="shrink-0 text-body-lg tabular-nums text-ink">{formatUsd(product.price)}</span>
      </span>
    </Link>
  );
}
