import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { fitWithin, isAnimated, isConvertible, smallerWebp, webpName, type Quality } from "./client/webp";

const KB = 1024;

/** An encoder that returns set sizes, and records what it was asked for. */
function fakeEncoder(sizes: Partial<Record<Quality, number>>) {
  const asked: Quality[] = [];
  const encode = async (quality: Quality) => {
    asked.push(quality);
    return { quality, size: sizes[quality] ?? Infinity };
  };
  return { asked, encode };
}

test("which uploads are converted", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/bmp"]) {
    assert.equal(isConvertible(type), true, type);
  }
  for (const type of ["image/gif", "image/svg+xml", "image/x-icon", "application/pdf", "application/zip", "video/mp4", ""]) {
    assert.equal(isConvertible(type), false, type || "unknown type");
  }
});

test("sizes and names", () => {
  assert.deepEqual(fitWithin(6000, 4000, 2560), { width: 2560, height: 1707, scaled: true });
  assert.deepEqual(fitWithin(3000, 9000, 2560), { width: 853, height: 2560, scaled: true });
  assert.deepEqual(fitWithin(1200, 800, 2560), { width: 1200, height: 800, scaled: false }, "never upscales");
  assert.equal(webpName("My Ref.PNG"), "My Ref.webp");
  assert.equal(webpName("photo.final.jpeg"), "photo.final.webp");
  assert.equal(webpName("noext"), "noext.webp");
});

test("animated images are recognised, still ones aren't", async () => {
  const frame = (background: string) => sharp({ create: { width: 8, height: 8, channels: 4, background } }).png().toBuffer();
  const frames = [await frame("#ff0000"), await frame("#0000ff")];
  const animatedWebp = await sharp(frames, { join: { animated: true } }).webp({ loop: 0 }).toBuffer();
  assert.equal(isAnimated(animatedWebp), true, "animated WebP");
  assert.equal(isAnimated(await sharp(frames[0]).webp().toBuffer()), false, "still WebP");
  assert.equal(isAnimated(frames[0]), false, "still PNG");
  assert.equal(isAnimated(await sharp(frames[0]).jpeg().toBuffer()), false, "JPEG");

  // An APNG is a PNG with an acTL chunk between IHDR (33 bytes in) and IDAT.
  const actl = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.alloc(12)]);
  assert.equal(isAnimated(Buffer.concat([frames[0].subarray(0, 33), actl, frames[0].subarray(33)])), true, "APNG");
  assert.equal(isAnimated(new Uint8Array()), false, "empty file");
});

test("the best quality is used when it already saves space", async () => {
  const { asked, encode } = fakeEncoder({ 86: 200 * KB });
  const out = await smallerWebp({ type: "image/jpeg", size: 900 * KB }, [86, 80, 74], encode);
  assert.equal(out?.quality, 86);
  assert.deepEqual(asked, [86], "no needless encodes");
});

test("quality steps down until the WebP is smaller than the upload", async () => {
  const { encode } = fakeEncoder({ 86: 120 * KB, 80: 101 * KB, 74: 80 * KB });
  const out = await smallerWebp({ type: "image/jpeg", size: 100 * KB }, [86, 80, 74], encode);
  assert.equal(out?.quality, 74);
});

test("a file WebP can't beat is kept, so storage never grows", async () => {
  const { encode } = fakeEncoder({ 86: 120 * KB, 80: 110 * KB, 74: 105 * KB });
  assert.equal(await smallerWebp({ type: "image/jpeg", size: 100 * KB }, [86, 80, 74], encode), null);
});

test("formats the site can't store are always converted", async () => {
  const { encode } = fakeEncoder({ 86: 120 * KB });
  const out = await smallerWebp({ type: "image/heic", size: 100 * KB }, [86, 80, 74], encode);
  assert.equal(out?.quality, 86);
});

test("small PNGs: lossless wins for flat logos, lossy for painted art", async () => {
  const png = { type: "image/png", size: 100 * KB };
  assert.equal((await smallerWebp(png, [86], fakeEncoder({ lossless: 20 * KB, 86: 30 * KB }).encode))?.quality, "lossless");
  assert.equal((await smallerWebp(png, [86], fakeEncoder({ lossless: 80 * KB, 86: 15 * KB }).encode))?.quality, 86);

  const big = fakeEncoder({ lossless: 1, 86: 500 * KB });
  await smallerWebp({ type: "image/png", size: 5000 * KB }, [86], big.encode);
  assert.deepEqual(big.asked, [86], "big PNGs skip the slow lossless try");
});
