"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ShopProductForm from "@/components/admin/shop/ShopProductForm";
import { createShopProduct } from "@/lib/admin/shop-actions";
import { formatBytes } from "@/lib/shop/format";
import { uploadShopFiles } from "@/lib/shop/upload";

/*
  Files are stored under the product's id, which exists only once the product
  is saved. So the files picked here wait in the browser: on submit the
  product is created first, then each file uploads, then the edit page opens.
*/
export default function NewShopProductForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function add(picked: FileList | null) {
    if (!picked?.length) return;
    setFiles((current) => [...current, ...Array.from(picked)]);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function submit(formData: FormData) {
    setError(null);
    setStatus("Saving product…");
    const created = await createShopProduct(formData);
    if ("error" in created) {
      setStatus(null);
      setError(created.error);
      return;
    }
    try {
      if (files.length && formData.get("kind") !== "physical") await uploadShopFiles(created.id, files, setStatus);
      router.push(`/admin/shop/${created.id}?created=1`);
    } catch (err) {
      // The product exists; send the admin to it with the reason, where they can retry the upload.
      const reason = err instanceof Error ? err.message : "Upload failed.";
      router.push(`/admin/shop/${created.id}?created=1&upload_error=${encodeURIComponent(reason)}`);
    }
  }

  const picker = (
    <div className="flex flex-col gap-4">
      {files.length ? (
        <ul className="flex flex-col divide-y divide-line border border-line">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0 truncate text-body-sm text-ink">
                {file.name}
                {file.size ? <span className="ml-2 text-ink-faint">{formatBytes(file.size)}</span> : null}
              </span>
              <button
                type="button"
                onClick={() => setFiles((current) => current.filter((_, j) => j !== i))}
                className="text-body-sm font-medium text-ink-faint hover:text-error"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border border-dashed border-line px-4 py-6 text-body-sm text-ink-muted">
          No files picked yet. You can also add them later from the product&apos;s page.
        </p>
      )}
      <label className="flex cursor-pointer flex-col items-start gap-2">
        <span className="inline-flex items-center bg-ink px-4 py-2.5 text-body-sm font-medium text-bg hover:opacity-90">Choose files</span>
        <input ref={inputRef} type="file" multiple className="sr-only" onChange={(e) => add(e.target.files)} />
        <span className="text-[13px] text-ink-faint">
          PDF, EPUB, ZIP, PNG, anything. They upload when you press Create. The name you upload is the name the buyer downloads.
        </span>
      </label>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <ShopProductForm
        action={submit}
        filesSlot={picker}
        submitLabel={(kind) =>
          kind === "digital" && files.length ? `Create product and upload ${files.length} file${files.length === 1 ? "" : "s"}` : "Create product"
        }
      />
      {status ? (
        <p role="status" className="text-body-sm text-ink-muted">
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="border border-error/50 px-4 py-3 text-body-sm text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
