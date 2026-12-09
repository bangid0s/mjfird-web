"use client";

import { createClient } from "@/lib/supabase/client";
import { registerShopFile } from "@/lib/admin/shop-actions";
import { storageFileName } from "@/lib/shop/format";

/**
 * Uploads files straight into the private `shop-files` bucket (admin-only
 * upload policy), then records each one on the product. Stops at the first
 * failure and throws a message fit to show the admin.
 */
export async function uploadShopFiles(productId: string, files: File[], onStatus?: (message: string) => void) {
  const supabase = createClient();
  for (const [i, file] of files.entries()) {
    onStatus?.(`Uploading ${file.name} (${i + 1} of ${files.length})…`);
    const path = `${productId}/${Date.now()}-${storageFileName(file.name)}`;
    const { error } = await supabase.storage.from("shop-files").upload(path, file, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });
    if (error) {
      const tooBig = error.message.toLowerCase().includes("size") || error.message.includes("413");
      throw new Error(
        tooBig
          ? `${file.name} is larger than your Supabase upload limit. Raise it under Storage → Settings, or split the file.`
          : error.message.toLowerCase().includes("bucket not found")
            ? "The private shop-files bucket is missing. Apply supabase/migrations/0058_shop_digital.sql in Supabase, then try again."
            : `${file.name}: ${error.message}`,
      );
    }
    await registerShopFile(productId, { path, name: file.name, size: file.size });
  }
}
