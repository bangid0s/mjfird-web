import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSandboxOrder, type HttpResult } from "@/lib/payments/checkout";
import type { CheckoutDb } from "@/lib/payments/checkout-db";
import type { PaypalClient } from "@/lib/payments/paypal-client";

/*
  Shop checkout is the commission checkout with a different record behind it.
  The buyer sends a product id, never a price: create_shop_order prices the
  order from the catalog, then the same PayPal reserve/capture rules run on it.
*/

export const SHOP_INVOICE_PREFIX = "MJFS";

export type StartOrderFailure = "already_owned" | "product_not_found" | "capture_in_progress" | "not_signed_in";

export type StartOrderResult = { ok: true; shopOrderId: string } | { ok: false; reason: StartOrderFailure };

export type ShopOrderStarter = (productId: string) => Promise<StartOrderResult>;

const startBody = z.object({ productId: z.uuid() }).strip();

/** PayPal client whose orders carry shop invoice ids. */
export function shopPaypal(paypal: PaypalClient): PaypalClient {
  return {
    ...paypal,
    createOrder: (amount, requestId, ref, idempotencyKey) => paypal.createOrder(amount, requestId, ref, idempotencyKey, SHOP_INVOICE_PREFIX),
  };
}

const MESSAGES: Record<StartOrderFailure, { status: number; error: string }> = {
  already_owned: { status: 409, error: "You already own this. It's in your purchases." },
  product_not_found: { status: 404, error: "This product isn't for sale right now." },
  capture_in_progress: { status: 409, error: "A payment for this is still being confirmed. Refresh in a minute." },
  not_signed_in: { status: 401, error: "Please sign in." },
};

export async function startShopCheckout(
  deps: { db: CheckoutDb; paypal: PaypalClient; userId: string; startOrder: ShopOrderStarter },
  body: unknown,
): Promise<HttpResult> {
  const parsed = startBody.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "Invalid product." } };

  const started = await deps.startOrder(parsed.data.productId);
  if (!started.ok) {
    const message = MESSAGES[started.reason];
    return { status: message.status, body: { error: message.error } };
  }

  return createSandboxOrder({ db: deps.db, paypal: shopPaypal(deps.paypal), userId: deps.userId }, { requestId: started.shopOrderId });
}

const FAILURES: StartOrderFailure[] = ["already_owned", "product_not_found", "capture_in_progress", "not_signed_in"];

/** create_shop_order through the buyer's own session, so auth.uid() is the buyer. */
export function supabaseOrderStarter(user: SupabaseClient): ShopOrderStarter {
  return async (productId) => {
    const { data, error } = await user.rpc("create_shop_order", { p_product_id: productId });
    if (error) {
      const reason = FAILURES.find((code) => error.message.includes(code));
      if (reason) return { ok: false, reason };
      throw new Error("create_shop_order failed");
    }
    const id = z.uuid().safeParse(data);
    if (!id.success) throw new Error("create_shop_order failed");
    return { ok: true, shopOrderId: id.data };
  };
}
