import { BarcodeFormat, DecodeHintType } from "@zxing/library";

export function getFactoryBarcodeHints() {
  return new Map<DecodeHintType, unknown>([
    // QR is included because the factory label's QR (a link carrying the bill
    // code) is much easier for a phone camera than its thin Code 128 barcode.
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.CODABAR]],
    [DecodeHintType.TRY_HARDER, true],
  ]);
}
