import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { MAX_BYTES } from "@/components/art/model";
import { MAX_SIDE, kindOfType, reencode, sniff } from "@/lib/art";

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("expected a value");
  return v;
}

// Tiny constructed images (ADR-0012); nothing is read from disk or the network.
async function gpsJpeg(w = 8, h = 4): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#c41e3a" } })
    .withExif({
      IFD0: { Make: "CameraMaker", Software: "secret-tool" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "0/1 7/1 0/1" },
    })
    .jpeg()
    .toBuffer();
}

describe("reencode", () => {
  it("drops EXIF and GPS data from a tagged JPEG", async () => {
    const input = await gpsJpeg();
    // The fixture really carries the tags.
    expect((await sharp(input).metadata()).exif).toBeDefined();
    expect(input.includes(Buffer.from("CameraMaker"))).toBe(true);
    const out = await reencode(input);
    expect(out).not.toBeNull();
    const meta = await sharp(must(out).bytes).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(must(out).bytes.includes(Buffer.from("CameraMaker"))).toBe(false);
    expect(must(out).bytes.includes(Buffer.from("GPS"))).toBe(false);
    expect([must(out).width, must(out).height]).toEqual([8, 4]);
  });

  it("drops bytes appended after the image data", async () => {
    const input = Buffer.concat([await gpsJpeg(), Buffer.from("TRAILING-SECRET-NOTE")]);
    const out = await reencode(input);
    expect(must(out).bytes.includes(Buffer.from("TRAILING-SECRET"))).toBe(false);
  });

  it("re-encodes PNG and WebP, keeping transparency", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } })
      .png()
      .toBuffer();
    const out = await reencode(png);
    expect((await sharp(must(out).bytes).metadata()).hasAlpha).toBe(true);
    const webp = await sharp(png).webp().toBuffer();
    expect(await reencode(webp)).not.toBeNull();
  });

  it("scales a large picture down to the side cap", async () => {
    const big = await sharp({ create: { width: MAX_SIDE + 200, height: 10, channels: 3, background: "#fff" } })
      .png()
      .toBuffer();
    const out = await reencode(big);
    expect(must(out).width).toBe(MAX_SIDE);
  });

  it("refuses a picture just over the pixel cap, though its file is tiny", async () => {
    // 6400 x 6400 = 40.96 MP, over the 40 MP cap; a flat image compresses to a few KB.
    const flat = await sharp({ create: { width: 6400, height: 6400, channels: 3, background: "#000" } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(flat.length).toBeLessThan(MAX_BYTES);
    expect(await reencode(flat)).toBeNull();
  });

  it("refuses text, a truncated image, and a picture that only claims a type", async () => {
    expect(await reencode(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(await reencode(Buffer.from("GIF89a" + "x".repeat(40)))).toBeNull();
    const truncated = (await gpsJpeg(64, 64)).subarray(0, 60);
    expect(await reencode(truncated)).toBeNull();
    // Right magic bytes, nothing behind them.
    expect(await reencode(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]))).toBeNull();
  });
});

describe("sniff and kindOfType", () => {
  it("reads the first bytes", async () => {
    expect(sniff(await gpsJpeg())).toBe("jpeg");
    expect(sniff(Buffer.from("not an image"))).toBeNull();
    expect(sniff(new Uint8Array(0))).toBeNull();
  });
  it("names the three accepted types only", () => {
    expect(kindOfType("image/png")).toBe("png");
    expect(kindOfType("image/JPEG; charset=x")).toBe("jpeg");
    expect(kindOfType("image/svg+xml")).toBeNull();
    expect(kindOfType("image/gif")).toBeNull();
    expect(kindOfType(null)).toBeNull();
  });
});
