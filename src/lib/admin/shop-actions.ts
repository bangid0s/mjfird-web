"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { normalizeUsd } from "@/lib/payments/money";
import { slugify } from "@/lib/shop/format";

/*
  Shop admin. Every write goes through the admin's own session, so RLS
  (is_admin) is the real gate; these actions only shape the input.
*/

function refreshShop(slug?: string) {
  revalidatePath("/admin/shop");
  revalidatePath("/shop");
  if (slug) revalidatePath(`/shop/${slug}`);
}

function friendly(message: string) {
  if (message.includes("shop_products_slug_key") || message.includes("duplicate key")) return "Another product already uses that URL slug. Pick a different one.";
  if (message.includes("shop_products_slug_check")) return "The URL slug can only use lowercase letters, numbers and dashes.";
  if (message.includes("shop_order_items_product_id_fkey")) return "This product has orders, so it can't be deleted. Set it to Draft to take it off sale instead.";
  if (message.includes("relation") && message.includes("does not exist")) return "The shop tables are missing. Apply supabase/migrations/0058_shop_digital.sql in Supabase, then try again.";
  return message;
}

function parseProduct(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") ?? "").trim() || title);
  const price = normalizeUsd(String(formData.get("price") ?? "").trim());
  if (!title) throw new Error("Give the product a title.");
  if (!slug) throw new Error("The URL slug needs at least one letter or number.");
  if (!price) throw new Error("Enter a price in USD above zero, like 12 or 12.50.");
  return {
    title,
    slug,
    price,
    summary: String(formData.get("summary") ?? "").trim(),
    description: String(formData.get("description") ?? "").trim(),
    format_note: String(formData.get("format_note") ?? "").trim(),
    cover_url: String(formData.get("cover_url") ?? "").trim() || null,
    status: formData.get("status") === "published" ? "published" : "draft",
    sort_order: Number.parseInt(String(formData.get("sort_order") ?? "0"), 10) || 0,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Creates the product and returns its id, so the new-product form can upload
 * the picked files under it before moving to the edit page.
 */
export async function createShopProduct(formData: FormData): Promise<{ id: string } | { error: string }> {
  try {
    const supabase = await createClient();
    const payload = parseProduct(formData);
    const { data, error } = await supabase.from("shop_products").insert(payload).select("id").single();
    if (error || !data) return { error: friendly(error?.message ?? "Could not create the product.") };
    refreshShop(payload.slug);
    return { id: String(data.id) };
  } catch (err) {
    return { error: err instanceof Error ? friendly(err.message) : "Could not create the product." };
  }
}

export async function updateShopProduct(id: string, formData: FormData) {
  const supabase = await createClient();
  const payload = parseProduct(formData);
  const { data: before } = await supabase.from("shop_products").select("slug").eq("id", id).maybeSingle();
  const { error } = await supabase.from("shop_products").update(payload).eq("id", id);
  if (error) throw new Error(friendly(error.message));
  refreshShop(payload.slug);
  if (before?.slug && before.slug !== payload.slug) revalidatePath(`/shop/${before.slug}`);
}

export async function deleteShopProduct(id: string) {
  const supabase = await createClient();
  const { data: files } = await supabase.from("shop_product_files").select("storage_path").eq("product_id", id);
  const { data: product } = await supabase.from("shop_products").select("slug").eq("id", id).maybeSingle();
  const { error } = await supabase.from("shop_products").delete().eq("id", id);
  if (error) throw new Error(friendly(error.message));
  const paths = (files ?? []).map((f) => String(f.storage_path));
  if (paths.length) await supabase.storage.from("shop-files").remove(paths);
  refreshShop(product?.slug as string | undefined);
  redirect("/admin/shop");
}

/** Called by the uploader after the file is already in the private bucket. */
export async function registerShopFile(productId: string, file: { path: string; name: string; size: number }) {
  const supabase = await createClient();
  if (!file.path.startsWith(`${productId}/`)) throw new Error("That upload doesn't belong to this product.");
  const { count } = await supabase.from("shop_product_files").select("id", { count: "exact", head: true }).eq("product_id", productId);
  const { error } = await supabase.from("shop_product_files").insert({
    product_id: productId,
    storage_path: file.path,
    file_name: file.name.trim() || "download",
    size_bytes: Math.max(0, Math.round(file.size)),
    sort_order: count ?? 0,
  });
  if (error) {
    // Don't leave an orphan object behind a failed insert.
    await supabase.storage.from("shop-files").remove([file.path]);
    throw new Error(friendly(error.message));
  }
  revalidatePath(`/admin/shop/${productId}`);
  revalidatePath("/account/purchases");
}

export async function deleteShopFile(fileId: string) {
  const supabase = await createClient();
  const { data: file } = await supabase.from("shop_product_files").select("product_id, storage_path").eq("id", fileId).maybeSingle();
  if (!file) return;
  const { error } = await supabase.from("shop_product_files").delete().eq("id", fileId);
  if (error) throw new Error(friendly(error.message));
  await supabase.storage.from("shop-files").remove([String(file.storage_path)]);
  revalidatePath(`/admin/shop/${file.product_id}`);
  revalidatePath("/account/purchases");
}

/**
 * Locks the buyer's downloads after you refund them in PayPal. This does not
 * move any money: refund in PayPal first, then mark it here.
 */
export async function markShopOrderRefunded(orderId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("shop_orders").update({ status: "refunded" }).eq("id", orderId).eq("status", "paid");
  if (error) {
    if (error.message.includes("capture_in_progress")) throw new Error("A payment on this order is still being confirmed. Try again once it settles.");
    throw new Error(friendly(error.message));
  }
  revalidatePath("/admin/shop");
  revalidatePath("/account/purchases");
}
