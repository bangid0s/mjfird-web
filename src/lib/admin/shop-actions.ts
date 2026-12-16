"use server";

import { parseGallery } from "@/lib/admin/form-parse";
import { isVideoFile, isYouTubeUrl } from "@/lib/media";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { normalizeUsd } from "@/lib/payments/money";
import { sendEmail } from "@/lib/email";
import { slugify } from "@/lib/shop/format";
import { shopShippedEmail } from "@/lib/shop/notify";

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
  if (message.includes("shop_products_slug_key") || message.includes("duplicate key"))
    return "Another product already uses that URL slug. Pick a different one.";
  if (message.includes("shop_products_slug_check")) return "The URL slug can only use lowercase letters, numbers and dashes.";
  if (message.includes("shop_order_items_product_id_fkey"))
    return "This product has orders, so it can't be deleted. Set it to Draft to take it off sale instead.";
  if (message.includes("relation") && message.includes("does not exist"))
    return "The shop tables are missing. Apply supabase/migrations/0058_shop_digital.sql in Supabase, then try again.";
  if (message.includes("weight_grams") || message.includes("customs_description") || message.includes("shop_products_kind_check")) {
    return "Physical products need the shop update. Apply supabase/migrations/0059_shop_physical.sql in Supabase, then try again.";
  }
  if (/column .*\b(details|note|gallery)\b/.test(message) || /'(details|note|gallery)' column/.test(message)) {
    return "This needs the latest shop update. Apply supabase/migrations/0061_shop_product_tabs.sql and 0062_shop_product_gallery.sql in Supabase (both are safe to run again), then try again.";
  }
  return message;
}

function parseProduct(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") ?? "").trim() || title);
  const price = normalizeUsd(String(formData.get("price") ?? "").trim());
  if (!title) throw new Error("Give the product a title.");
  if (!slug) throw new Error("The URL slug needs at least one letter or number.");
  if (!price) throw new Error("Enter a price in USD above zero, like 12 or 12.50.");
  const kind = formData.get("kind") === "physical" ? "physical" : "digital";
  let weight_grams = 0;
  let stock: number | null = null;
  if (kind === "physical") {
    weight_grams = Number.parseInt(String(formData.get("weight_grams") ?? ""), 10);
    if (!Number.isInteger(weight_grams) || weight_grams < 1 || weight_grams > 30000) {
      throw new Error("Enter the packed shipping weight in grams, between 1 and 30000.");
    }
    const rawStock = String(formData.get("stock") ?? "").trim();
    if (rawStock) {
      stock = Number.parseInt(rawStock, 10);
      if (!Number.isInteger(stock) || stock < 0) throw new Error("Stock must be a whole number, 0 or more. Leave it empty for unlimited.");
    }
  }
  return {
    kind,
    weight_grams,
    stock,
    customs_description:
      kind === "physical"
        ? String(formData.get("customs_description") ?? "")
            .trim()
            .slice(0, 120)
        : "",
    title,
    slug,
    price,
    summary: String(formData.get("summary") ?? "").trim(),
    description: String(formData.get("description") ?? "").trim(),
    format_note: String(formData.get("format_note") ?? "").trim(),
    details: String(formData.get("details") ?? "").trim(),
    note: String(formData.get("note") ?? "").trim(),
    cover_url: String(formData.get("cover_url") ?? "").trim() || null,
    gallery: parseGallery(String(formData.get("gallery") ?? "")).filter((image) => !isVideoFile(image.url) && !isYouTubeUrl(image.url)),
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
    if (error || !data)
      return {
        error: friendly(error?.message ?? "Could not create the product."),
      };
    refreshShop(payload.slug);
    return { id: String(data.id) };
  } catch (err) {
    return {
      error: err instanceof Error ? friendly(err.message) : "Could not create the product.",
    };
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

// ---------- Fulfillment ----------

/*
  The actions below return their error instead of throwing it: in production
  Next.js hides a thrown server-action message, and these are messages the
  admin needs to read (a bad tracking link, a $0 price).
*/
export type ActionResult = { ok: true } | { error: string };

async function attempt(work: () => Promise<void>): Promise<ActionResult> {
  try {
    await work();
    return { ok: true };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "That didn't save. Try again.",
    };
  }
}

function safeTrackingUrl(raw: string): string {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    throw new Error("The tracking link isn't a valid web address. Paste the full link, starting with https://, or leave it empty.");
  }
}

/** Saves the tracking number, marks the order shipped and emails the buyer. */
export async function markShopOrderShipped(orderId: string, formData: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    const carrier = String(formData.get("tracking_carrier") ?? "")
      .trim()
      .slice(0, 60);
    const number = String(formData.get("tracking_number") ?? "")
      .trim()
      .slice(0, 80);
    const url = safeTrackingUrl(String(formData.get("tracking_url") ?? "").trim());
    const notify = formData.get("notify") !== "off";
    if (!number) throw new Error("Enter the tracking number (resi) from the courier.");

    const { data: before } = await supabase
      .from("shop_orders")
      .select("id, ref, status, contact_email, shipping_label, shipped_at, fulfillment_status")
      .eq("id", orderId)
      .maybeSingle();
    if (!before) throw new Error("That order wasn't found.");
    if (before.status !== "paid") throw new Error("Only paid orders can be shipped.");
    if (!before.fulfillment_status) throw new Error("This order has nothing to ship.");

    const { error } = await supabase
      .from("shop_orders")
      .update({
        tracking_carrier: carrier,
        tracking_number: number,
        tracking_url: url,
        fulfillment_status: before.fulfillment_status === "delivered" ? "delivered" : "shipped",
        shipped_at: before.shipped_at ?? new Date().toISOString(),
      })
      .eq("id", orderId);
    if (error) throw new Error(friendly(error.message));

    if (notify && before.contact_email) {
      const { data: items } = await supabase.from("shop_order_items").select("title, quantity, kind").eq("order_id", orderId);
      const physical = ((items ?? []) as { title: string; quantity: number; kind: string }[]).filter((i) => i.kind === "physical");
      try {
        await sendEmail({
          to: String(before.contact_email),
          ...shopShippedEmail(
            {
              ref: Number(before.ref),
              shipping_label: before.shipping_label as string | null,
            },
            { carrier, number, url },
            physical.map((i) => ({
              title: i.title,
              quantity: i.quantity,
              kind: "physical" as const,
            })),
          ),
        });
      } catch (err) {
        console.error("[email] shipped notification failed", err instanceof Error ? err.message : err);
      }
    }
    revalidatePath("/admin/shop");
    revalidatePath(`/admin/shop/orders/${orderId}`);
    revalidatePath("/account/purchases");
  });
}

