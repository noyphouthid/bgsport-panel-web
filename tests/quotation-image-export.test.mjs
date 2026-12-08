import assert from "node:assert/strict";
import test from "node:test";
import { A5_JPEG, buildQuotationImageFileName, fitOnA5, setJpegDpi } from "../lib/quotation-image-format.ts";

test("quotation image names use the quote number and customer, safe for any OS", () => {
  assert.equal(buildQuotationImageFileName("QT-2612-001", "ທີມ ນາໄຊ FC"), "QT-2612-001_ທີມ-ນາໄຊ-FC.jpg");
  assert.equal(buildQuotationImageFileName("QT/01", ""), "QT-01.jpg");
  assert.equal(buildQuotationImageFileName("", "  "), "quotation.jpg");
});

test("the image is A5 at 300 dpi and long quotations shrink to fit", () => {
  assert.deepEqual(A5_JPEG, { width: 1748, height: 2480, dpi: 300 });
  assert.deepEqual(fitOnA5(1748, 2480), { x: 0, y: 0, width: 1748, height: 2480 });
  assert.deepEqual(fitOnA5(1748, 1200), { x: 0, y: 0, width: 1748, height: 1200 });
  const tall = fitOnA5(1748, 4960);
  assert.equal(tall.height, 2480); assert.equal(tall.width, 874); assert.equal(tall.x, 437);
});

test("JFIF density is set to 300 dpi; other data is left alone", () => {
  const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const out = setJpegDpi(jfif, 300);
  assert.deepEqual([...out.slice(13, 18)], [1, 0x01, 0x2c, 0x01, 0x2c]);
  const other = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([...setJpegDpi(other.slice(), 300)], [...other]);
});

test("long quotations widen their layout until they fit A5 instead of shrinking", async () => {
  const { findA5LayoutWidth, A5_RATIO } = await import("../lib/quotation-image-format.ts");
  // Short content already fits at the base width.
  assert.equal(findA5LayoutWidth(430, () => 500), 430);
  // Content whose height shrinks as it gets wider (fixed area of text).
  const area = 430 * 900;
  const width = findA5LayoutWidth(430, w => area / w);
  assert.ok(area / width <= width * A5_RATIO, "fits A5");
  assert.ok(area / (width / 1.04) > (width / 1.04) * A5_RATIO, "and is the narrowest such step");
  // Content that never fits stops at the cap.
  assert.equal(findA5LayoutWidth(430, () => 100000), Math.ceil(430 * 2.5));
});
