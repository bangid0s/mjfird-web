"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { deleteShopFile, registerShopFile } from "@/lib/admin/shop-actions";
import { formatBytes, storageFileName } from "@/lib/shop/format";
import ConfirmButton from "@/components/admin/shop/ConfirmButton";
import type { ShopProductFileRow } from "@/lib/shop/types";

/*
  Files go straight from the browser into the private `shop-files` bucket
  (admin-only upload policy), then the server action records them. Nothing
  here is public: buyers reach a file only through /account/purchases.
*/
export default function ShopFilesManager({
  productId,
  files,
}: {
  productId: string;
  files: Pick<ShopProductFileRow, "id" | "file_name" | "size_bytes">[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(picked: FileList | null) {
    if (!picked?.length) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    try {
      const list = Array.from(picked);
      for (const [i, file] of list.entries()) {
        setStatus(`Uploading ${file.name} (${i + 1} of ${list.length})…`);
        const path = `${productId}/${Date.now()}-${storageFileName(file.name)}`;
        const { error: uploadError } = await supabase.storage.from("shop-files").upload(path, file, {
          contentType: file.type || "application/octet-stream",
          upsert: false,
        });
        if (uploadError) {
          throw new Error(
            uploadError.message.toLowerCase().includes("size") || uploadError.message.includes("413")
              ? `${file.name} is larger than your Supabase upload limit. Raise it under Storage → Settings, or split the file.`
              : `${file.name}: ${uploadError.message}`,
          );
        }
        await registerShopFile(productId, { path, name: file.name, size: file.size });
      }
      setStatus(list.length === 1 ? "Uploaded." : `Uploaded ${list.length} files.`);
      router.refresh();
    } catch (err) {
      setStatus(null);
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {files.length ? (
        <ul className="flex flex-col divide-y divide-line border border-line">
          {files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0 truncate text-body-sm text-ink">
                {file.file_name}
                {file.size_bytes ? <span className="ml-2 text-ink-faint">{formatBytes(file.size_bytes)}</span> : null}
              </span>
              <ConfirmButton
                label="Remove"
                confirmLabel="Remove file"
                pendingLabel="Removing…"
                action={async () => {
                  await deleteShopFile(file.id);
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="border border-dashed border-line px-4 py-6 text-body-sm text-ink-muted">
          No files yet. Buyers will see &ldquo;Files are being prepared&rdquo; until you add one.
        </p>
      )}

      <label className="flex cursor-pointer flex-col items-start gap-2">
        <span className="inline-flex items-center bg-ink px-4 py-2.5 text-body-sm font-medium text-bg hover:opacity-90">
          {busy ? "Uploading…" : "Add files"}
        </span>
        <input ref={inputRef} type="file" multiple disabled={busy} className="sr-only" onChange={(e) => void upload(e.target.files)} />
        <span className="text-[13px] text-ink-faint">PDF, EPUB, ZIP, PNG, anything. The name you upload is the name the buyer downloads.</span>
      </label>

      {status ? (
        <p role="status" className="text-body-sm text-ink-muted">
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-body-sm text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
