"use client";

import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { ORDER_TYPES, matchOrderPrefix, type OrderPrefixFilter } from "@/lib/order-code";

export const PREFIXES = ORDER_TYPES;
export type PrefixFilter = OrderPrefixFilter;
export type MonthFilter = number | "ALL";

export const prefixOptions: PrefixFilter[] = ["ALL", ...PREFIXES, "OTHER"];
export type WorkflowStatusFilter = "all" | "in_progress" | "production_completed" | "shipment_completed" | "completed";

export function matchPrefix(orderCode: string, prefix: PrefixFilter) {
  return matchOrderPrefix(orderCode, prefix);
}

export function matchSelectedPrefixes(orderCode: string, prefixes: PrefixFilter[]) {
  if (prefixes.length === 0) return true;
  return prefixes.some((prefix) => matchPrefix(orderCode, prefix));
}

export function togglePrefix(prefixes: PrefixFilter[], nextPrefix: PrefixFilter) {
  return prefixes.includes(nextPrefix) ? prefixes.filter((item) => item !== nextPrefix) : [...prefixes, nextPrefix];
}

export function getWorkflowStatus(order: {
  status: "in_progress" | "completed";
  closed_at?: string | null;
  production_completed_at?: string | null;
  shipment_status?: "pending" | "shipped" | null;
  shipment_completed_at?: string | null;
}): Exclude<WorkflowStatusFilter, "all"> {
  const isClosed = order.status === "completed" || Boolean(order.closed_at);
  if (isClosed) return "completed";
  const isShipmentCompleted = order.shipment_status === "shipped" || Boolean(order.shipment_completed_at);
  if (isShipmentCompleted) return "shipment_completed";
  if (order.production_completed_at) return "production_completed";
  return "in_progress";
}

export function matchesWorkflowStatus(
  order: Parameters<typeof getWorkflowStatus>[0],
  filter: WorkflowStatusFilter
) {
  if (filter === "all") return true;
  return getWorkflowStatus(order) === filter;
}

export function getWorkflowStatusLabel(status: Exclude<WorkflowStatusFilter, "all">) {
  if (status === "in_progress") return "ກຳລັງຜະລິດ";
  if (status === "production_completed") return "ຜະລິດສຳເລັດ";
  if (status === "shipment_completed") return "ຈັດສົ່ງສຳເລັດ";
  return "ສຳເລັດແລ້ວ";
}

