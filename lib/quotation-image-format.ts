export function buildQuotationImageFileName(quoteNo: string, customerName = "") {
  const clean = (value: string) => value.trim().replace(/[\\/:*?"<>|\s]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  const parts = [clean(quoteNo), clean(customerName)].filter(Boolean);
  return `${parts.join("_") || "quotation"}.jpg`;
}

// A5 portrait (148 x 210 mm) at 300 dpi.
export const A5_JPEG = { width: 1748, height: 2480, dpi: 300 } as const;

// Size and position that fit a captured image inside the A5 page: scaled down
// (never up past the page width), centred horizontally, from the top.
export function fitOnA5(sourceWidth: number, sourceHeight: number) {
  const scale = Math.min(A5_JPEG.width / sourceWidth, A5_JPEG.height / sourceHeight);
  const width = Math.round(sourceWidth * scale), height = Math.round(sourceHeight * scale);
  return { x: Math.round((A5_JPEG.width - width) / 2), y: 0, width, height };
}

// Browsers write JPEGs without a print size. Setting the JFIF density makes the
// file print at exactly A5. Returns the bytes unchanged when there is no JFIF header.
export function setJpegDpi<T extends Uint8Array>(bytes: T, dpi: number): T {
  const isJfif = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[3] === 0xe0
    && String.fromCharCode(...bytes.slice(6, 11)) === "JFIF\0";
  if (!isJfif) return bytes;
  bytes[13] = 1; // density units: dots per inch
  bytes[14] = dpi >> 8; bytes[15] = dpi & 0xff;
  bytes[16] = dpi >> 8; bytes[17] = dpi & 0xff;
  return bytes;
}

export const A5_RATIO = 210 / 148;
// The narrowest layout width (from `base`, growing 4% a step) at which the sheet's
// natural height fits the A5 proportion, so the content fills the page width instead
// of shrinking into a narrow column. Stops at `maxScale` x base; fitOnA5 handles the rest.
export function findA5LayoutWidth(base: number, heightAt: (width: number) => number, maxScale = 2.5) {
  let width = base;
  while (heightAt(width) > width * A5_RATIO && width < base * maxScale) width = Math.min(Math.ceil(width * 1.04), Math.ceil(base * maxScale));
  return width;
}
