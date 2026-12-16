import type { Metadata } from "next";
import Link from "next/link";
import SectionHeader from "@/components/ui/SectionHeader";
import JsonLd from "@/components/seo/JsonLd";
import CartLink from "@/components/shop/CartLink";
import ShopBrowser from "@/components/shop/ShopBrowser";
import { getPublishedProducts } from "@/lib/shop/data";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "Shop",
  description: "Books, comics, art prints and digital downloads by MJFIRD, including the Friedenia Saga. Shipped worldwide from Indonesia.",
  alternates: { canonical: "/shop" },
};

export const revalidate = 300;

/* What a buyer wants to know before the first click, said once for the whole shop. */
const ASSURANCES = [
  { title: "Instant downloads", body: "Digital files land in your account the moment payment clears." },
  { title: "Ships worldwide", body: "Prints and books ship from Indonesia, with a tracking number by email." },
  { title: "Secure checkout", body: "Pay in USD with PayPal or card. No card details touch this site." },
] as const;

export default async function ShopPage() {
  const products = await getPublishedProducts();

  return (
    <div className="container-page pb-[var(--space-section)] pt-14 sm:pt-20">
      <SectionHeader
        index={1}
        as="h1"
        eyebrow="Shop"
        title="Books, comics and art"
        description="Digital downloads kept safe in your account, and prints and books shipped from Indonesia to anywhere."
        action={<CartLink className="spec inline-flex items-center gap-3 border border-line px-4 py-3 text-ink hover:border-ink" />}
        className="mb-10 sm:mb-12"
      />

      {products.length > 0 ? (
      <ul className="mb-14 grid border-y border-line sm:grid-cols-3 sm:mb-16">
        {ASSURANCES.map((a, i) => (
          <li key={a.title} className="flex gap-4 border-line py-5 not-last:border-b sm:px-6 sm:py-6 sm:not-last:border-b-0 sm:not-last:border-r sm:first:pl-0">
            <span className="mono-meta pt-0.5 text-accent">{String(i + 1).padStart(2, "0")}</span>
            <span className="flex flex-col gap-1">
              <span className="label text-ink">{a.title}</span>
              <span className="text-body-sm text-pretty text-ink-muted">{a.body}</span>
            </span>
          </li>
        ))}
      </ul>
      ) : null}

      {products.length > 0 ? (
        <>
          <ShopBrowser
            products={products.map((p) => ({
              id: p.id,
              slug: p.slug,
              title: p.title,
              summary: p.summary,
              cover_url: p.cover_url,
              price: p.price,
              format_note: p.format_note,
              kind: p.kind ?? "digital",
              stock: p.stock ?? null,
              created_at: p.created_at,
            }))}
          />
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "ItemList",
              itemListElement: products.map((p, i) => ({
                "@type": "ListItem",
                position: i + 1,
                url: `${SITE_URL}/shop/${p.slug}`,
                name: p.title,
              })),
            }}
          />
        </>
      ) : (
        <div className="flex flex-col items-start gap-5 border-t border-line pt-10">
          <p className="max-w-lg text-body-lg text-pretty text-ink-muted">The shop is being stocked. In the meantime, commissions are open.</p>
          <Link href="/services" className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
            See commissions
          </Link>
        </div>
      )}

      {products.length > 0 ? (
      <aside className="mt-[var(--space-block)] flex flex-col gap-5 border-t border-line pt-8 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xl text-body text-pretty text-ink-muted">
          Want something made just for you? Commissions are open for custom illustration and design.
        </p>
        <Link href="/services" className="spec inline-flex shrink-0 items-center justify-center border border-line px-5 py-3 text-ink hover:border-ink">
          Commission a piece →
        </Link>
      </aside>
      ) : null}
    </div>
  );
}