export type ReportDocumentParams = {
  title: string;
  subtitle?: string;
  summary: Array<{ label: string; value: string }>;
  headers: string[];
  rows: string[][];
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildReportBodyHtml(params: ReportDocumentParams) {
  const summaryHtml = params.summary
    .map(
      (item) =>
        `<div class="card"><div class="label">${escapeHtml(item.label)}</div><div class="value">${escapeHtml(item.value)}</div></div>`
    )
    .join("");

  const headerHtml = params.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("");
  const bodyHtml = params.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("");

  return `
    <div class="report-root">
      <h1>${escapeHtml(params.title)}</h1>
      <p>${escapeHtml(params.subtitle || "")}</p>
      <div class="summary">${summaryHtml}</div>
      <table>
        <thead><tr>${headerHtml}</tr></thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    </div>
  `;
}

function buildReportDocumentHtml(params: ReportDocumentParams) {
  const bodyHtml = buildReportBodyHtml(params);

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(params.title)}</title>
    <style>
      html, body { margin: 0; padding: 0; background: #ffffff; color: #0f172a; }
      body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #0f172a; }
      .report-root { width: 100%; }
      h1 { margin: 0 0 6px; font-size: 28px; line-height: 1.2; }
      p { margin: 0 0 16px; color: #475569; font-size: 13px; line-height: 1.5; }
      .summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
      .card { border: 1px solid #e2e8f0; border-radius: 14px; padding: 12px; }
      .label { font-size: 12px; font-weight: 700; text-transform: uppercase; color: #64748b; }
      .value { margin-top: 8px; font-size: 22px; font-weight: 800; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #e2e8f0; padding: 10px; text-align: left; font-size: 12px; vertical-align: top; word-break: break-word; }
      th { background: #f8fafc; font-weight: 800; }
      @page { size: A4 portrait; margin: 12mm; }
      @media print { body { padding: 0; } }
    </style>
  </head>
  <body>
    ${bodyHtml}
    <script>
      window.addEventListener("load", () => {
        window.setTimeout(() => {
          window.focus();
          window.print();
        }, 250);
      });
    </script>
  </body>
</html>`;
}

export function openReportPrintWindow(params: ReportDocumentParams) {
  const html = buildReportDocumentHtml(params);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const popup = window.open(url, "_blank", "width=1200,height=900");

  if (!popup) {
    URL.revokeObjectURL(url);
    return false;
  }

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);

  return true;
}

function buildPdfExportClone(element: HTMLElement) {
  const wrapper = document.createElement("div");
  wrapper.style.position = "fixed";
  wrapper.style.left = "-100000px";
  wrapper.style.top = "0";
  wrapper.style.width = `${element.scrollWidth || element.offsetWidth || 1200}px`;
  wrapper.style.padding = "24px";
  wrapper.style.background = "#ffffff";
  wrapper.style.zIndex = "-1";
  wrapper.style.pointerEvents = "none";

  const clone = element.cloneNode(true) as HTMLElement;
  clone.style.width = "100%";
  clone.style.background = "#ffffff";
  clone.style.color = "#0f172a";

  clone.querySelectorAll("svg").forEach((node) => node.remove());
  clone.querySelectorAll("button").forEach((node) => {
    node.setAttribute("data-html2canvas-ignore", "true");
  });

  const allNodes = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))];
  allNodes.forEach((node) => {
    node.style.setProperty("color", "#0f172a", "important");
    node.style.setProperty("border-color", "#cbd5e1", "important");
    node.style.setProperty("box-shadow", "none", "important");
    node.style.setProperty("text-shadow", "none", "important");
    node.style.setProperty("filter", "none", "important");
    node.style.setProperty("backdrop-filter", "none", "important");
    node.style.setProperty("background-image", "none", "important");

    const tagName = node.tagName.toLowerCase();
    if (["div", "section", "article", "aside", "main", "table", "thead", "tbody", "tr", "td", "th"].includes(tagName)) {
      node.style.setProperty("background-color", "#ffffff", "important");
    }

    if (tagName === "th") {
      node.style.setProperty("background-color", "#f8fafc", "important");
    }

    if (["input", "select", "textarea"].includes(tagName)) {
      node.style.setProperty("background-color", "#ffffff", "important");
    }
  });

  const style = document.createElement("style");
  style.textContent = `
    *, *::before, *::after {
      color: #0f172a !important;
      border-color: #cbd5e1 !important;
      box-shadow: none !important;
      text-shadow: none !important;
      filter: none !important;
      backdrop-filter: none !important;
      background-image: none !important;
    }
    body, div, section, article, aside, main, table, thead, tbody, tr, td, th {
      background-color: #ffffff !important;
    }
    th {
      background-color: #f8fafc !important;
    }
    svg {
      display: none !important;
    }
  `;
  wrapper.appendChild(style);
  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);
  return { wrapper, clone };
}

export async function exportReportElementAsPdf(element: HTMLElement, fileName: string) {
  const { wrapper, clone } = buildPdfExportClone(element);

  try {
    const canvas = await html2canvas(clone, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false,
    });

    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF("p", "mm", "a4");
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = 0;
    pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 0) {
      position = heightLeft - imgHeight;
      pdf.addPage();
      pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    pdf.save(fileName);
  } finally {
    wrapper.remove();
  }
}

const PDF_SURFACE_CLASS = "report-pdf-surface";

// Styles scoped to the off-screen PDF surface. Every colour is set explicitly in hex so
// html2canvas never meets the app's oklch theme colours, and so Tailwind's preflight
// (which strips table borders) does not leak into the export.
const PDF_SURFACE_STYLE = `
  .${PDF_SURFACE_CLASS}, .${PDF_SURFACE_CLASS} * {
    box-sizing: border-box !important;
    color: #0f172a !important;
    border-color: #cbd5e1 !important;
    outline-color: #cbd5e1 !important;
    text-decoration-color: #0f172a !important;
    box-shadow: none !important;
    text-shadow: none !important;
    background-image: none !important;
  }
  .${PDF_SURFACE_CLASS} {
    position: fixed !important; left: -100000px !important; top: 0 !important;
    z-index: -1 !important; pointer-events: none !important;
    background-color: #ffffff !important; padding: 0 !important; margin: 0 !important;
    font-family: var(--font-sans, "Noto Sans Lao", "Phetsarath OT", Arial, sans-serif) !important;
  }
  .${PDF_SURFACE_CLASS} .report-root { width: 100%; background-color: #ffffff !important; }
  .${PDF_SURFACE_CLASS} h1 { margin: 0 0 6px; font-size: 26px; line-height: 1.35; font-weight: 800; }
  .${PDF_SURFACE_CLASS} p { margin: 0 0 14px; color: #475569 !important; font-size: 13px; line-height: 1.6; }
  .${PDF_SURFACE_CLASS} .summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
  .${PDF_SURFACE_CLASS} .card { border: 1px solid #e2e8f0 !important; border-radius: 12px; padding: 10px 12px; background-color: #f8fafc !important; }
  .${PDF_SURFACE_CLASS} .label { font-size: 12px; font-weight: 700; color: #64748b !important; line-height: 1.5; }
  .${PDF_SURFACE_CLASS} .value { margin-top: 4px; font-size: 20px; font-weight: 800; line-height: 1.4; }
  .${PDF_SURFACE_CLASS} table { width: 100%; border-collapse: collapse; table-layout: auto; background-color: #ffffff !important; }
  .${PDF_SURFACE_CLASS} th, .${PDF_SURFACE_CLASS} td {
    border: 1px solid #cbd5e1 !important; padding: 7px 8px; text-align: left;
    font-size: 12px; line-height: 1.55; vertical-align: top; word-break: break-word;
    background-color: #ffffff !important;
  }
  .${PDF_SURFACE_CLASS} th { background-color: #f1f5f9 !important; font-weight: 800; }
  .${PDF_SURFACE_CLASS} tbody tr:nth-child(even) td { background-color: #f8fafc !important; }
`;

type PdfOrientation = "portrait" | "landscape";

function createPdfSurface(widthPx: number) {
  const style = document.createElement("style");
  style.textContent = PDF_SURFACE_STYLE;
  const surface = document.createElement("div");
  surface.className = PDF_SURFACE_CLASS;
  surface.style.width = `${widthPx}px`;
  document.head.appendChild(style);
  document.body.appendChild(surface);
  return {
    surface,
    remove: () => {
      surface.remove();
      style.remove();
    },
  };
}

function buildTableHtml(headers: string[], rows: string[][]) {
  const headerHtml = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("");
  const bodyHtml = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(String(cell ?? ""))}</td>`).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
}

function buildHeaderBlockHtml(params: ReportDocumentParams) {
  const summaryHtml = params.summary
    .map(
      (item) =>
        `<div class="card"><div class="label">${escapeHtml(item.label)}</div><div class="value">${escapeHtml(item.value)}</div></div>`
    )
    .join("");
  return `
    <h1>${escapeHtml(params.title)}</h1>
    ${params.subtitle ? `<p>${escapeHtml(params.subtitle)}</p>` : ""}
    ${summaryHtml ? `<div class="summary">${summaryHtml}</div>` : ""}
  `;
}

/**
 * Renders the report into a PDF one page at a time. Rendering the whole report as a single
 * canvas silently fails once it passes the browser's canvas size limit (a few hundred rows),
 * which left the PDF blank or cut off; it also sliced rows in half at page breaks.
 * Here rows are measured, split into pages that fit, and each page (with the table header
 * repeated) is drawn on its own canvas.
 */
export async function exportReportDocumentAsPdf(
  params: ReportDocumentParams,
  fileName: string,
  options: { orientation?: PdfOrientation } = {}
) {
  const orientation: PdfOrientation = options.orientation ?? (params.headers.length > 7 ? "landscape" : "portrait");
  const pdf = new jsPDF(orientation === "landscape" ? "l" : "p", "mm", "a4");
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const footerSpace = 6;
  const contentWidthMm = pageWidth - margin * 2;
  const contentHeightMm = pageHeight - margin * 2 - footerSpace;

  const surfaceWidthPx = orientation === "landscape" ? 1400 : 1000;
  const pxPerMm = surfaceWidthPx / contentWidthMm;
  const pageCapacityPx = Math.floor(contentHeightMm * pxPerMm);

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const { surface, remove } = createPdfSurface(surfaceWidthPx);

  try {
    // 1) Measure the header block, the table header row and every body row in one layout pass.
    surface.innerHTML = `<div class="report-root">${buildHeaderBlockHtml(params)}${buildTableHtml(params.headers, params.rows)}</div>`;
    const root = surface.firstElementChild as HTMLElement;
    const table = root.querySelector("table") as HTMLTableElement;
    const headerBlockPx = table.offsetTop - root.offsetTop;
    const theadPx = table.tHead?.offsetHeight ?? 0;
    const rowHeights = Array.from(table.tBodies[0]?.rows ?? []).map((row) => row.offsetHeight);

    // 2) Group rows into pages that fit the printable height.
    const pages: Array<{ start: number; end: number; withHeader: boolean }> = [];
    let start = 0;
    let used = headerBlockPx + theadPx;
    let withHeader = true;
    for (let i = 0; i < rowHeights.length; i += 1) {
      const fitsOnFreshPage = rowHeights[i] + theadPx <= pageCapacityPx;
      if (used + rowHeights[i] > pageCapacityPx && i > start && fitsOnFreshPage) {
        pages.push({ start, end: i, withHeader });
        start = i;
        withHeader = false;
        used = theadPx;
      }
      used += rowHeights[i];
    }
    pages.push({ start, end: rowHeights.length, withHeader });

    // 3) Draw each page on its own canvas.
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      const page = pages[pageIndex];
      surface.innerHTML = `<div class="report-root">${page.withHeader ? buildHeaderBlockHtml(params) : ""}${buildTableHtml(
        params.headers,
        params.rows.slice(page.start, page.end)
      )}</div>`;

      const canvas = await html2canvas(surface, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        width: surfaceWidthPx,
        height: surface.scrollHeight,
        windowWidth: surfaceWidthPx,
        windowHeight: surface.scrollHeight,
      });

      if (pageIndex > 0) pdf.addPage();
      const imgHeightMm = Math.min((canvas.height * contentWidthMm) / canvas.width, contentHeightMm);
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", margin, margin, contentWidthMm, imgHeightMm);

      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`${pageIndex + 1} / ${pages.length}`, pageWidth - margin, pageHeight - margin / 2, { align: "right" });
    }

    pdf.save(fileName);
  } finally {
    remove();
  }
}

export function monthRange(year: number, month: number) {
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0)).toISOString();
  const endExclusive = new Date(Date.UTC(year, month, 1, 0, 0, 0)).toISOString();
  return { start, endExclusive };
}

export function periodRange(year: number, month: MonthFilter) {
  if (month === "ALL") {
    const start = new Date(Date.UTC(year, 0, 1, 0, 0, 0)).toISOString();
    const endExclusive = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0)).toISOString();
    return { start, endExclusive };
  }
  return monthRange(year, month);
}

export function toDateOnly(input: string | null) {
  if (!input) return "";
  return new Date(input).toISOString().slice(0, 10);
}

export function buildMonthOptions() {
  return [
    { value: "ALL" as const, label: "ALL MONTHS" },
    ...Array.from({ length: 12 }, (_, i) => ({
      value: i + 1,
      label: String(i + 1).padStart(2, "0"),
    })),
  ];
}

export function buildYearOptions(back = 4, forward = 1) {
  const now = new Date().getFullYear();
  const out: number[] = [];
  for (let y = now - back; y <= now + forward; y += 1) out.push(y);
  return out;
}
