"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PayPalCheckout } from "@/components/commissions/PayPalCheckout";
import { authInput } from "@/components/auth/AuthForms";
import { cartPayload, clearCart, useCart } from "@/lib/shop/cart";
import { formatUsd } from "@/lib/shop/format";
import type { ShippingAddress, ShippingQuote } from "@/lib/shop/types";
import { cartItems, LineThumb, type CatalogItem } from "./CartView";

type AddressForm = Omit<ShippingAddress, "country">;

const EMPTY_ADDRESS: AddressForm = { name: "", phone: "", line1: "", line2: "", city: "", region: "", postal_code: "" };

type QuoteState = { status: "idle" | "loading" } | { status: "ready"; quotes: ShippingQuote[] } | { status: "error"; message: string };

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-2">
      <span className="label text-ink">
        {label}
        {required ? <span className="text-ink-faint"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="text-[13px] leading-snug text-ink-faint">{hint}</span> : null}
    </label>
  );
}

const cents = (value: string | number) => Math.round(Number(value) * 100);

export default function CheckoutView({
  catalog,
  countries,
  paypalClientId,
  email,
  initialAddress,
}: {
  catalog: CatalogItem[];
  countries: { code: string; name: string }[];
  paypalClientId: string | null;
  email: string;
  initialAddress: ShippingAddress | null;
}) {
  const lines = useCart();
  const { items, missing, subtotal, hasPhysical } = cartItems(lines, catalog);
  const soldOut = items.some((i) => i.product.kind === "physical" && i.product.stock !== null && i.product.stock < i.quantity);

  const [country, setCountry] = useState(initialAddress?.country ?? "ID");
  const [address, setAddress] = useState<AddressForm>(() => {
    if (!initialAddress) return EMPTY_ADDRESS;
    const { name, phone, line1, line2, city, region, postal_code } = { ...EMPTY_ADDRESS, ...initialAddress };
    return { name, phone, line1, line2, city, region, postal_code };
  });
  const [quote, setQuote] = useState<QuoteState>({ status: "idle" });
  const [methodId, setMethodId] = useState<string | null>(null);

  // Only the lines the server will price: products still on sale.
  const validLines = items.map((i) => ({ productId: i.product.id, quantity: i.quantity }));
  const physicalKey = hasPhysical
    ? JSON.stringify(cartPayload(items.filter((i) => i.product.kind === "physical").map((i) => ({ productId: i.product.id, quantity: i.quantity }))))
    : "";

  useEffect(() => {
    if (!physicalKey) return;
    const controller = new AbortController();
    const run = async () => {
      setQuote({ status: "loading" });
      try {
        const res = await fetch("/api/shop/shipping-quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: JSON.parse(physicalKey), country }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => null)) as { quotes?: ShippingQuote[]; error?: string } | null;
        if (!res.ok || !data?.quotes) {
          setQuote({ status: "error", message: data?.error ?? "Shipping couldn't be priced. Try again." });
          return;
        }
        const quotes = data.quotes;
        setQuote({ status: "ready", quotes });
        setMethodId((current) => (current && quotes.some((q) => q.method_id === current) ? current : (quotes[0]?.method_id ?? null)));
      } catch {
        if (!controller.signal.aborted) setQuote({ status: "error", message: "Shipping couldn't be priced. Check your connection." });
      }
    };
    void run();
    return () => controller.abort();
  }, [physicalKey, country]);

  const quotes = quote.status === "ready" ? quote.quotes : [];
  const chosen = hasPhysical ? (quotes.find((q) => q.method_id === methodId) ?? null) : null;
  const shipping = chosen ? cents(chosen.price) : 0;
  const total = (cents(subtotal) + shipping) / 100;

  const addressComplete = [address.name, address.phone, address.line1, address.city].every((v) => v.trim().length > 0);
  const problems: string[] = [];
  if (items.length === 0) problems.push("Your cart is empty.");
  if (missing.length) problems.push("Remove the items that are no longer for sale from your cart.");
  if (soldOut) problems.push("An item in your cart is sold out or low on stock. Adjust it in your cart.");
  if (hasPhysical && !addressComplete) problems.push("Fill in your name, phone, street address and city.");
  if (hasPhysical && quote.status === "ready" && quotes.length === 0) problems.push("We don't ship this parcel to that country yet.");
  if (hasPhysical && quote.status === "ready" && quotes.length > 0 && !chosen) problems.push("Choose a shipping option.");
  const ready = problems.length === 0 && (!hasPhysical || chosen !== null);

  const set = (key: keyof AddressForm) => (e: React.ChangeEvent<HTMLInputElement>) => setAddress((a) => ({ ...a, [key]: e.target.value }));

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-start gap-5 border-t border-line pt-10">
        <p className="text-body-lg text-ink-muted">Your cart is empty.</p>
        <Link href="/shop" className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
          Browse the shop
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-16">
      <div className="flex flex-col gap-10">
        <section className="flex flex-col gap-3">
          <h2 className="label text-ink">Account</h2>
          <p className="text-body text-ink-muted">
            Signed in as <span className="text-ink">{email}</span>. Receipts and shipping updates go here, and your purchases stay in your account.
          </p>
        </section>

        {hasPhysical ? (
          <section className="flex flex-col gap-6">
            <h2 className="label text-ink">Delivery address</h2>
            <Field label="Country" required>
              <select value={country} onChange={(e) => setCountry(e.target.value)} className={authInput} autoComplete="country">
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid gap-6 sm:grid-cols-2">
              <Field label="Full name" required>
                <input value={address.name} onChange={set("name")} maxLength={120} autoComplete="name" className={authInput} />
              </Field>
              <Field label="Phone" required hint="The courier calls this number if they can't find you.">
                <input value={address.phone} onChange={set("phone")} maxLength={40} autoComplete="tel" inputMode="tel" className={authInput} />
              </Field>
            </div>
            <Field label="Street address" required>
              <input value={address.line1} onChange={set("line1")} maxLength={200} autoComplete="address-line1" className={authInput} />
            </Field>
            <Field label="Apartment, building, RT/RW (optional)">
              <input value={address.line2} onChange={set("line2")} maxLength={200} autoComplete="address-line2" className={authInput} />
            </Field>
            <div className="grid gap-6 sm:grid-cols-3">
              <Field label="City" required>
                <input value={address.city} onChange={set("city")} maxLength={120} autoComplete="address-level2" className={authInput} />
              </Field>
              <Field label={country === "ID" ? "Province" : "State / region"}>
                <input value={address.region} onChange={set("region")} maxLength={120} autoComplete="address-level1" className={authInput} />
              </Field>
              <Field label="Postal code">
                <input value={address.postal_code} onChange={set("postal_code")} maxLength={20} autoComplete="postal-code" className={authInput} />
              </Field>
            </div>
          </section>
        ) : null}

        {hasPhysical ? (
          <section className="flex flex-col gap-4">
            <h2 className="label text-ink">Shipping</h2>
            {quote.status === "loading" || quote.status === "idle" ? <p className="text-body-sm text-ink-muted">Working out shipping…</p> : null}
            {quote.status === "error" ? (
              <p role="alert" className="text-body-sm text-error">
                {quote.message}
              </p>
            ) : null}
            {quote.status === "ready" && quotes.length === 0 ? (
              <p className="border border-accent/40 px-4 py-3 text-body-sm text-ink">
                No shipping option fits this parcel for that country yet. Message me through the contact page and I&apos;ll sort it out.
              </p>
            ) : null}
            {quotes.length > 0 ? (
              <fieldset className="flex flex-col divide-y divide-line border border-line">
                <legend className="sr-only">Shipping option</legend>
                {quotes.map((q) => (
                  <label key={q.method_id} className="flex cursor-pointer items-start gap-4 px-4 py-4 has-[:checked]:bg-bg-raised">
                    <input
                      type="radio"
                      name="shipping"
                      value={q.method_id}
                      checked={methodId === q.method_id}
                      onChange={() => setMethodId(q.method_id)}
                      className="mt-1 accent-[var(--color-accent)]"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-body text-ink">{q.name}</span>
                      <span className="text-body-sm text-ink-muted">
                        {[q.estimate, q.tracked ? "Tracked" : "Untracked"].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums text-ink">{formatUsd(q.price)}</span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            {country !== "ID" ? (
              <p className="text-body-sm text-ink-muted">
                Shipping abroad: your country may charge import duty or tax when the parcel arrives. That&apos;s paid to the courier or customs, not
                included here.
              </p>
            ) : null}
          </section>
        ) : null}
      </div>

      <aside className="flex flex-col gap-5 self-start border border-line p-6 lg:sticky lg:top-28">
        <h2 className="label text-ink">Order summary</h2>
        <ul className="flex flex-col gap-4">
          {items.map(({ product, quantity }) => (
            <li key={product.id} className="flex gap-3">
              <LineThumb url={product.cover_url} />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-body-sm text-ink">{product.title}</span>
                <span className="meta">{product.kind === "digital" ? "Digital download" : `Qty ${quantity}`}</span>
              </span>
              <span className="shrink-0 text-body-sm tabular-nums text-ink">{formatUsd((Number(product.price) * quantity).toFixed(2))}</span>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-2 border-t border-line pt-4 text-body-sm">
          <div className="flex justify-between">
            <dt className="text-ink-muted">Subtotal</dt>
            <dd className="tabular-nums text-ink">{formatUsd(subtotal.toFixed(2))}</dd>
          </div>
          {hasPhysical ? (
            <div className="flex justify-between">
              <dt className="text-ink-muted">Shipping</dt>
              <dd className="tabular-nums text-ink">{chosen ? formatUsd(chosen.price) : "—"}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between border-t border-line pt-3">
            <dt className="text-body text-ink">Total</dt>
            <dd className="display-sm tabular-nums">{formatUsd(total.toFixed(2))}</dd>
          </div>
        </dl>

        {!paypalClientId ? (
          <p className="border border-accent/40 px-4 py-3 text-body-sm text-ink">Checkout opens soon. Check back in a little while.</p>
        ) : ready ? (
          <PayPalCheckout
            clientId={paypalClientId}
            orderPath="/api/shop/paypal/order"
            capturePath="/api/shop/paypal/capture"
            amount={total}
            getPayload={() =>
              hasPhysical
                ? { items: cartPayload(validLines), country, methodId, address }
                : { items: cartPayload(validLines) }
            }
            onPaid={clearCart}
            successHref="/account/purchases"
            note={
              hasPhysical
                ? "Pay in USD with PayPal or card. You'll get an email with the tracking number once it ships."
                : "Pay in USD with PayPal or card. Downloads appear in your account as soon as the payment clears."
            }
          />
        ) : (
          <ul className="flex flex-col gap-1 text-body-sm text-ink-muted">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
