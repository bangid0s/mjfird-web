/*
  Admin uploads to the public `media` bucket become WebP in the browser before
  they leave the machine, within the shared budget (≤300 KB, ≤2400px). See
  src/lib/media-budget.ts for the size search and webp.ts for the formats and
  the encoder.

  Images already within budget keep their pixel size and take the best quality
  that saves space; a small file WebP can't beat stays as it is. Any failure
  falls back to the original file.
*/

import { fitToBudget, MEDIA_MAX_BYTES, MEDIA_MAX_EDGE } from "@/lib/media-budget";
import { asWebpFile, encodeWebp, openForWebp, smallerWebp } from "@/lib/client/webp";

const QUALITIES = [86, 80, 74];

export type MediaUploadOptions = {
  /**
   * Leave an image that's already within budget in its own format. For the
   * favicon and link-preview images, which other apps read directly: LinkedIn
   * and home-screen icons want PNG or JPG.
   */
  keepSmall?: boolean;
};

export async function compressForMedia(file: File, { keepSmall = false }: MediaUploadOptions = {}): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await openForWebp(file);
    if (!bitmap) return file;
    const bmp = bitmap;
    const longEdge = Math.max(bmp.width, bmp.height);

    if (file.size <= MEDIA_MAX_BYTES && longEdge <= MEDIA_MAX_EDGE) {
      if (keepSmall || file.type === "image/webp") return file;
      const webp = await smallerWebp(file, QUALITIES, (quality) => encodeWebp(bmp, MEDIA_MAX_EDGE, quality));
      return webp ? asWebpFile(file, webp) : file;
    }

    const { out } = await fitToBudget(longEdge, ({ edge, quality }) => encodeWebp(bmp, edge, quality));
    if (out.size >= file.size && longEdge <= MEDIA_MAX_EDGE) return file;
    return asWebpFile(file, out);
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
