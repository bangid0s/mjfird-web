import Link from "next/link";
import { PayPalCheckout } from "@/components/commissions/PayPalCheckout";
import { formatUsd } from "@/lib/shop/format";

export type BuyState =
  | { kind: "signed_out"; loginHref: string; signupHref: string }
  | { kind: "owned" }
  | { kind: "checkout"; paypalClientId: string }
  | { kind: "unavailable" };

/** What the buyer can do on a product page: sign in, pay, or open what they already own. */
export default function BuyPanel({ productId, price, state }: { productId: string; price: unknown; state: BuyState }) {
  return (
    <div className="flex flex-col gap-5 border border-line p-6">
      <div className="flex items-baseline justify-between gap-4">
        <span className="spec text-ink-muted">Digital download</span>
        <span className="display-sm tabular-nums">{formatUsd(price)}</span>
      </div>

      {state.kind === "signed_out" ? (
        <div className="flex flex-col gap-3">
          <Link href={state.loginHref} className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
            Sign in to buy
          </Link>
          <p className="text-body-sm text-ink-muted">
            Downloads are kept in your account, so you need one to buy.{" "}
            <Link href={state.signupHref} className="text-ink underline underline-offset-4 hover:text-accent">
              Create a free account
            </Link>
            .
          </p>
        </div>
      ) : null}

      {state.kind === "owned" ? (
        <div className="flex flex-col gap-3">
          <Link href="/account/purchases" className="spec inline-flex items-center justify-center bg-accent px-5 py-3 text-accent-ink hover:brightness-110">
            Open in my purchases
          </Link>
          <p className="text-body-sm text-ink-muted">You own this. Download it any time from your account.</p>
        </div>
      ) : null}

      {state.kind === "checkout" ? (
        <PayPalCheckout
          clientId={state.paypalClientId}
          orderPath="/api/shop/paypal/order"
          capturePath="/api/shop/paypal/capture"
          orderPayload={{ productId }}
          amount={Number(price) || undefined}
          successHref="/account/purchases"
          note="Pay in USD with PayPal or card. The download appears in your account as soon as the payment clears."
        />
      ) : null}

      {state.kind === "unavailable" ? (
        <p className="border border-accent/40 px-4 py-3 text-body-sm text-ink">Checkout opens soon. Check back in a little while.</p>
      ) : null}

      <ul className="flex flex-col gap-1.5 border-t border-line pt-4 text-body-sm text-ink-muted">
        <li>Instant download after payment, from your account only.</li>
        <li>For personal use. Please don&apos;t share or resell the files.</li>
      </ul>
    </div>
  );
}