export async function markShopOrderDelivered(orderId: string): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    const { error } = await supabase
      .from("shop_orders")
      .update({ fulfillment_status: "delivered" })
      .eq("id", orderId)
      .eq("status", "paid")
      .not("fulfillment_status", "is", null);
    if (error) throw new Error(friendly(error.message));
    revalidatePath("/admin/shop");
    revalidatePath(`/admin/shop/orders/${orderId}`);
    revalidatePath("/account/purchases");
  });
}

// ---------- Shipping zones and methods ----------

function money(raw: FormDataEntryValue | null, label: string): string {
  const value = String(raw ?? "").trim() || "0";
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(value)) throw new Error(`${label}: enter a USD amount like 4 or 4.50.`);
  return Number(value).toFixed(2);
}

function grams(raw: FormDataEntryValue | null, label: string, { optional = false } = {}): number | null {
  const value = String(raw ?? "").trim();
  if (!value && optional) return null;
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw new Error(`${label}: enter grams between 1 and 100000.`);
  return n;
}

function parseCountries(raw: FormDataEntryValue | null): string[] {
  const codes = String(raw ?? "")
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean);
  const bad = codes.filter((c) => !/^[A-Z]{2}$/.test(c));
  if (bad.length) throw new Error(`Use two-letter country codes (like SG, MY, US). Not valid: ${bad.slice(0, 5).join(", ")}`);
  return [...new Set(codes)];
}

function refreshShipping() {
  revalidatePath("/admin/shop/shipping");
}

export async function saveShippingZone(id: string | null, formData: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    const name = String(formData.get("name") ?? "").trim();
    if (!name) throw new Error("Give the zone a name.");
    const payload = {
      name,
      countries: parseCountries(formData.get("countries")),
      sort_order: Number.parseInt(String(formData.get("sort_order") ?? "0"), 10) || 0,
    };
    const { error } = id ? await supabase.from("shop_shipping_zones").update(payload).eq("id", id) : await supabase.from("shop_shipping_zones").insert(payload);
    if (error) throw new Error(friendly(error.message));
    refreshShipping();
  });
}

export async function deleteShippingZone(id: string): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    const { data: zone } = await supabase.from("shop_shipping_zones").select("is_default").eq("id", id).maybeSingle();
    if (zone?.is_default) throw new Error("The rest-of-the-world zone can't be deleted. Switch its methods off instead.");
    const { error } = await supabase.from("shop_shipping_zones").delete().eq("id", id);
    if (error) throw new Error(friendly(error.message));
    refreshShipping();
  });
}

export async function saveShippingMethod(id: string | null, zoneId: string, formData: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    const name = String(formData.get("name") ?? "").trim();
    if (!name) throw new Error("Give the shipping option a name buyers will see, like J&T Express.");
    const carrierRaw = String(formData.get("carrier") ?? "other");
    const carrier = ["jnt", "paxel", "pos", "other"].includes(carrierRaw) ? carrierRaw : "other";
    const payload = {
      zone_id: zoneId,
      name,
      carrier,
      estimate: String(formData.get("estimate") ?? "")
        .trim()
        .slice(0, 60),
      first_grams: grams(formData.get("first_grams"), "First weight"),
      first_price: money(formData.get("first_price"), "Price for the first weight"),
      step_grams: grams(formData.get("step_grams"), "Each extra"),
      step_price: money(formData.get("step_price"), "Price per extra step"),
      max_grams: grams(formData.get("max_grams"), "Max weight", {
        optional: true,
      }),
      tracked: formData.get("tracked") === "on",
      active: formData.get("active") === "on",
      sort_order: Number.parseInt(String(formData.get("sort_order") ?? "0"), 10) || 0,
    };
    if (payload.active && Number(payload.first_price) === 0 && Number(payload.step_price) === 0 && formData.get("free_ok") !== "on") {
      throw new Error(`${name} is switched on at $0. Enter the courier price first, or tick "Free shipping on purpose".`);
    }
    const { error } = id
      ? await supabase.from("shop_shipping_methods").update(payload).eq("id", id)
      : await supabase.from("shop_shipping_methods").insert(payload);
    if (error) throw new Error(friendly(error.message));
    refreshShipping();
  });
}

export async function deleteShippingMethod(id: string): Promise<ActionResult> {
  return attempt(async () => {
    const supabase = await createClient();
    const { error } = await supabase.from("shop_shipping_methods").delete().eq("id", id);
    if (error) {
      if (error.message.includes("foreign key")) throw new Error("Orders used this option, so it can't be deleted. Switch it off instead.");
      throw new Error(friendly(error.message));
    }
    refreshShipping();
  });
}
