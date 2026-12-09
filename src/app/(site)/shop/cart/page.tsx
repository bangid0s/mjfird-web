import type { Metadata } from "next";
import Link from "next/link";
import CartView from "@/components/shop/CartView";
import { getCatalog } from "@/lib/shop/data";

export const metadata: Metadata = {
  title: "Cart",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

export default async function CartPage() {
  const catalog = await getCatalog();
  return (
    <div className="container-page pb-[var(--space-section)] pt-10 sm:pt-14">
      <Link href="/shop" className="label mb-8 inline-flex text-ink-muted hover:text-ink">
        ← Shop
      </Link>
      <h1 className="display-md mb-10">Your cart</h1>
      <CartView catalog={catalog} />
    </div>
  );
}
