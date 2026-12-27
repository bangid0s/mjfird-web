/*
  Turns a picked image into WebP in the browser, before it uploads. Every
  uploader goes through here: site media (media-compress.ts), and client
  references and deliveries (shrink-image.ts).

  Chrome, Edge and Firefox encode WebP themselves. Safari can't, on Mac or
  iPhone: asked for WebP, its canvas quietly returns a PNG. There, libwebp
  compiled to WebAssembly does the job; it is only downloaded when needed.

  Left as they are: GIFs and other animated images (a canvas keeps only the
  first frame), SVGs, icons, and anything that isn't an image.
*/

const CONVERTIBLE = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
  "image/bmp",
  "image/tiff",
]);

/** These may stay as uploaded when WebP wouldn't be smaller. The rest always convert. */
const KEEPABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Lossless is slow on big images and only pays off for logos, icons and flat graphics. */
const LOSSLESS_MAX_BYTES = 300 * 1024;

/** 0–100, or pixel-perfect. */
export type Quality = number | "lossless";

export function isConvertible(type: string) {
  return CONVERTIBLE.has(type);
}

/** Fit inside maxEdge × maxEdge, keeping the aspect ratio. Never upscales. */
export function fitWithin(width: number, height: number, maxEdge: number) {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height, scaled: false };
  const k = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), scaled: true };
}

export function webpName(name: string) {
  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}.webp`;
}

/** Reads the start of a WebP, PNG or AVIF file for its animation marker. */
export function isAnimated(head: Uint8Array): boolean {
  const tag = (at: number) => String.fromCharCode(...head.subarray(at, at + 4));
  if (tag(0) === "RIFF" && tag(8) === "WEBP") return tag(12) === "VP8X" && (head[20] & 0x02) !== 0;
  if (tag(4) === "ftyp") return tag(8) === "avis";
  if (tag(1).startsWith("PNG")) {
    // Chunks are length (4), name (4), data, checksum (4). acTL comes before IDAT.
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    for (let at = 8; at + 8 <= head.length; at += 12 + view.getUint32(at)) {
      if (tag(at + 4) === "acTL") return true;
      if (tag(at + 4) === "IDAT") return false;
    }
  }
  return false;
}

/**
 * The highest quality that comes out smaller than the upload, or null when none
 * does, so converting never costs storage. Small PNGs also try lossless: logos
 * and flat graphics are both sharper and smaller that way.
 */
export async function smallerWebp<T extends { size: number }>(
  file: { type: string; size: number },
  qualities: readonly number[],
  encode: (quality: Quality) => Promise<T>,
): Promise<T | null> {
  const lossless = file.type === "image/png" && file.size <= LOSSLESS_MAX_BYTES ? await encode("lossless") : null;
  for (const quality of qualities) {
    const lossy = await encode(quality);
    const best = lossless && lossless.size <= lossy.size ? lossless : lossy;
    if (best.size < file.size || !KEEPABLE.has(file.type)) return best;
  }
  return null;
}

/**
 * Tor and Firefox's resistFingerprinting return noise instead of what was
 * drawn. Converting there would replace the artwork with static.
 */
function canvasIsReadable() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.fillStyle = "rgb(200, 100, 50)";
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return Math.abs(r - 200) + Math.abs(g - 100) + Math.abs(b - 50) < 24;
}

/** The decoded image, upright, or null when this file should upload as it is. */
export async function openForWebp(file: File): Promise<ImageBitmap | null> {
  if (!isConvertible(file.type) || typeof createImageBitmap !== "function" || !canvasIsReadable()) return null;
  if (isAnimated(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()))) return null;
  return createImageBitmap(file, { imageOrientation: "from-image" });
}

let browserEncodesWebp = true;

export async function encodeWebp(bitmap: ImageBitmap, maxEdge: number, quality: Quality): Promise<Blob> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);

  if (quality !== "lossless" && browserEncodesWebp) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality / 100));
    if (blob?.type === "image/webp") return blob;
    browserEncodesWebp = false;
  }

  const { default: encode } = await import("@jsquash/webp/encode");
  const bytes = await encode(ctx.getImageData(0, 0, width, height), quality === "lossless" ? { lossless: 1 } : { quality });
  return new Blob([bytes], { type: "image/webp" });
}

export function asWebpFile(original: File, webp: Blob) {
  return new File([webp], webpName(original.name), { type: "image/webp", lastModified: original.lastModified });
}
