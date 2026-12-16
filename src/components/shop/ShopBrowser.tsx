"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import FilterChips from "@/components/ui/FilterChips";
import ProductCard, { type ProductCardData } from "@/components/shop/ProductCard";
import { easeFreeze } from "@/lib/motion";

export type ShopBrowserProduct = ProductCardData & { created_at: string };

const KIND_LABEL = { digital: "Digital downloads", physical: "Prints & books" } as const;
type KindFilter = "All" | (typeof KIND_LABEL)[keyof typeof KIND_LABEL];

const SORTS = {
  featured: "Featured",
  newest: "Newest",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
} as const;
type Sort = keyof typeof SORTS;

const priceOf = (p: ShopBrowserProduct) => Number(p.price) || 0;
const isSoldOut = (p: ShopBrowserProduct) => p.kind === "physical" && p.stock !== null && p.stock <= 0;

/*
  Filter by what arrives (a download or a parcel), sort, and count. Products
  come in the admin's order, which is what "Featured" keeps. Sold-out items
  always drop to the end, so the first row is something you can buy.
*/
export default function ShopBrowser({ products }: { products: ShopBrowserProduct[] }) {
  const [kind, setKind] = useState<KindFilter>("All");
  const [sort, setSort] = useState<Sort>("featured");

  const kinds = useMemo(() => {
    const present = new Set(products.map((p) => p.kind ?? "digital"));
    return (Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).filter((k) => present.has(k)).map((k) => KIND_LABEL[k]);
  }, [products]);

  // Catalogue number: fixed by the admin's order, so it doesn't reshuffle on sort.
  const catalogueNo = useMemo(() => new Map(products.map((p, i) => [p.id, i])), [products]);

  const visible = useMemo(() => {
    const filtered = kind === "All" ? products : products.filter((p) => KIND_LABEL[p.kind ?? "digital"] === kind);
    const order = filtered.map((p, i) => ({ p, i }));
    order.sort((a, b) => {
      const sold = Number(isSoldOut(a.p)) - Number(isSoldOut(b.p));
      if (sold) return sold;
      if (sort === "price-asc") return priceOf(a.p) - priceOf(b.p) || a.i - b.i;
      if (sort === "price-desc") return priceOf(b.p) - priceOf(a.p) || a.i - b.i;
      if (sort === "newest") return b.p.created_at.localeCompare(a.p.created_at) || a.i - b.i;
      return a.i - b.i;
    });
    return order.map(({ p }) => p);
  }, [products, kind, sort]);

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
        {kinds.length > 1 ? (
          <FilterChips options={kinds} onChange={(v) => setKind(v as KindFilter)} label="Filter by type" />
        ) : (
          <span />
        )}
        <div className="flex items-center justify-between gap-5 sm:justify-end">
          <p className="mono-meta" aria-live="polite">
            {visible.length} {visible.length === 1 ? "item" : "items"}
          </p>
          <label className="flex items-center gap-2">
            <span className="spec text-ink-muted">Sort</span>
            <span className="relative">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                className="spec cursor-pointer appearance-none border border-line bg-transparent py-2.5 pl-3 pr-8 text-ink hover:border-ink focus-visible:border-ink"
              >
                {(Object.keys(SORTS) as Sort[]).map((key) => (
                  <option key={key} value={key}>
                    {SORTS[key]}
                  </option>
                ))}
              </select>
              <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-ink-muted">
                ▼
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 lg:gap-6">
        <AnimatePresence mode="popLayout" initial={false}>
          {visible.map((product, i) => (
            <motion.div
              key={product.id}
              layout
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.34, ease: easeFreeze }}
              className="h-full"
            >
              <ProductCard product={product} index={catalogueNo.get(product.id) ?? i} priority={i < 3} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {visible.length === 0 ? (
        <p className="border border-dashed border-line px-6 py-14 text-center text-body-sm text-ink-muted">Nothing here yet. Try another filter.</p>
      ) : null}
    </div>
  );
}
