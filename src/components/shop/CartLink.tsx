"use client";

import Link from "next/link";
import { useCart } from "@/lib/shop/cart";

/** "Cart (2)" link for the shop pages. */
export default function CartLink({ className }: { className?: string }) {
  const lines = useCart();
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <Link href="/shop/cart" className={className ?? "label inline-flex items-center gap-2 text-ink-muted hover:text-ink"}>
      Cart
      <span className="min-w-6 rounded-full bg-bg-raised-2 px-2 text-center text-[12px] tabular-nums text-ink">{count}</span>
    </Link>
  );
}
