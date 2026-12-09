import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { CheckoutDbError } from "@/lib/payments/checkout-db";
import { readPaypalSandboxConfig } from "@/lib/payments/config";
import { createPaypalSandboxClient, PaypalRequestError } from "@/lib/payments/paypal-client";
import { createServiceRoleClient } from "@/lib/payments/service-role";
import { createSupabaseCheckoutDb, SHOP_CHECKOUT } from "@/lib/payments/supabase-checkout";
import { startShopCheckout, supabaseCartStarter, supabaseOrderStarter } from "@/lib/shop/checkout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function failureCode(err: unknown): string {
  if (err instanceof PaypalRequestError) return err.code;
  if (err instanceof CheckoutDbError) return "database";
  return "error";
}

export function GET() {
  return NextResponse.json({ error: "Checkout is not available." }, { status: 404 });
}

/** Body: { productId } for one digital item, or { items, country, methodId, address } for a cart. */
export async function POST(request: Request) {
  const config = readPaypalSandboxConfig();
  if (!config) return NextResponse.json({ error: "Checkout is not available." }, { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  try {
    const result = await startShopCheckout(
      {
        db: createSupabaseCheckoutDb({ user: supabase, admin: createServiceRoleClient(config.supabaseUrl, config.serviceRoleKey) }, SHOP_CHECKOUT),
        paypal: createPaypalSandboxClient(config),
        userId: user.id,
        startOrder: supabaseOrderStarter(supabase),
        startCart: supabaseCartStarter(supabase),
      },
      body,
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error("[shop] order failed", failureCode(err));
    return NextResponse.json({ error: "Checkout couldn't start. Try again." }, { status: 502 });
  }
}
