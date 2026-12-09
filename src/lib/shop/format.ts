import { normalizeUsd } from "@/lib/payments/money";

/** "$12" for whole dollars, "$12.50" otherwise. */
export function formatUsd(value: unknown): string {
  const amount = normalizeUsd(typeof value === "number" ? value.toFixed(2) : value);
  if (!amount) return "";
  return `$${amount.endsWith(".00") ? amount.slice(0, -3) : amount}`;
}

/** 2.4 MB, 820 KB. Zero or unknown sizes read as an empty string. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace(/\.?0+$/, "")} GB`;
}

/** A storage-safe file name that keeps the extension readable: "My Comic (v2).pdf" -> "My_Comic_v2_.pdf". */
export function storageFileName(name: string): string {
  const cleaned = name.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").replace(/^[._]+/, "");
  return cleaned.slice(-120) || "file";
}

/** URL slug from a title: "Friedenia Saga, Vol. 1" -> "friedenia-saga-vol-1". */
export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}
