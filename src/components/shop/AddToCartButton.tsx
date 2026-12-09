"use client";

import Link from "next/link";
import { useState } from "react";
import { addToCart, useCart } from "@/lib/shop/cart";
import { trackEvent } from "@/lib/track";

export default function AddToCartButton({
  productId,
  kind,
  soldOut = false,
  variant = "primary",
}: {
  productId: string;
  kind: "digital" | "physical";
  soldOut?: boolean;
  variant?: "primary" | "secondary";
}) {
  const lines = useCart();
  const [justAdded, setJustAdded] = useState(false);
  const inCart = lines.find((l) => l.productId === productId);
  const base = "spec inline-flex items-center justify-center px-5 py-3 text-center";
  const style = variant === "primary" ? "bg-accent text-accent-ink hover:brightness-110" : "border border-line text-ink hover:border-ink";

  if (soldOut) {
    return (
      <span className={`${base} cursor-not-allowed border border-line text-ink-faint`} aria-disabled="true">
        Sold out
      </span>
    );
  }

  // A digital item is a single licence: once in the cart, adding it again does nothing.
  if (kind === "digital" && inCart) {
    return (
      <Link href="/shop/cart" className={`${base} border border-line text-ink hover:border-ink`}>
        In your cart · View cart
      </Link>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={`${base} ${style}`}
        onClick={() => {
          addToCart(productId, 1, kind === "digital");
          trackEvent("add_to_cart", { item_id: productId });
          setJustAdded(true);
        }}
      >
        Add to cart
      </button>
      {justAdded || inCart ? (
        <p role="status" className="text-body-sm text-ink-muted">
          {justAdded ? "Added. " : `${inCart?.quantity} in your cart. `}
          <Link href="/shop/cart" className="text-ink underline underline-offset-4 hover:text-accent">
            View cart
          </Link>
        </p>
      ) : null}
    </div>
  );
}
