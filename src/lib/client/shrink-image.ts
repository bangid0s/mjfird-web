/*
  Images going into the private `commissions` bucket become WebP in the
  browser before they upload: at most 2560px on the long edge, at a quality
  that looks the same on screen for a fraction of the size. A phone photo is
  often 4–8 MB at 4000px+. Re-encoding also drops EXIF data, including GPS
  location, which clients rarely mean to share.

  Deliveries are converted too: the full-size PNG/JPG finals go to the client
  through the order's drop link. PDFs, PSDs, ZIPs and GIFs upload as they are.
  Any failure falls back to the original file, so a quirky browser never
  blocks an upload. See webp.ts for the formats and the encoder.
*/

import { asWebpFile, encodeWebp, fitWithin, openForWebp, smallerWebp } from "@/lib/client/webp";

const MAX_EDGE = 2560;
/** A WebP under this, already small enough in pixels, is left alone. */
const SMALL_BYTES = 1.5 * 1024 * 1024;

/** Best first; the next one is only used if the WebP isn't smaller than the upload. */
export const REFERENCE_QUALITIES = [85, 80, 75];
/** A little higher: the client sees these, and gallery images are made from them. */
export const DELIVERY_QUALITIES = [90, 85, 80];

export async function shrinkImage(file: File, qualities = REFERENCE_QUALITIES): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await openForWebp(file);
    if (!bitmap) return file;
    const { scaled } = fitWithin(bitmap.width, bitmap.height, MAX_EDGE);
    if (file.type === "image/webp" && !scaled && file.size <= SMALL_BYTES) return file;

    const bmp = bitmap;
    const webp = await smallerWebp(file, qualities, (quality) => encodeWebp(bmp, MAX_EDGE, quality));
    return webp ? asWebpFile(file, webp) : file;
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
