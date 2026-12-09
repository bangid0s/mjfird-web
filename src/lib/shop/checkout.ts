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

export type StartOrderFailure =
  | "already_owned"
  | "product_not_found"
  | "capture_in_progress"
  | "not_signed_in"
  | "out_of_stock"
  | "shipping_unavailable"
  | "address_required"
  | "invalid_cart";

export type StartOrderResult = { ok: true; shopOrderId: string } | { ok: false; reason: StartOrderFailure };

export type ShopOrderStarter = (productId: string) => Promise<StartOrderResult>;

export type CartOrderInput = {
  items: { product_id: string; quantity: number }[];
  country: string | null;
  methodId: string | null;
  address: Record<string, string> | null;
};

export type CartOrderStarter = (cart: CartOrderInput) => Promise<StartOrderResult>;

const addressSchema = z
  .object({
    name: z.string().max(120),
    phone: z.string().max(40),
    line1: z.string().max(200),
    line2: z.string().max(200).optional().default(""),
    city: z.string().max(120),
    region: z.string().max(120).optional().default(""),
    postal_code: z.string().max(20).optional().default(""),
  })
  .strip();

export const cartSchema = z.array(z.object({ product_id: z.uuid(), quantity: z.number().int().min(1).max(10) }).strip()).min(1).max(30);

const startBody = z.union([
  z.object({ productId: z.uuid() }).strip(),
  z
    .object({
      items: cartSchema,
      country: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional(),
      methodId: z.uuid().nullable().optional(),
      address: addressSchema.nullable().optional(),
    })
    .strip(),
]);

/** PayPal client whose orders carry shop invoice ids. */
export function shopPaypal(paypal: PaypalClient): PaypalClient {
  return {
    ...paypal,
    createOrder: (amount, requestId, ref, idempotencyKey) => paypal.createOrder(amount, requestId, ref, idempotencyKey, SHOP_INVOICE_PREFIX),
  };
}

const MESSAGES: Record<StartOrderFailure, { status: number; error: string }> = {
  already_owned: { status: 409, error: "You already own a digital item in your cart. It's in your purchases, so remove it from the cart." },
  product_not_found: { status: 404, error: "This product isn't for sale right now." },
  capture_in_progress: { status: 409, error: "A payment for this is still being confirmed. Refresh in a minute." },
  not_signed_in: { status: 401, error: "Please sign in." },
  out_of_stock: { status: 409, error: "An item in your cart just sold out. Check your cart and try again." },
  shipping_unavailable: { status: 409, error: "That shipping option isn't available for this address or weight. Pick another one." },
  address_required: { status: 400, error: "Fill in your name, phone, street address and city for delivery." },
  invalid_cart: { status: 400, error: "Your cart couldn't be read. Refresh and try again." },
};

/** The capture path's generic "can't be paid" means something specific in the shop. */
export function shopMessage(result: HttpResult): HttpResult {
  const body = result.body as { error?: unknown };
  if (result.status === 409 && body.error === "This quote can't be paid right now.") {
    return { status: 409, body: { error: "This order can't be paid anymore: an item may have sold out, or a newer cart replaced it. Check your cart." } };
  }
  return result;
}

export async function startShopCheckout(
  deps: { db: CheckoutDb; paypal: PaypalClient; userId: string; startOrder: ShopOrderStarter; startCart?: CartOrderStarter },
  body: unknown,
): Promise<HttpResult> {
  const parsed = startBody.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "Invalid order." } };

  let started: StartOrderResult;
  if ("productId" in parsed.data) {
    started = await deps.startOrder(parsed.data.productId);
  } else {
    if (!deps.startCart) return { status: 400, body: { error: "Invalid order." } };
    started = await deps.startCart({
      items: parsed.data.items,
      country: parsed.data.country?.toUpperCase() ?? null,
      methodId: parsed.data.methodId ?? null,
      address: parsed.data.address ?? null,
    });
  }
  if (!started.ok) {
    const message = MESSAGES[started.reason];
    return { status: message.status, body: { error: message.error } };
  }

  return shopMessage(await createSandboxOrder({ db: deps.db, paypal: shopPaypal(deps.paypal), userId: deps.userId }, { requestId: started.shopOrderId }));
}

export const FAILURES: StartOrderFailure[] = [
  "already_owned",
  "product_not_found",
  "capture_in_progress",
  "not_signed_in",
  "out_of_stock",
  "shipping_unavailable",
  "address_required",
  "invalid_cart",
];

function failureOf(message: string): StartOrderFailure | null {
  return FAILURES.find((code) => message.includes(code)) ?? null;
}

/** create_shop_order through the buyer's own session, so auth.uid() is the buyer. */
export function supabaseOrderStarter(user: SupabaseClient): ShopOrderStarter {
  return async (productId) => {
    const { data, error } = await user.rpc("create_shop_order", { p_product_id: productId });
    if (error) {
      const reason = failureOf(error.message);
      if (reason) return { ok: false, reason };
      throw new Error("create_shop_order failed");
    }
    const id = z.uuid().safeParse(data);
    if (!id.success) throw new Error("create_shop_order failed");
    return { ok: true, shopOrderId: id.data };
  };
}

/** create_shop_cart_order through the buyer's own session. */
export function supabaseCartStarter(user: SupabaseClient): CartOrderStarter {
  return async (cart) => {
    const { data, error } = await user.rpc("create_shop_cart_order", {
      p_items: cart.items,
      p_country: cart.country,
      p_method_id: cart.methodId,
      p_address: cart.address,
    });
    if (error) {
      const reason = failureOf(error.message);
      if (reason) return { ok: false, reason };
      throw new Error("create_shop_cart_order failed");
    }
    const id = z.uuid().safeParse(data);
    if (!id.success) throw new Error("create_shop_cart_order failed");
    return { ok: true, shopOrderId: id.data };
  };
}
