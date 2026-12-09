import type { Metadata } from "next";
import Link from "next/link";
import SectionHeader from "@/components/ui/SectionHeader";
import ProductCard from "@/components/shop/ProductCard";
import { getPublishedProducts } from "@/lib/shop/data";

export const metadata: Metadata = {
  title: "Shop",
  description: "Digital books, comics and art by MJFIRD, including the Friedenia Saga. Instant download after purchase.",
  alternates: { canonical: "/shop" },
};

export const revalidate = 300;

export default async function ShopPage() {
  const products = await getPublishedProducts();

  return (
    <div className="container-page pb-[var(--space-section)] pt-14 sm:pt-20">
      <SectionHeader
        index={1}
        as="h1"
        eyebrow="Shop"
        title="Books, comics and digital art"
        description="Instant downloads, kept safe in your account so you can grab them again any time."
      />

      {products.length > 0 ? (
        <div className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-5 border-t border-line pt-10">
          <p className="max-w-lg text-body-lg text-pretty text-ink-muted">The shop is being stocked. In the meantime, commissions are open.</p>
          <Link href="/services" className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
            See commissions
          </Link>
        </div>
      )}
    </div>
  );
}
