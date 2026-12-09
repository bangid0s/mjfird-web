import { NextResponse } from "next/server";
import { handleSandboxWebhook } from "@/lib/payments/checkout";
import { CheckoutDbError } from "@/lib/payments/checkout-db";
import { readPaypalSandboxConfig } from "@/lib/payments/config";
import { createPaypalSandboxClient, PaypalRequestError } from "@/lib/payments/paypal-client";
import { createServiceRoleClient } from "@/lib/payments/service-role";
import { COMMISSION_CHECKOUT, createSupabaseCheckoutDb, SHOP_CHECKOUT } from "@/lib/payments/supabase-checkout";
import { notifyShopPurchase } from "@/lib/shop/notify";
import { createClient } from "@/lib/supabase/server";
import { isFreshCapture, notifyPaymentReceived, webhookOrderId } from "@/lib/notifications/payment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function failureCode(err: unknown): string {
  if (err instanceof PaypalRequestError) return err.code;
  if (err instanceof CheckoutDbError) return "database";
  return "error";
}

export function GET() {
  return NextResponse.json({ error: "PayPal checkout is not available." }, { status: 404 });
}

export async function POST(request: Request) {
  const config = readPaypalSandboxConfig();
  if (!config) {
    return NextResponse.json({ error: "PayPal checkout is not available." }, { status: 404 });
  }

  const rawBody = await request.text();
  try {
    // Webhook has no user session. The user client is unused for writes;
    // completeCapture goes through the service-role RPC, which copies the price.
    const supabase = await createClient();
    const admin = createServiceRoleClient(config.supabaseUrl, config.serviceRoleKey);
    // One PayPal webhook serves both checkouts. A shop order is recognised by
    // its row in shop_paypal_checkouts; everything else is a commission.
    const orderId = webhookOrderId(rawBody);
    const isShop = orderId ? await isShopOrder(admin, orderId) : false;
    const result = await handleSandboxWebhook(
      {
        db: createSupabaseCheckoutDb({ user: supabase, admin }, isShop ? SHOP_CHECKOUT : COMMISSION_CHECKOUT),
        paypal: createPaypalSandboxClient(config),
        expectedMerchant: config.merchantId,
      },
      { headers: request.headers, rawBody },
    );
    // Capture route and webhook race; only the one that settles first sees duplicate=false.
    if (isFreshCapture(result) && orderId) {
      if (isShop) await notifyShopPurchase(admin, orderId);
      else await notifyPaymentReceived(admin, orderId);
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error("[paypal] webhook failed", failureCode(err));
    return NextResponse.json({ error: "Invalid webhook." }, { status: 400 });
  }
}

async function isShopOrder(admin: ReturnType<typeof createServiceRoleClient>, orderId: string): Promise<boolean> {
  // Before 0058 is applied the table is missing: that is an error, so not a shop order.
  const { data, error } = await admin.from("shop_paypal_checkouts").select("shop_order_id").eq("order_id", orderId).maybeSingle();
  return !error && Boolean(data);
}
