import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/discord/sync";
import { widgetFeed } from "@/lib/widget-orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  Public, read-only order board for the "Fird HQ Orders" iPhone widget.
  See src/lib/widget-orders.ts for exactly which fields leave the server
  (first name, service, status, stage, due date — nothing else).
  Cached at the edge for 60 s so the widget's polling stays cheap.
*/

const COLUMNS =
  "ref,status,service_title,contact_name,created_at,updated_at,accepted_at,paid_at,delivered_at,completed_at,delivery_days,sharing,work_stages,stage_index";

export async function GET() {
  const db = serviceClient();
  if (!db) return NextResponse.json({ at: new Date().toISOString(), orders: [] });

  const { data, error } = await db
    .from("commission_requests")
    .select(COLUMNS)
    .in("status", ["pending", "awaiting_payment", "in_progress", "delivered", "completed"])
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("widget-orders", error.message);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
  return NextResponse.json(widgetFeed(data ?? []), {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
