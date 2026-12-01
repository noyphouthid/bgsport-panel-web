"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, Images, Loader2, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { supabase } from "@/lib/supabase";
import { canAccessPath, type AppRole } from "@/lib/access-control";
import { canViewFactoryDepositOrder, canViewAllFactoryDepositOrders, FACTORY_DEPOSIT_ORDER_STATUS_LABELS, FACTORY_DEPOSIT_ORDER_STATUS_STYLES, type FactoryDepositOrderStatus } from "@/lib/factory-deposit-orders";
import {
  buildDepositAssetExportName, EMPTY_DEPOSIT_ASSET_FILTERS, extractDepositAssets,
  filterDepositAssets, getDepositAssetCategoryOptions, UNSPECIFIED_WORK_CATEGORY,
  type DepositAsset, type DepositAssetFilters, type DepositAssetOrder,
} from "@/lib/factory-deposit-assets";
import { fetchAllReportRows } from "@/lib/report-query";
import { getOrderWorkCategoryLabel } from "@/lib/order-work-category";
import type { UserPermissionSettings } from "@/lib/user-permissions";

type Viewer = { id: string; role: AppRole; permission_settings?: UserPermissionSettings | null };
type CategoryOption = { code: string; label: string };
const PAGE_SIZE = 24;
const FIELD_CLASS = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 outline-none focus:ring-2 focus:ring-sky-500";
const BUTTON_CLASS = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function fetchImage(asset: DepositAsset) {
  try {
    const response = await fetch(asset.url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.blob();
  } catch {
    throw new Error(`ດາວໂຫລດຮູບ ${asset.order.deposit_no}: ${asset.fileName} ບໍ່ສຳເລັດ. ກະລຸນາລອງໃໝ່`);
  }
}

export default function FactoryDepositAssetsPage() {
  const [orders, setOrders] = useState<DepositAssetOrder[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<DepositAssetFilters>({ ...EMPTY_DEPOSIT_ASSET_FILTERS });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [exportingExcel, setExportingExcel] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    setOrders([]);
    setSelected(new Set());
    try {
      const { data: session, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session.session?.user.id) throw new Error("ກະລຸນາເຂົ້າລະບົບໃໝ່");
      const { data: profile, error: profileError } = await supabase.from("users")
        .select("id,role,permission_settings").eq("auth_user_id", session.session.user.id).maybeSingle();
      if (profileError) throw profileError;
      const currentViewer = profile as Viewer | null;
      if (!currentViewer || !canAccessPath("/factory-deposit-orders/assets", currentViewer.role, currentViewer.permission_settings)) {
        throw new Error("ທ່ານບໍ່ມີສິດເຂົ້າເບິ່ງຄັງຮູບນີ້");
      }

      const [deposits, categoryResult] = await Promise.all([
        fetchAllReportRows<DepositAssetOrder>((from, to) => {
          let query = supabase.from("factory_deposit_orders")
            .select("id,deposit_no,deposit_date,order_code,status,customer_name,customer_phone,team_name,production_priority,work_category,work_category_label,production_items,pants_items,created_by_user_id,agent_user_id")
            .order("deposit_date", { ascending: false }).order("id", { ascending: false });
          // Match the deposit workspace's ownership and internal/agent boundary.
          if (currentViewer.role === "agent") query = query.eq("agent_user_id", currentViewer.id);
          else {
            query = query.is("agent_user_id", null);
            if (!canViewAllFactoryDepositOrders(currentViewer.role)) query = query.eq("created_by_user_id", currentViewer.id);
          }
          return query.range(from, to);
        }),
        supabase.from("internal_work_categories").select("code,label").order("sort_order").order("code"),
      ]);
      if (deposits.error) throw deposits.error;
      if (categoryResult.error) throw categoryResult.error;
      if (version !== loadVersion.current) return;
      setOrders((deposits.data ?? []).filter(order => canViewFactoryDepositOrder(order, currentViewer.role, currentViewer.id)));
      setCategories((categoryResult.data ?? []) as CategoryOption[]);
      setViewer(currentViewer);
    } catch (failure) {
      if (version !== loadVersion.current) return;
      setError(failure && typeof failure === "object" && "message" in failure ? String(failure.message) : "ໂຫຼດຄັງຮູບບໍ່ສຳເລັດ");
      setOrders([]);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { loadVersion.current += 1; };
  }, [load]);

  const categoryOptions = useMemo(() => getDepositAssetCategoryOptions(orders, categories), [orders, categories]);
  const assets = useMemo(() => extractDepositAssets(orders, path =>
    supabase.storage.from("factory-production-mockups").getPublicUrl(path).data.publicUrl), [orders]);
  const gallery = useMemo(() => filterDepositAssets(assets, filters, categoryOptions), [assets, filters, categoryOptions]);
  const selectedAssets = useMemo(() => gallery.filter(asset => selected.has(asset.id)), [gallery, selected]);
  const exportAssets = selectedAssets.length ? selectedAssets : gallery;
  const pageCount = Math.max(1, Math.ceil(gallery.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageAssets = gallery.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const years = useMemo(() => Array.from(new Set(orders.map(order => Number(order.deposit_date?.slice(0, 4))).filter(Boolean))).sort((a, b) => b - a), [orders]);
  const summary = useMemo(() => ({
    orders: new Set(gallery.map(asset => asset.order.id)).size,
    urgent: gallery.filter(asset => asset.order.production_priority === "urgent").length,
    categories: new Set(gallery.map(asset => asset.category)).size,
  }), [gallery]);
  const busy = exporting || exportingExcel || Boolean(downloading);

  function updateFilter<K extends keyof DepositAssetFilters>(key: K, value: DepositAssetFilters[K]) {
    setFilters(previous => ({ ...previous, [key]: value }));
    setSelected(new Set());
    setPage(1);
  }

  async function exportImages() {
    if (busy || !exportAssets.length || loading || error) return;
    setExporting(true);
    setProgress(`ກຳລັງກຽມຮູບ 0/${exportAssets.length}`);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      for (const [index, asset] of exportAssets.entries()) {
        const image = await fetchImage(asset);
        const category = asset.category === UNSPECIFIED_WORK_CATEGORY ? "unspecified" : asset.category;
        zip.file(`${category}/${asset.product}/${buildDepositAssetExportName(asset)}`, await image.arrayBuffer());
        setProgress(`ກຳລັງກຽມຮູບ ${index + 1}/${exportAssets.length}`);
      }
      setProgress("ກຳລັງສ້າງ ZIP...");
      const archive = await zip.generateAsync({ type: "blob", compression: "STORE" });
      downloadBlob(archive, `factory-deposit-images-${filters.category === "ALL" ? "all" : filters.category}-${new Date().toISOString().slice(0, 10)}.zip`);
      toast.success(`ດາວໂຫລດ ZIP ສຳເລັດ (${exportAssets.length} ຮູບ)`);
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : "ບໍ່ສາມາດສ້າງ ZIP ໄດ້");
    } finally {
      setExporting(false);
      setProgress("");
    }
  }

  async function exportExcel() {
    if (busy || !exportAssets.length || loading || error) return;
    setExportingExcel(true);
    try {
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.json_to_sheet(exportAssets.map((asset, index) => ({
        no: index + 1, deposit_no: asset.order.deposit_no, order_code: asset.order.order_code || "",
        deposit_date: asset.order.deposit_date, customer_name: asset.order.customer_name,
        work_category: asset.order.work_category || "", work_category_label: getOrderWorkCategoryLabel(asset.order.work_category, categoryOptions),
        product: asset.product, priority: asset.order.production_priority, status: asset.order.status,
        file_name: asset.fileName, export_file_name: buildDepositAssetExportName(asset), image_url: asset.url,
      })));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "Deposit Images");
      XLSX.writeFile(book, "factory-deposit-images.xlsx");
      toast.success("Export Excel ສຳເລັດ");
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : "Export Excel ບໍ່ສຳເລັດ");
    } finally {
      setExportingExcel(false);
    }
  }

  async function downloadImage(asset: DepositAsset) {
    if (busy) return;
    setDownloading(asset.id);
    try {
      downloadBlob(await fetchImage(asset), buildDepositAssetExportName(asset));
      toast.success("ດາວໂຫລດຮູບສຳເລັດ");
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : "ດາວໂຫລດຮູບບໍ່ສຳເລັດ");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="text-sm font-black uppercase tracking-widest text-sky-600">Production Deposit Gallery</div>
          <h1 className="mt-1 text-3xl font-black text-slate-900">Export ຮູບຈາກໃບມັດຈຳສັ່ງຜະລິດ</h1>
          <p className="mt-2 text-sm font-medium text-slate-500">ລວມຮູບ mockup ເສື້ອ ແລະ ໂສ້ງ ພ້ອມຕົວກອງປະເພດງານ ແລະ ດາວໂຫລດຕາມລາຍການທີ່ເລືອກ.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportImages()} disabled={loading || busy || Boolean(error) || !gallery.length} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-black text-white transition hover:bg-slate-800 disabled:opacity-50">
            {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {exporting ? progress : selectedAssets.length ? `ດາວໂຫລດທີ່ເລືອກ (${selectedAssets.length}) .zip` : "ດາວໂຫລດຕາມຕົວກອງ (.zip)"}
          </button>
          <button type="button" onClick={() => void exportExcel()} disabled={loading || busy || Boolean(error) || !gallery.length} className={BUTTON_CLASS}>
            {exportingExcel ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />} Export Excel
          </button>
          <button type="button" onClick={() => void load()} disabled={loading || busy} className={BUTTON_CLASS}><RefreshCw size={16} className={loading ? "animate-spin" : ""} />ດຶງຂໍ້ມູນໃໝ່</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link href="/factory-deposit-orders" className={BUTTON_CLASS}>ລາຍການໃບມັດຈຳສັ່ງຜະລິດ</Link>
        <Link href="/factory-deposit-orders/assets" aria-current="page" className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-black text-white"><Images size={16} />Export ຮູບ</Link>
      </div>

      {error ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</div> : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["ຮູບທັງໝົດ", gallery.length], ["ໃບມັດຈຳທີ່ມີຮູບ", summary.orders],
          ["ຮູບງານດ່ວນ", summary.urgent], ["ປະເພດງານ", summary.categories],
        ].map(([label, value]) => <div key={label} className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm"><div className="text-sm font-bold text-slate-500">{label}</div><div className="mt-2 text-3xl font-black text-slate-900">{value.toLocaleString()}</div></div>)}
      </div>

      <fieldset disabled={busy || loading} className="min-w-0 rounded-3xl border border-slate-100 bg-white p-5 shadow-sm disabled:opacity-60">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ປະເພດງານ</span><select aria-label="ປະເພດງານ" value={filters.category} onChange={event => updateFilter("category", event.target.value)} className={FIELD_CLASS}>
            <option value="ALL">ທຸກປະເພດງານ</option>
            {categoryOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            <option value={UNSPECIFIED_WORK_CATEGORY}>ຍັງບໍ່ລະບຸປະເພດງານ</option>
          </select></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ສິນຄ້າ</span><select aria-label="ສິນຄ້າ" value={filters.product} onChange={event => updateFilter("product", event.target.value as DepositAssetFilters["product"])} className={FIELD_CLASS}><option value="ALL">ເສື້ອ ແລະ ໂສ້ງ</option><option value="shirt">ເສື້ອ</option><option value="pants">ໂສ້ງ</option></select></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ຄວາມດ່ວນ</span><select aria-label="ຄວາມດ່ວນ" value={filters.priority} onChange={event => updateFilter("priority", event.target.value as DepositAssetFilters["priority"])} className={FIELD_CLASS}><option value="ALL">ທຸກຮູບແບບວຽກ</option><option value="urgent">ງານດ່ວນ</option><option value="normal">ງານປົກກະຕິ</option></select></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ສະຖານະໃບມັດຈຳ</span><select aria-label="ສະຖານະໃບມັດຈຳ" value={filters.status} onChange={event => updateFilter("status", event.target.value as DepositAssetFilters["status"])} className={FIELD_CLASS}><option value="ALL">ທຸກສະຖານະ</option>{Object.entries(FACTORY_DEPOSIT_ORDER_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ເດືອນໃບມັດຈຳ</span><select aria-label="ເດືອນໃບມັດຈຳ" value={filters.month} onChange={event => updateFilter("month", event.target.value === "ALL" ? "ALL" : Number(event.target.value))} className={FIELD_CLASS}><option value="ALL">ທຸກເດືອນ</option>{Array.from({ length: 12 }, (_, index) => <option key={index} value={index + 1}>ເດືອນ {index + 1}</option>)}</select></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ປີໃບມັດຈຳ</span><select aria-label="ປີໃບມັດຈຳ" value={filters.year} onChange={event => updateFilter("year", event.target.value === "ALL" ? "ALL" : Number(event.target.value))} className={FIELD_CLASS}><option value="ALL">ທຸກປີ</option>{years.map(year => <option key={year} value={year}>ປີ {year}</option>)}</select></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ໃບມັດຈຳຈາກວັນທີ</span><input aria-label="ໃບມັດຈຳຈາກວັນທີ" type="date" value={filters.dateFrom} max={filters.dateTo || undefined} onChange={event => updateFilter("dateFrom", event.target.value)} className={FIELD_CLASS} /></label>
          <label className="space-y-1 text-sm font-bold text-slate-600"><span>ໃບມັດຈຳເຖິງວັນທີ</span><input aria-label="ໃບມັດຈຳເຖິງວັນທີ" type="date" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={event => updateFilter("dateTo", event.target.value)} className={FIELD_CLASS} /></label>
        </div>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input aria-label="ຄົ້ນຫາຮູບ" value={filters.query} onChange={event => updateFilter("query", event.target.value)} placeholder="ຄົ້ນຫາເລກໃບມັດຈຳ / ລະຫັດອໍເດີ / ລູກຄ້າ / ຊື່ໄຟລ໌" className={FIELD_CLASS} />
          <button type="button" onClick={() => { setFilters({ ...EMPTY_DEPOSIT_ASSET_FILTERS }); setSelected(new Set()); setPage(1); }} className={`${BUTTON_CLASS} shrink-0`}>ລ້າງຕົວກອງ</button>
        </div>
        <p className="mt-3 text-sm text-slate-500">ວັນທີ ເດືອນ ແລະ ປີ ອີງຕາມວັນທີໃບມັດຈຳ. ZIP ແຍກໂຟນເດີຕາມປະເພດງານ ແລະ ເສື້ອ/ໂສ້ງ.</p>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-700">
        <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={gallery.length > 0 && selectedAssets.length === gallery.length} ref={input => { if (input) input.indeterminate = selectedAssets.length > 0 && selectedAssets.length < gallery.length; }} disabled={loading || busy || !gallery.length} onChange={event => setSelected(event.target.checked ? new Set(gallery.map(asset => asset.id)) : new Set())} className="h-4 w-4 accent-sky-600" />ເລືອກທຸກຮູບຕາມຕົວກອງ</label>
        <div role="status" aria-live="polite">Export {exportAssets.length.toLocaleString()} ໄຟລ໌ {selectedAssets.length ? "(ທີ່ເລືອກ)" : "(ຕາມຕົວກອງ)"}</div>
      </div>

      {loading ? <div role="status" className="flex min-h-72 items-center justify-center gap-2 rounded-3xl bg-white text-sm font-bold text-slate-500"><Loader2 size={20} className="animate-spin" />ກຳລັງໂຫຼດຄັງຮູບ...</div> : !gallery.length ? <div className="flex min-h-72 flex-col items-center justify-center rounded-3xl border border-slate-100 bg-white p-6 text-center text-sm text-slate-500"><Images size={28} className="mb-3" />{error ? "ບໍ່ສາມາດໂຫຼດຄັງຮູບໄດ້ ກະລຸນາລອງໃໝ່" : "ບໍ່ພົບຮູບທີ່ກົງກັບຕົວກອງທີ່ເລືອກ"}</div> : (
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3">
            {pageAssets.map(asset => (
              <article key={asset.id} className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
                <div className="relative bg-slate-100">
                  <a href={asset.url} target="_blank" rel="noreferrer" className="block"><img src={asset.url} alt={asset.fileName} loading="lazy" className="h-72 w-full object-contain" /></a>
                  <label className="absolute left-3 top-3 flex cursor-pointer items-center gap-2 rounded-xl bg-white/95 px-3 py-2 text-sm font-bold text-slate-700 shadow-sm"><input type="checkbox" aria-label={`ເລືອກຮູບ ${asset.order.deposit_no} ${asset.product} ${asset.itemIndex + 1}`} checked={selected.has(asset.id)} disabled={busy} onChange={event => setSelected(previous => { const next = new Set(previous); if (event.target.checked) next.add(asset.id); else next.delete(asset.id); return next; })} className="h-4 w-4 accent-sky-600" />{asset.product === "shirt" ? "ເສື້ອ" : "ໂສ້ງ"} {asset.itemIndex + 1}</label>
                </div>
                <div className="space-y-4 p-5">
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-lg font-black text-slate-900">{asset.order.order_code || asset.order.deposit_no}</h2><p className="mt-1 break-all text-sm text-slate-500">{asset.fileName}</p></div><span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${asset.order.production_priority === "urgent" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}`}>{asset.order.production_priority === "urgent" ? "ງານດ່ວນ" : "ງານປົກກະຕິ"}</span></div>
                  <div className="rounded-2xl bg-sky-50 px-3 py-2 text-sm font-bold text-sky-700">{getOrderWorkCategoryLabel(asset.order.work_category, categoryOptions)}</div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    {[["ເລກໃບມັດຈຳ", asset.order.deposit_no], ["ວັນທີໃບມັດຈຳ", asset.order.deposit_date], ["ລູກຄ້າ", asset.order.customer_name || "-"], ["ທີມ / ກຸ່ມ", asset.order.team_name || "-"]].map(([label, value]) => <div key={label} className="min-w-0 rounded-2xl bg-slate-50 px-3 py-2"><dt className="text-slate-500">{label}</dt><dd className="mt-1 break-words font-bold text-slate-900">{value}</dd></div>)}
                  </dl>
                  <div><span className={`inline-flex rounded-full px-3 py-1 text-sm font-bold ${FACTORY_DEPOSIT_ORDER_STATUS_STYLES[asset.order.status]}`}>{FACTORY_DEPOSIT_ORDER_STATUS_LABELS[asset.order.status]}</span></div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void downloadImage(asset)} disabled={busy} className={BUTTON_CLASS}>{downloading === asset.id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}ດາວໂຫລດຮູບ</button>
                    {viewer && canAccessPath("/factory-deposit-orders/new", viewer.role, viewer.permission_settings) ? <Link href={`/factory-deposit-orders/new?id=${asset.order.id}`} className={BUTTON_CLASS}>ເບິ່ງໃບມັດຈຳ</Link> : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-white p-4">
            <div role="status" className="text-sm font-bold text-slate-600">ສະແດງ {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, gallery.length)} ຈາກ {gallery.length.toLocaleString()} ຮູບ</div>
            <div className="flex gap-2"><button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} className={BUTTON_CLASS}><ChevronLeft size={16} />ໜ້າກ່ອນໜ້າ</button><button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount} className={BUTTON_CLASS}>ໜ້າຖັດໄປ<ChevronRight size={16} /></button></div>
          </div>
        </>
      )}
    </div>
  );
}
