import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import BuyPanel, { type BuyState } from "@/components/shop/BuyPanel";
import CartLink from "@/components/shop/CartLink";
import { getUser } from "@/lib/auth/session";
import { readPaypalSandboxConfig } from "@/lib/payments/config";
import { getPublishedProduct } from "@/lib/shop/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const product = await getPublishedProduct(slug);
  if (!product) return {};
  const description = product.summary || product.description.slice(0, 160);
  return {
    title: product.title,
    description,
    alternates: { canonical: `/shop/${product.slug}` },
    openGraph: {
      title: product.title,
      description,
      ...(product.cover_url && { images: [{ url: product.cover_url, alt: product.title }] }),
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getPublishedProduct(slug);
  if (!product) notFound();

  const { supabase, user } = await getUser();
  const next = `/shop/${product.slug}`;
  let state: BuyState;
  if (product.kind === "physical") {
    // Physical items go through the cart; the panel ignores this state.
    state = { kind: "unavailable" };
  } else if (!user) {
    state = {
      kind: "signed_out",
      loginHref: `/login?next=${encodeURIComponent(next)}`,
      signupHref: `/signup?next=${encodeURIComponent(next)}`,
    };
  } else {
    const { data: owned } = await supabase.rpc("owns_shop_product", { p_product_id: product.id });
    const paypal = readPaypalSandboxConfig();
    state = owned === true ? { kind: "owned" } : paypal ? { kind: "checkout", paypalClientId: paypal.publicClientId } : { kind: "unavailable" };
  }

  const paragraphs = product.description
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div className="container-page pb-[var(--space-section)] pt-10 sm:pt-14">
      <div className="mb-8 flex items-center justify-between gap-4">
        <Link href="/shop" className="label inline-flex text-ink-muted hover:text-ink">
          ← Shop
        </Link>
        <CartLink />
      </div>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] lg:gap-16">
        <div className="relative aspect-[3/4] overflow-hidden bg-bg-raised-2">
          {product.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="flex flex-col gap-8 lg:sticky lg:top-28 lg:self-start">
          <header className="flex flex-col gap-3">
            <h1 className="display-md text-balance">{product.title}</h1>
            {product.summary ? <p className="text-body-lg text-pretty text-ink-muted">{product.summary}</p> : null}
            {product.format_note ? <p className="meta">{product.format_note}</p> : null}
          </header>
          <BuyPanel productId={product.id} price={product.price} productKind={product.kind ?? "digital"} stock={product.stock ?? null} state={state} />
          {paragraphs.length ? (
            <div className="flex flex-col gap-4 text-body text-pretty text-ink-muted">
              {paragraphs.map((p, i) => (
                <p key={i} className="whitespace-pre-line">
                  {p}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
