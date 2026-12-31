import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import bgSportLogo from "@/app/BGSPORTLOGO.png";
import { yearToDate, type PayLine, type PaySlip } from "@/lib/pay-slips";
import { setJpegDpi } from "@/lib/quotation-image-format";
import { Payslip, PAYSLIP_HEIGHT, PAYSLIP_WIDTH } from "./_payslip";

export type PayslipFormat = "jpg" | "pdf";
export type PayslipRow = { slip: PaySlip; line: PayLine };

// A5 landscape, 210 x 148 mm at 300 dpi.
const DPI = 300, IMAGE_WIDTH = 2480, IMAGE_HEIGHT = 1748;
// The page's own reset does not reach inside the image; inline styles on the slip still win.
const RESET = "*{box-sizing:border-box;margin:0;padding:0;border:0 solid}";

async function dataUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("ໂຫຼດໂລໂກ້ ຫຼື ຟອນໃບຈ່າຍບໍ່ສຳເລັດ");
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("ອ່ານໂລໂກ້ ຫຼື ຟອນໃບຈ່າຍບໍ່ສຳເລັດ"));
    reader.readAsDataURL(blob);
  });
}

// The site's own @font-face rules for these families, with the font files embedded.
async function embedFonts(fontFamily: string) {
  const families = new Set(fontFamily.split(",").map((name) => name.trim().replace(/["']/g, "")));
  const faces: Promise<string>[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    // Stylesheets from another origin, such as a browser extension's, may not be read. The slip never needs them.
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule) || !families.has(rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim())) continue;
      faces.push((async () => {
        // "swap" would draw the fallback font first.
        let css = rule.cssText.replace(/font-display:\s*swap/g, "font-display: block");
        for (const [match, , url] of css.matchAll(/url\((["']?)(.*?)\1\)/g)) {
          if (!url.startsWith("data:")) css = css.replace(match, `url("${await dataUrl(new URL(url, sheet.href ?? document.baseURI).href)}")`);
        }
        return css;
      })());
    }
  }
  return (await Promise.all(faces)).join("\n");
}

// The slip is laid out inside an SVG from its own markup, so it matches the slip on screen.
async function renderJpeg(article: Element, css: string, fontFamily: string) {
  const frame = document.createElement("div");
  frame.style.fontFamily = fontFamily;
  const style = document.createElement("style");
  style.textContent = css;
  frame.append(style, article.cloneNode(true));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${IMAGE_WIDTH}" height="${IMAGE_HEIGHT}" viewBox="0 0 ${PAYSLIP_WIDTH} ${PAYSLIP_HEIGHT}" preserveAspectRatio="none"><foreignObject width="${PAYSLIP_WIDTH}" height="${PAYSLIP_HEIGHT}">${new XMLSerializer().serializeToString(frame)}</foreignObject></svg>`;
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("ບຣາວເຊີນີ້ສ້າງຮູບບໍ່ໄດ້");
  // Safari leaves embedded images and fonts out of the first drawing.
  const draws = /^((?!chrome|android).)*safari/i.test(navigator.userAgent) ? 2 : 1;
  for (let draw = 0; draw < draws; draw += 1) {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    context.fillStyle = "#fff";
    context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    context.drawImage(image, 0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
  if (!blob) throw new Error("ສ້າງໄຟລ໌ໃບຈ່າຍບໍ່ສຳເລັດ");
  return setJpegDpi(new Uint8Array(await blob.arrayBuffer()), DPI);
}

async function wrapInPdf(jpeg: Uint8Array) {
  const { default: jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a5" });
  pdf.addImage(jpeg, "JPEG", 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
  return new Uint8Array(pdf.output("arraybuffer"));
}

function fileName({ slip, line }: PayslipRow, format: PayslipFormat, used: Set<string>) {
  const base = [slip.old ? slip.month_key : slip.pr_no, line.employee_code, line.full_name]
    .map((part) => part.trim().replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^[-.]+|[-.]+$/g, "")).filter(Boolean).join("_") || "payslip";
  let name = `${base}.${format}`;
  // Windows and macOS treat names that differ only in case as one file.
  for (let copy = 2; used.has(name.toLowerCase()); copy += 1) name = `${base}-${copy}.${format}`;
  used.add(name.toLowerCase());
  return name;
}

function save(bytes: Uint8Array, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One file per employee. Several arrive in one ZIP, because browsers block bursts of downloads. */
export async function downloadPayslips(rows: readonly PayslipRow[], slips: readonly PaySlip[], format: PayslipFormat, zipName: string, onProgress: (done: number) => void) {
  if (!rows.length) return;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none";
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    const fontFamily = getComputedStyle(host).fontFamily;
    const [fonts, logo] = await Promise.all([embedFonts(fontFamily), dataUrl(bgSportLogo.src)]);
    const css = `${fonts}\n${RESET}`;
    const files: Record<string, Uint8Array> = {};
    const used = new Set<string>();
    for (const [index, row] of rows.entries()) {
      const { slip, line } = row;
      flushSync(() => root.render(<Payslip slip={slip} line={line} year={yearToDate(slips, line, slip.month_key)} logoSrc={logo} />));
      const jpeg = await renderJpeg(host.firstElementChild!, css, fontFamily);
      files[fileName(row, format, used)] = format === "pdf" ? await wrapInPdf(jpeg) : jpeg;
      onProgress(index + 1);
    }
    const [[name, bytes], ...more] = Object.entries(files);
    if (!more.length) return save(bytes, format === "pdf" ? "application/pdf" : "image/jpeg", name);
    const { zipSync } = await import("fflate");
    // JPEG data does not compress further, so it is stored as is.
    save(zipSync(files, { level: 0 }), "application/zip", zipName);
  } finally {
    root.unmount();
    host.remove();
  }
}
