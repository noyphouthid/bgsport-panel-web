import { waitForSheetAssets } from "@/lib/production-sheet-export";
import { A5_JPEG, A5_RATIO, findA5LayoutWidth, fitOnA5, setJpegDpi } from "@/lib/quotation-image-format";

export { buildQuotationImageFileName } from "@/lib/quotation-image-format";

// Same width as the on-screen A5 preview, so short quotations look exactly like it.
const BASE_LAYOUT_WIDTH = 430;

// Renders the quotation as an A5 JPEG (1748 x 2480 px, 300 dpi). A copy of the preview is laid
// out off screen and widened until its content fits the A5 proportion, so long quotations
// reflow to fill the page rather than being shrunk with wide white margins.
export async function downloadQuotationJpeg(preview: HTMLElement, fileName: string) {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none;background:#ffffff;";
  // Copy the whole preview frame: the sheet inherits its font from it.
  const frame = preview.cloneNode(true) as HTMLElement;
  Object.assign(frame.style, { maxWidth: "none", aspectRatio: "auto", height: "auto", border: "0", margin: "0", boxSizing: "border-box" });
  host.appendChild(frame);
  document.body.appendChild(host);
  try {
    await waitForSheetAssets(frame);
    const sheet = frame.firstElementChild instanceof HTMLElement ? frame.firstElementChild : frame;
    const width = findA5LayoutWidth(BASE_LAYOUT_WIDTH, candidate => {
      frame.style.width = `${candidate}px`;
      return sheet.scrollHeight;
    });
    frame.style.width = `${width}px`;
    // The sheet stretches to the full A5 height, so the signature block sits at the page foot.
    const height = Math.max(Math.round(width * A5_RATIO), sheet.scrollHeight);
    frame.style.height = `${height}px`;

    const { toCanvas } = await import("html-to-image");
    const source = await toCanvas(frame, {
      cacheBust: true,
      backgroundColor: "#ffffff",
      pixelRatio: A5_JPEG.width / width,
      preferredFontFormat: "woff2",
      width,
      height,
    });
    const page = document.createElement("canvas");
    page.width = A5_JPEG.width;
    page.height = A5_JPEG.height;
    const context = page.getContext("2d");
    if (!context) throw new Error("ບຣາວເຊີນີ້ສ້າງຮູບບໍ່ໄດ້");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, page.width, page.height);
    context.imageSmoothingQuality = "high";
    const fit = fitOnA5(source.width, source.height);
    context.drawImage(source, fit.x, fit.y, fit.width, fit.height);
    const blob = await new Promise<Blob | null>(resolve => page.toBlob(resolve, "image/jpeg", 0.95));
    if (!blob) throw new Error("ສ້າງໄຟລ໌ JPG ບໍ່ສຳເລັດ");
    const bytes = setJpegDpi(new Uint8Array(await blob.arrayBuffer()), A5_JPEG.dpi);
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    host.remove();
  }
}
