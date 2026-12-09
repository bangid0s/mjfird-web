import type { Metadata } from "next";
import Link from "next/link";
import CheckoutView from "@/components/shop/CheckoutView";
import { requireUser } from "@/lib/auth/session";
import { readPaypalSandboxConfig } from "@/lib/payments/config";
import { countryOptions } from "@/lib/shop/countries";
import { getCatalog, getLastAddress } from "@/lib/shop/data";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

/** Signed-in only: downloads and orders live in the buyer's account. The cart itself survives the sign-in redirect. */
export default async function CheckoutPage() {
  const { supabase, user } = await requireUser("/shop/checkout");
  const [catalog, lastAddress] = await Promise.all([getCatalog(), getLastAddress(supabase, user.id)]);
  const paypal = readPaypalSandboxConfig();

  return (
    <div className="container-page pb-[var(--space-section)] pt-10 sm:pt-14">
      <Link href="/shop/cart" className="label mb-8 inline-flex text-ink-muted hover:text-ink">
        ← Cart
      </Link>
      <h1 className="display-md mb-10">Checkout</h1>
      <CheckoutView
        catalog={catalog}
        countries={countryOptions()}
        paypalClientId={paypal?.publicClientId ?? null}
        email={user.email ?? ""}
        initialAddress={lastAddress}
      />
    </div>
  );
}
