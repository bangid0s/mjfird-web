import type { SupabaseClient } from "@supabase/supabase-js";
import { createPublicClient } from "@/lib/supabase/public";
import type { ShippingAddress, ShopOrderItemRow, ShopOrderRow, ShopProductFileRow, ShopProductRow } from "@/lib/shop/types";

const hasSupabase = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

/** Published products, in the admin's order. Empty before 0058 is applied. */
export async function getPublishedProducts(): Promise<ShopProductRow[]> {
  if (!hasSupabase()) return [];
  const { data, error } = await createPublicClient()
    .from("shop_products")
    .select("*")
    .eq("status", "published")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data as ShopProductRow[]) ?? [];
}

export async function getPublishedProduct(slug: string): Promise<ShopProductRow | null> {
  if (!hasSupabase()) return null;
  const { data, error } = await createPublicClient().from("shop_products").select("*").eq("slug", slug).eq("status", "published").maybeSingle();
  if (error) return null;
  return (data as ShopProductRow | null) ?? null;
}

/** What the cart and checkout need to show lines: published products only, so stale cart lines show as missing. */
export async function getCatalog(): Promise<CatalogItem[]> {
  if (!hasSupabase()) return [];
  const { data, error } = await createPublicClient()
    .from("shop_products")
    .select("id, slug, title, cover_url, price, kind, stock, weight_grams, format_note")
    .eq("status", "published");
  if (error) return [];
  return ((data as CatalogItem[] | null) ?? []).map((p) => ({ ...p, kind: p.kind ?? "digital", stock: p.stock ?? null, weight_grams: p.weight_grams ?? 0 }));
}

export type CatalogItem = Pick<ShopProductRow, "id" | "slug" | "title" | "cover_url" | "price" | "kind" | "stock" | "weight_grams" | "format_note">;

export type LibraryEntry = {
  product: Pick<ShopProductRow, "id" | "slug" | "title" | "cover_url" | "format_note" | "status">;
  orderRef: number;
  paidAt: string | null;
  files: Pick<ShopProductFileRow, "id" | "file_name" | "size_bytes">[];
};

/**
 * Everything the signed-in buyer owns, newest purchase first. Uses the
 * buyer's own session: RLS returns only their orders, and only the files of
 * products they hold a paid order for.
 */
export async function getLibrary(supabase: SupabaseClient, userId: string): Promise<LibraryEntry[]> {
  const { data: orders, error } = await supabase
    .from("shop_orders")
    .select("id, ref, paid_at, status")
    .eq("client_id", userId)
    .eq("status", "paid")
    .order("paid_at", { ascending: false });
  if (error || !orders?.length) return [];
  const paid = orders as Pick<ShopOrderRow, "id" | "ref" | "paid_at" | "status">[];

  const { data: items } = await supabase
    .from("shop_order_items")
    .select("order_id, product_id, kind")
    .in(
      "order_id",
      paid.map((o) => o.id),
    );
  // Physical items have nothing to download; they show under "Orders" instead.
  const rows = ((items as Pick<ShopOrderItemRow, "order_id" | "product_id" | "kind">[] | null) ?? []).filter((i) => i.kind !== "physical");
  const productIds = [...new Set(rows.map((i) => i.product_id))];
  if (!productIds.length) return [];

  // RLS also returns products taken off sale since: a buyer keeps what they paid for.
  const [{ data: products }, { data: files }] = await Promise.all([
    supabase.from("shop_products").select("id, slug, title, cover_url, format_note, status").in("id", productIds),
    supabase.from("shop_product_files").select("id, product_id, file_name, size_bytes, sort_order").in("product_id", productIds).order("sort_order").order("created_at"),
  ]);
  const productById = new Map(((products as LibraryEntry["product"][] | null) ?? []).map((p) => [p.id, p]));
  const fileRows = (files as Pick<ShopProductFileRow, "id" | "product_id" | "file_name" | "size_bytes">[] | null) ?? [];

  const seen = new Set<string>();
  const entries: LibraryEntry[] = [];
  for (const order of paid) {
    for (const item of rows.filter((i) => i.order_id === order.id)) {
      const product = productById.get(item.product_id);
      if (!product || seen.has(product.id)) continue;
      seen.add(product.id);
      entries.push({
        product,
        orderRef: order.ref,
        paidAt: order.paid_at,
        files: fileRows.filter((f) => f.product_id === product.id).map(({ id, file_name, size_bytes }) => ({ id, file_name, size_bytes })),
      });
    }
  }
  return entries;
}

export type BuyerOrder = Pick<
  ShopOrderRow,
  "id" | "ref" | "status" | "total" | "created_at" | "paid_at" | "shipping_amount" | "shipping_label" | "shipping_country" | "fulfillment_status" | "tracking_carrier" | "tracking_number" | "tracking_url" | "shipped_at"
> & { items: Pick<ShopOrderItemRow, "title" | "quantity" | "kind">[] };

/** The buyer's paid orders that ship, newest first, with tracking once sent. */
export async function getShippedOrders(supabase: SupabaseClient, userId: string): Promise<BuyerOrder[]> {
  const { data, error } = await supabase
    .from("shop_orders")
    .select(
      "id, ref, status, total, created_at, paid_at, shipping_amount, shipping_label, shipping_country, fulfillment_status, tracking_carrier, tracking_number, tracking_url, shipped_at, shop_order_items(title, quantity, kind)",
    )
    .eq("client_id", userId)
    .in("status", ["paid", "refunded"])
    .not("fulfillment_status", "is", null)
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return (data as (Omit<BuyerOrder, "items"> & { shop_order_items: BuyerOrder["items"] })[]).map(({ shop_order_items, ...order }) => ({
    ...order,
    items: shop_order_items ?? [],
  }));
}

/** The address on the buyer's latest order that shipped, to prefill checkout. */
export async function getLastAddress(supabase: SupabaseClient, userId: string): Promise<ShippingAddress | null> {
  const { data } = await supabase
    .from("shop_orders")
    .select("shipping_address")
    .eq("client_id", userId)
    .not("shipping_address", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return ((data as { shipping_address: ShippingAddress | null } | null)?.shipping_address as ShippingAddress | null) ?? null;
}
