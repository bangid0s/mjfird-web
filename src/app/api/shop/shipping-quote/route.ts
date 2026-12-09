import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { cartSchema } from "@/lib/shop/checkout";
import { normalizeUsd } from "@/lib/payments/money";

export const dynamic = "force-dynamic";

const body = z.object({ items: cartSchema, country: z.string().trim().regex(/^[A-Za-z]{2}$/) }).strip();

/** POST { items, country } -> the shipping choices the database prices for that cart. */
export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid cart." }, { status: 400 });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("shop_shipping_quote", { p_items: parsed.data.items, p_country: parsed.data.country.toUpperCase() });
  if (error) {
    if (error.message.includes("out_of_stock")) return NextResponse.json({ error: "An item in your cart is sold out." }, { status: 409 });
    if (error.message.includes("product_not_found")) return NextResponse.json({ error: "An item in your cart is no longer for sale." }, { status: 409 });
    return NextResponse.json({ error: "Shipping couldn't be priced. Try again." }, { status: 502 });
  }
  const quotes = ((data as Record<string, unknown>[] | null) ?? []).map((q) => ({
    method_id: String(q.method_id),
    carrier: String(q.carrier),
    name: String(q.name),
    estimate: String(q.estimate ?? ""),
    tracked: q.tracked === true,
    price: normalizeUsd(Number(q.price).toFixed(2)) ?? "0.00",
    weight_grams: Number(q.weight_grams) || 0,
  }));
  return NextResponse.json({ quotes });
}
