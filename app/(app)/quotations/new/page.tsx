"use client";

import { InternalCollarField } from "@/components/internal-collar-field";
import { useInternalDocumentOptions } from "@/lib/use-internal-document-options";
import { legacyCollarLabel, legacyCollarPrice } from "@/lib/internal-document-options";
import { useShopSettings } from "@/lib/use-shop-settings";

import { flushSync } from "react-dom";
import { QueueCustomerSearch } from "../../_components/queue-customer-search";
import { WorkCategoryField } from "../../orders/_components/work-category-field";
import { getOrderWorkCategoryLabel, type OrderWorkCategory } from "@/lib/order-work-category";
import { documentNumberHint, queueOrderCode, type QueueCustomer } from "@/lib/queue-customers";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { ArrowLeft, FileText, ImageDown, Printer, ReceiptText, Save, Shirt } from "lucide-react";
import { buildQuotationImageFileName, downloadQuotationJpeg } from "@/lib/quotation-image-export";
import bgSportLogo from "@/app/BGSPORTLOGO.png";
import {
  buildEmptyPantsOrderItem,
  getPantsItemsSummary,
  getPantsLineGross,
  getPantsTotalQty,
  type PantsOrderItemDraft,
} from "@/lib/order-items";
import { supabase } from "@/lib/supabase";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";
import {
  getQuotationDraftById,
  saveQuotationDraft,
  type QuotationDraft,
  type QuotationDraftStatus,
} from "@/lib/quotation-drafts";

type FabricRow = {
  id: string;
  name: string;
  short_price: number;
  long_price: number;
  long_add: number;
  is_active: boolean;
};

type UserRow = {
  id: string;
  full_name: string;
  auth_user_id: string | null;
};

const SIZE_UPCHARGES = {
  "3XL": 20000,
  "4XL": 25000,
  "5XL": 35000,
  "6XL": 35000,
} as const;
const SLEEVE_PRICE = 20000;
const DEFAULT_TERMS = "ມັດຈຳເຂົ້າຄິວກ່ອນຜະລິດ ແລະ ຊຳລະຍອດທີ່ເຫຼືອຕາມວັນນັດ.";

const formatMoney = (value: number) => `${Math.max(0, value || 0).toLocaleString()} ກີບ`;

function getLocalDateInputValue() {
  const now = new Date();
  const timezoneOffset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - timezoneOffset).toISOString().slice(0, 10);
}

const formatDate = (value: string) => {
  if (!value) return "-";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB");
};


function CardTitle({ icon: Icon, title, subtitle }: { icon: typeof FileText; title: string; subtitle: string }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <div className="rounded-2xl bg-sky-100 p-2 text-sky-700">
        <Icon size={18} />
      </div>
      <div>
        <div className="text-sm font-black uppercase tracking-[0.18em] text-slate-700">{title}</div>
        <div className="mt-1 text-sm font-medium text-slate-500">{subtitle}</div>
      </div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">{children}</label>;
}

function NumberField({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      min={0}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
    />
  );
}

type PreviewRow = {
  key: string;
  label: string;
  qty: number | null;
  price: number | null;
  total: number;
  muted?: boolean;
};

export default function NewQuotationPage() {
  const shop = useShopSettings();
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftId = searchParams.get("draftId");
  const queueId = searchParams.get("queueId");
  const [savedDraftId, setSavedDraftId] = useState<string | null>(draftId);
  const [designQueueEntryId, setDesignQueueEntryId] = useState<string | null>(null);
  const [orderCode, setOrderCode] = useState("");
  const [workCategory, setWorkCategory] = useState<OrderWorkCategory | "">("");
  const pageRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const autoDownloadStarted = useRef(false);
  const [downloadingJpg, setDownloadingJpg] = useState(false);

  const [fabrics, setFabrics] = useState<FabricRow[]>([]);
  const [loadingFabrics, setLoadingFabrics] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creatingDeposit, setCreatingDeposit] = useState(false);

  const [quoteNo, setQuoteNo] = useState("");
  const [quoteDate, setQuoteDate] = useState(getLocalDateInputValue);
  const [status, setStatus] = useState<QuotationDraftStatus>("draft");
  const [createdByName, setCreatedByName] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  const [customerFacebook, setCustomerFacebook] = useState("");

  const [fabricId, setFabricId] = useState("");
  const [styleName, setStyleName] = useState("");
  const [colorName, setColorName] = useState("");
  const [shortQty, setShortQty] = useState(0);
  const [longQty, setLongQty] = useState(0);
  const [freeQty, setFreeQty] = useState(0);
  const [qty3XL, setQty3XL] = useState(0);
  const [qty4XL, setQty4XL] = useState(0);
  const [qty5XL, setQty5XL] = useState(0);
  const [qty6XL, setQty6XL] = useState(0);
  const [pantsItems, setPantsItems] = useState<PantsOrderItemDraft[]>([]);
  const documentOptions = useInternalDocumentOptions();
  const [collarType, setCollarType] = useState<string>("none");
  const [collarLabel, setCollarLabel] = useState(legacyCollarLabel("none"));
  const [collarUnitPrice, setCollarUnitPrice] = useState(0);
  const [workCategoryLabel, setWorkCategoryLabel] = useState("");
  const [collarQty, setCollarQty] = useState(0);
  const [sleeveChargeQty, setSleeveChargeQty] = useState(0);
  const [extraCharge, setExtraCharge] = useState(0);
  const [designDeposit, setDesignDeposit] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [deposit, setDeposit] = useState(0);
  const [paymentDueDate, setPaymentDueDate] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [paymentTerms, setPaymentTerms] = useState(DEFAULT_TERMS);
  const [notes, setNotes] = useState("");
  const { markClean, allowNextNavigation } = useUnsavedChangesGuard({ scopeRef: pageRef, enabled: !loadingFabrics });

  function applyQueueCustomer(row: QueueCustomer) {
    setDesignQueueEntryId(row.id);
    setOrderCode(queueOrderCode(row));
    setWorkCategory(row.work_category || "");
    setWorkCategoryLabel("");
    setCustomerName(row.customer_name || "");
    setCustomerPhone(row.customer_phone || "");
    setCustomerWhatsapp("");
    setCustomerFacebook("");
  }

  useEffect(() => {
    const loadData = async () => {
      setLoadingFabrics(true);
      const [{ data: fabricsData, error: fabricsError }, { data: sessionData }] = await Promise.all([
        supabase
          .from("fabrics")
          .select("id,name,short_price,long_price,long_add,is_active")
          .eq("is_active", true)
          .order("name", { ascending: true }),
        supabase.auth.getSession(),
      ]);

      if (fabricsError) {
        toast.error(`ໂຫຼດລາຄາຜ້າບໍ່ສຳເລັດ: ${fabricsError.message}`);
      } else {
        const rows = (fabricsData ?? []) as FabricRow[];
        setFabrics(rows);
        if (rows.length > 0) setFabricId((prev) => prev || rows[0].id);
      }

      const authUserId = sessionData.session?.user.id;
      if (authUserId) {
        const { data: userData } = await supabase
          .from("users")
          .select("id,full_name,auth_user_id")
          .eq("auth_user_id", authUserId)
          .maybeSingle();
        if (userData) setCreatedByName((userData as UserRow).full_name);
      }

      if (draftId) {
        const draft = await getQuotationDraftById(draftId);
        if (draft) {
          setSavedDraftId(draft.id || draftId);
          setDesignQueueEntryId(draft.designQueueEntryId || null);
          setOrderCode(draft.orderCode || "");
          setWorkCategory(draft.workCategory || "");
          setQuoteNo(draft.quoteNo);
          setQuoteDate(draft.quoteDate);
          setStatus(draft.status);
          setCreatedByName(draft.createdByName);
          setCustomerName(draft.customerName);
          setCustomerPhone(draft.customerPhone);
          setCustomerWhatsapp(draft.customerWhatsapp);
          setCustomerFacebook(draft.customerFacebook);
          setFabricId(draft.fabricId);
          setStyleName(draft.styleName);
          setColorName(draft.colorName);
          setShortQty(draft.shortQty);
          setLongQty(draft.longQty);
          setFreeQty(draft.freeQty);
          setQty3XL(draft.qty3XL);
          setQty4XL(draft.qty4XL);
          setQty5XL(draft.qty5XL);
          setQty6XL(draft.qty6XL || 0);
          setPantsItems(draft.pantsItems || []);
          setCollarType(draft.collarType);
          setCollarLabel(draft.collarLabel || legacyCollarLabel(draft.collarType));
          setCollarUnitPrice(draft.collarUnitPrice ?? legacyCollarPrice(draft.collarType));
          setWorkCategoryLabel(draft.workCategoryLabel || getOrderWorkCategoryLabel(draft.workCategory));
          setCollarQty(draft.collarQty);
          setSleeveChargeQty(draft.sleeveChargeQty);
          setExtraCharge(draft.extraCharge);
          setDesignDeposit(draft.designDeposit);
          setDiscount(draft.discount);
          setDeposit(draft.deposit);
          setPaymentDueDate(draft.paymentDueDate);
          setDeliveryDate(draft.deliveryDate);
          setPaymentTerms(draft.paymentTerms);
          setNotes(draft.notes);
        }
      }

      if (!draftId && queueId) {
        const { data, error } = await supabase.from("design_queue_entries")
          .select("id,queue_number,type_code,order_no,customer_name,customer_phone,work_category").eq("id", queueId).single();
        if (error) toast.error(`ໂຫຼດຂໍ້ມູນຄິວບໍ່ສຳເລັດ: ${error.message}`);
        else applyQueueCustomer(data as QueueCustomer);
      }
      setLoadingFabrics(false);
    };

    void loadData().catch((error) => { toast.error(error?.message || "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ"); setLoadingFabrics(false); });
  }, [draftId, queueId]);

  const selectedFabric = useMemo(() => fabrics.find((item) => item.id === fabricId) ?? null, [fabrics, fabricId]);
  const billableQty = useMemo(() => Math.max(0, shortQty) + Math.max(0, longQty), [shortQty, longQty]);
  const totalQty = useMemo(() => billableQty + Math.max(0, freeQty), [billableQty, freeQty]);
  const collarTotal = useMemo(() => (collarType === "none" ? 0 : Math.max(0, collarQty) * collarUnitPrice), [collarType, collarQty, collarUnitPrice]);
  const sleeveChargeTotal = useMemo(() => Math.max(0, sleeveChargeQty) * SLEEVE_PRICE, [sleeveChargeQty]);
  const shirtTotal = useMemo(() => {
    if (!selectedFabric) return 0;
    return Math.max(0, shortQty) * selectedFabric.short_price + Math.max(0, longQty) * selectedFabric.long_price;
  }, [selectedFabric, shortQty, longQty]);
  const plusSizeTotal = useMemo(
    () =>
      Math.max(0, qty3XL) * SIZE_UPCHARGES["3XL"] +
      Math.max(0, qty4XL) * SIZE_UPCHARGES["4XL"] +
      Math.max(0, qty5XL) * SIZE_UPCHARGES["5XL"] +
      Math.max(0, qty6XL) * SIZE_UPCHARGES["6XL"],
    [qty3XL, qty4XL, qty5XL, qty6XL]
  );
  const pantsSummary = useMemo(() => getPantsItemsSummary(pantsItems), [pantsItems]);
  const grossTotal = useMemo(
    () => shirtTotal + plusSizeTotal + pantsSummary.grossTotal + collarTotal + sleeveChargeTotal + Math.max(0, extraCharge),
    [shirtTotal, plusSizeTotal, pantsSummary.grossTotal, collarTotal, sleeveChargeTotal, extraCharge]
  );
  const netTotal = useMemo(() => Math.max(0, grossTotal - Math.max(0, discount)), [grossTotal, discount]);
  const customerBillTotal = useMemo(
    () => Math.max(0, netTotal - Math.max(0, designDeposit)),
    [netTotal, designDeposit]
  );
  const outstanding = useMemo(
    () => Math.max(0, customerBillTotal - Math.max(0, deposit)),
    [customerBillTotal, deposit]
  );
  const depositPercent = useMemo(
    () => (customerBillTotal > 0 ? (Math.max(0, deposit) / customerBillTotal) * 100 : 0),
    [customerBillTotal, deposit]
  );
  const formattedDepositPercent = useMemo(
    () => (Number.isInteger(depositPercent) ? depositPercent.toFixed(0) : depositPercent.toFixed(1)),
    [depositPercent]
  );

  const resetForm = () => {
    setSavedDraftId(null);
    setDesignQueueEntryId(null);
    setOrderCode("");
    setWorkCategory("");
    setQuoteNo("");
    setQuoteDate(getLocalDateInputValue());
    setStatus("draft");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerWhatsapp("");
    setCustomerFacebook("");
    setStyleName("");
    setColorName("");
    setShortQty(0);
    setLongQty(0);
    setFreeQty(0);
    setQty3XL(0);
    setQty4XL(0);
    setQty5XL(0);
    setQty6XL(0);
    setPantsItems([]);
    setCollarType("none");
    setCollarLabel(legacyCollarLabel("none")); setCollarUnitPrice(0); setWorkCategoryLabel("");
    setCollarQty(0);
    setSleeveChargeQty(0);
    setExtraCharge(0);
    setDesignDeposit(0);
    setDiscount(0);
    setDeposit(0);
    setPaymentDueDate("");
    setDeliveryDate("");
    setPaymentTerms(DEFAULT_TERMS);
    setNotes("");
    if (fabrics.length > 0) setFabricId(fabrics[0].id);
  };

  const derivedSleeveType: "short" | "long" | "mixed" = shortQty > 0 && longQty > 0 ? "mixed" : longQty > 0 ? "long" : "short";

  const addPantsItem = () => {
    setPantsItems((prev) => [...prev, buildEmptyPantsOrderItem()]);
  };

  const updatePantsItem = (clientId: string, updater: (item: PantsOrderItemDraft) => PantsOrderItemDraft) => {
    setPantsItems((prev) => prev.map((item) => (item.clientId === clientId ? updater(item) : item)));
  };

  const removePantsItem = (clientId: string) => {
    setPantsItems((prev) => prev.filter((item) => item.clientId !== clientId));
  };

  const buildDraft = (): QuotationDraft => ({
    id: savedDraftId || undefined,
    designQueueEntryId,
    orderCode,
    workCategory: workCategory || null,
    quoteNo,
    quoteDate,
    status,
    createdByName,
    customerName,
    customerPhone,
    customerWhatsapp,
    customerFacebook,
    fabricId: selectedFabric?.id || "",
    fabricName: selectedFabric?.name || "",
    fabricShortPrice: selectedFabric?.short_price || 0,
    fabricLongPrice: selectedFabric?.long_price || 0,
    styleName,
    colorName,
    sleeveType: derivedSleeveType,
    shortQty,
    longQty,
    freeQty,
    qty3XL,
    qty4XL,
    qty5XL,
    qty6XL,
    collarType,
    collarLabel,
    collarUnitPrice,
    workCategoryLabel: workCategoryLabel || getOrderWorkCategoryLabel(workCategory, documentOptions.workCategories.map(row => ({ value: row.code, label: row.label }))),
    collarQty,
    sleeveChargeQty,
    extraCharge,
    designDeposit,
    discount,
    deposit,
    paymentDueDate,
    deliveryDate,
    paymentTerms,
    notes,
    warningNote: "",
    pantsItems,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const validateDraft = () => {
    if (documentOptions.error) { toast.error(documentOptions.error); return false; }
    if (documentOptions.loading) { toast.error("ກະລຸນາລໍຖ້າໂຫຼດລາຍການຕັ້ງຄ່າ"); return false; }
    if (!quoteDate) { toast.error("ກະລຸນາເລືອກວັນທີ"); return false; }
    if (!selectedFabric) {
      toast.error("ກະລຸນາເລືອກຜ້າ");
      return false;
    }
    for (const item of pantsItems) {
      if (getPantsTotalQty(item) <= 0) {
        toast.error("ລາຍການໂສ້ງແຕ່ລະອັນຕ້ອງມີຈຳນວນຫຼາຍກວ່າ 0");
        return false;
      }
      if (!item.fabricId) {
        toast.error("ກະລຸນາເລືອກຜ້າໃຫ້ລາຍການໂສ້ງ");
        return false;
      }
      if ((Number(item.unitPrice) || 0) <= 0) {
        toast.error("ກະລຸນາປ້ອນລາຄາຂາຍຂອງລາຍການໂສ້ງ");
        return false;
      }
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!validateDraft()) return;
    setSaving(true);
    try {
      await saveQuotationDraft(buildDraft());
      toast.success("ບັນທຶກຮ່າງໃບປະເມີນລາຄາແລ້ວ");
      markClean();
      allowNextNavigation();
      router.push("/quotations");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ບັນທຶກຮ່າງບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDepositOrder = async () => {
    if (!validateDraft()) return;
    setCreatingDeposit(true);
    try {
      const savedDraft = await saveQuotationDraft(buildDraft());
      toast.success("ບັນທຶກໃບປະເມີນ ແລະ ກຳລັງເປີດໃບມັດຈຳ");
      markClean();
      allowNextNavigation();
      router.push(`/factory-deposit-orders/new?draftId=${savedDraft.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ສ້າງໃບມັດຈຳບໍ່ສຳເລັດ");
    } finally {
      setCreatingDeposit(false);
    }
  };

  const handlePrint = async () => {
    if (!validateDraft()) return;
    setSaving(true);
    try {
      const draft = await saveQuotationDraft(buildDraft());
      flushSync(() => { setSavedDraftId(draft.id || null); setQuoteNo(draft.quoteNo); });
      markClean();
      window.print();
    } catch (error) { toast.error(error instanceof Error ? error.message : "ບັນທຶກກ່ອນພິມບໍ່ສຳເລັດ"); }
    finally { setSaving(false); }
  };

  // The list page opens a saved quotation with ?download=jpg; the image is taken as saved, without saving again.
  const downloadJpg = async ({ save }: { save: boolean }) => {
    if (!previewRef.current || downloadingJpg) return;
    if (save && !validateDraft()) return;
    setDownloadingJpg(true);
    try {
      let number = quoteNo;
      if (save) {
        const draft = await saveQuotationDraft(buildDraft());
        flushSync(() => { setSavedDraftId(draft.id || null); setQuoteNo(draft.quoteNo); });
        markClean();
        number = draft.quoteNo;
      }
      await downloadQuotationJpeg(previewRef.current, buildQuotationImageFileName(number, customerName));
      toast.success("ດາວໂຫຼດໃບປະເມີນ JPG ແລ້ວ");
    } catch (error) { toast.error(error instanceof Error ? error.message : "ດາວໂຫຼດ JPG ບໍ່ສຳເລັດ"); }
    finally { setDownloadingJpg(false); }
  };
  useEffect(() => {
    if (loadingFabrics || !draftId || searchParams.get("download") !== "jpg" || autoDownloadStarted.current) return;
    autoDownloadStarted.current = true;
    router.replace(`/quotations/new?draftId=${draftId}`, { scroll: false });
    void downloadJpg({ save: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, after the saved quotation has loaded
  }, [loadingFabrics, draftId, searchParams]);

  const previewRows = [
    selectedFabric
      ? { key: "fabric", label: selectedFabric.name, qty: 0, price: 0, total: 0, muted: true }
      : null,
    shortQty > 0 && selectedFabric
      ? {
        key: "short",
        label: "ແຂນສັ້ນ",
        qty: shortQty,
        price: selectedFabric.short_price,
        total: shortQty * selectedFabric.short_price,
      }
      : null,
    longQty > 0 && selectedFabric
      ? {
        key: "long",
        label: "ແຂນຍາວ",
        qty: longQty,
        price: selectedFabric.long_price,
        total: longQty * selectedFabric.long_price,
      }
      : null,
    qty3XL > 0
      ? { key: "3xl", label: "ເພີ່ມ 3XL", qty: qty3XL, price: SIZE_UPCHARGES["3XL"], total: qty3XL * SIZE_UPCHARGES["3XL"] }
      : null,
    qty4XL > 0
      ? { key: "4xl", label: "ເພີ່ມ 4XL", qty: qty4XL, price: SIZE_UPCHARGES["4XL"], total: qty4XL * SIZE_UPCHARGES["4XL"] }
      : null,
    qty5XL > 0
      ? { key: "5xl", label: "ເພີ່ມ 5XL", qty: qty5XL, price: SIZE_UPCHARGES["5XL"], total: qty5XL * SIZE_UPCHARGES["5XL"] }
      : null,
    qty6XL > 0
      ? { key: "6xl", label: "ເພີ່ມ 6XL", qty: qty6XL, price: SIZE_UPCHARGES["6XL"], total: qty6XL * SIZE_UPCHARGES["6XL"] }
      : null,
    collarTotal > 0
      ? { key: "collar", label: collarLabel || "ບວກຄໍເສື້ອ", qty: collarQty, price: collarUnitPrice, total: collarTotal }
      : null,
    sleeveChargeTotal > 0
      ? { key: "sleeve", label: "ບວກແຂນເສື້ອ", qty: sleeveChargeQty, price: SLEEVE_PRICE, total: sleeveChargeTotal }
      : null,
    extraCharge > 0
      ? { key: "extra-charge", label: "ບວກເພີ່ມອື່ນໆ", qty: null, price: null, total: Math.max(0, extraCharge) }
      : null,
    ...pantsItems.map((item, index) => ({
      key: `pants-${item.clientId}`,
      label: `${item.productName || `ໂສ້ງພິມລາຍ ${index + 1}`}${item.freeQty > 0 ? ` + ແຖມ ${item.freeQty}` : ""}${item.notes.trim() ? ` (${item.notes.trim()})` : ""}`,
      qty: Math.max(0, Number(item.qty) || 0),
      price: Number(item.unitPrice) || 0,
      total: getPantsLineGross(item),
    })),
  ].filter(Boolean) as PreviewRow[];

  const summaryItems = [
    { label: "ຄ່າເສື້ອລວມ", value: shirtTotal, color: "text-slate-900" },
    { label: "ບວກໄຊສ໌ໃຫຍ່", value: plusSizeTotal, color: "text-amber-700" },
    { label: "ຄ່າໂສ້ງລວມ", value: pantsSummary.grossTotal, color: "text-indigo-700" },
    { label: "ບວກຄໍເສື້ອ", value: collarTotal, color: "text-sky-700" },
    { label: "ບວກແຂນເສື້ອ", value: sleeveChargeTotal, color: "text-cyan-700" },
    { label: "ບວກເພີ່ມອື່ນໆ", value: extraCharge, color: "text-violet-700" },
  ];

  return (
    <div ref={pageRef} className="pb-8 text-slate-900 print:pb-0">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between print:hidden">
        <div>
          <Link href="/quotations" className="inline-flex items-center gap-2 text-sm font-bold text-slate-500 transition hover:text-slate-700">
            <ArrowLeft size={16} />
            ກັບໄປລາຍການໃບປະເມີນລາຄາ
          </Link>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-800">ສ້າງໃບແຈ້ງລາຄາປະເມີນ</h1>
          <p className="mt-2 text-sm font-medium text-slate-500">
            ຟອມນີ້ມີ preview ຂະໜາດ A5, ປຸ່ມພິມ ແລະ ການບັນທຶກເປັນຮ່າງ
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleSaveDraft}
            disabled={saving || creatingDeposit || loadingFabrics}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save size={16} />
            {saving ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກຮ່າງ"}
          </button>
          <button
            onClick={handleCreateDepositOrder}
            disabled={saving || creatingDeposit || loadingFabrics}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ReceiptText size={16} />
            {creatingDeposit ? "ກຳລັງເປີດ..." : "ສ້າງໃບມັດຈຳ"}
          </button>
          <button
            onClick={handlePrint}
            disabled={saving || creatingDeposit || loadingFabrics}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
          >
            <Printer size={16} />
            ພິມ A5
          </button>
          <button
            onClick={() => void downloadJpg({ save: true })}
            disabled={saving || creatingDeposit || loadingFabrics || downloadingJpg}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ImageDown size={16} />
            {downloadingJpg ? "ກຳລັງສ້າງຮູບ..." : "ດາວໂຫຼດ JPG"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_420px] print:block">
        <div className="space-y-5 print:hidden">
          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={FileText} title="ເອກະສານ" subtitle="ຂໍ້ມູນເອກະສານ ແລະ ຜູ້ຈັດທຳ" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <FieldLabel>ວັນທີອອກໃບປະເມີນ</FieldLabel>
                <input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100" />
              </div>
              <div>
                <FieldLabel>ເລກທີ່ໃບປະເມີນ</FieldLabel>
                <input value={quoteNo} readOnly placeholder={documentNumberHint("QT", quoteDate)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100" />
                {!quoteNo && <p className="mt-1 text-xs text-slate-500">ເລກຈິງຈະສ້າງອັດຕະໂນມັດຕອນບັນທຶກ</p>}
              </div>
              <div>
                <FieldLabel>ຜູ້ອອກໃບປະເມີນ</FieldLabel>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-700">{createdByName || "ກຳລັງໂຫຼດ..."}</div>
              </div>
              <div>
                <FieldLabel>ສະຖານະ</FieldLabel>
                <select value={status} onChange={(e) => setStatus(e.target.value as QuotationDraftStatus)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100">
                  <option value="draft">ຮ່າງ</option>
                  <option value="confirmed">ຢືນຢັນແລ້ວ</option>
                  <option value="cancelled">ຍົກເລີກ</option>
                </select>
              </div>
            </div>
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={FileText} title="ລູກຄ້າ" subtitle="ຂໍ້ມູນລູກຄ້າ ແລະ ຊ່ອງທາງຕິດຕໍ່" />
            <QueueCustomerSearch onSelect={applyQueueCustomer} disabled={saving || creatingDeposit || loadingFabrics} />
            {designQueueEntryId && <div className="mb-4 flex items-center justify-between gap-3 text-sm font-bold text-sky-800">
              <span>ຄິວທີ່ເລືອກ: {orderCode}</span>
              <button type="button" onClick={() => { setDesignQueueEntryId(null); setOrderCode(""); setWorkCategory(""); setWorkCategoryLabel(""); setCustomerName(""); setCustomerPhone(""); setCustomerWhatsapp(""); setCustomerFacebook(""); }} className="underline">ຍົກເລີກການເຊື່ອມ</button>
            </div>}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div><FieldLabel>ລະຫັດອໍເດີ</FieldLabel><input type="text" inputMode="text" value={orderCode} onChange={(e) => setOrderCode(e.target.value)} placeholder="ຕົວຢ່າງ RK26-9124+2 ຫຼື RK26-9124+A" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold" /></div>
              <WorkCategoryField value={workCategory} options={documentOptions.workCategories} currentLabel={workCategoryLabel} onChange={value => { setWorkCategory(value); setWorkCategoryLabel(documentOptions.workCategories.find(row => row.code === value)?.label || ""); }} />
              <div><label htmlFor="quote-customer-name" className="mb-1.5 block text-xs font-bold text-slate-600">ຊື່ລູກຄ້າ</label><input id="quote-customer-name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold" /></div>
              <div><label htmlFor="quote-customer-phone" className="mb-1.5 block text-xs font-bold text-slate-600">ເບີໂທ</label><input id="quote-customer-phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold" /></div>
             
              <div>
                <FieldLabel>WhatsApp</FieldLabel>
                <input value={customerWhatsapp} onChange={(e) => setCustomerWhatsapp(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100" />
              </div>
              <div>
                <FieldLabel>Facebook</FieldLabel>
                <input value={customerFacebook} onChange={(e) => setCustomerFacebook(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100" />
              </div>
            </div>
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={Shirt} title="ລາຍການ" subtitle="ຂໍ້ມູນສິນຄ້າ, ຈຳນວນ, ແລະ ລາຄາ" />
            <div className="grid grid-cols-1 gap-4">
              <div>
                <FieldLabel>ຊື່ຜ້າ</FieldLabel>
                <select
                  value={fabricId}
                  onChange={(e) => setFabricId(e.target.value)}
                  disabled={loadingFabrics}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                >
                  {loadingFabrics ? <option>ກຳລັງໂຫຼດ...</option> : null}
                  {!loadingFabrics && fabrics.length === 0 ? <option>ບໍ່ມີຂໍ້ມູນຜ້າ</option> : null}
                  {fabrics.map((fabric) => (
                    <option key={fabric.id} value={fabric.id}>
                      {fabric.name} / ແຂນສັ້ນ {fabric.short_price.toLocaleString()} / ແຂນຍາວ {fabric.long_price.toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
              <div><FieldLabel>ແຂນສັ້ນ</FieldLabel><NumberField value={shortQty} onChange={setShortQty} /></div>
              <div><FieldLabel>ແຂນຍາວ</FieldLabel><NumberField value={longQty} onChange={setLongQty} /></div>
              <div><FieldLabel>ຈຳນວນແຖມ</FieldLabel><NumberField value={freeQty} onChange={setFreeQty} /></div>
              <div><FieldLabel>3XL</FieldLabel><NumberField value={qty3XL} onChange={setQty3XL} /></div>
              <div><FieldLabel>4XL</FieldLabel><NumberField value={qty4XL} onChange={setQty4XL} /></div>
              <div><FieldLabel>5XL</FieldLabel><NumberField value={qty5XL} onChange={setQty5XL} /></div>
              <div><FieldLabel>6XL</FieldLabel><NumberField value={qty6XL} onChange={setQty6XL} /></div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <FieldLabel>ຄໍເສື້ອ</FieldLabel>
                <InternalCollarField value={collarType} label={collarLabel} unitPrice={collarUnitPrice} options={documentOptions.collars} onChange={option => { setCollarType(option.code); setCollarLabel(option.label); setCollarUnitPrice(Number(option.unit_price) || 0); if (option.code === "none") setCollarQty(0); }}/>
              </div>
              <div>
                <FieldLabel>ຈຳນວນຄໍເສື້ອທີ່ບວກເພີ່ມ</FieldLabel>
                <NumberField value={collarQty} onChange={setCollarQty} />
              </div>
              <div>
                <FieldLabel>ຈຳນວນແຂນເສື້ອທີ່ບວກເພີ່ມ</FieldLabel>
                <NumberField value={sleeveChargeQty} onChange={setSleeveChargeQty} />
              </div>
              <div>
                <FieldLabel>ຄ່າບວກເພີ່ມອື່ນໆ</FieldLabel>
                <NumberField value={extraCharge} onChange={setExtraCharge} />
              </div>
            </div>
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-3">
              <CardTitle icon={Shirt} title="ໂສ້ງພິມລາຍ" subtitle="ເພີ່ມລາຍການໂສ້ງເຂົ້າໃນໃບປະເມີນລາຄາ" />
              <button
                type="button"
                onClick={addPantsItem}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white transition hover:bg-slate-800"
              >
                ເພີ່ມລາຍການໂສ້ງ
              </button>
            </div>

            {pantsItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm font-medium text-slate-500">
                ຍັງບໍ່ມີລາຍການໂສ້ງ. ຖ້າລູກຄ້າສັ່ງໂສ້ງພິມລາຍ ໃຫ້ກົດ `ເພີ່ມລາຍການໂສ້ງ`
              </div>
            ) : (
              <div className="space-y-4">
                {pantsItems.map((item, index) => (
                  <div key={item.clientId} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-sm font-black text-slate-800">ລາຍການໂສ້ງ {index + 1}</div>
                      <button
                        type="button"
                        onClick={() => removePantsItem(item.clientId)}
                        className="rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-black text-rose-700 transition hover:bg-rose-100"
                      >
                        ລົບ
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <FieldLabel>ຊື່ລາຍການ</FieldLabel>
                        <input
                          value={item.productName}
                          onChange={(e) => updatePantsItem(item.clientId, (current) => ({ ...current, productName: e.target.value }))}
                          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                        />
                      </div>
                      <div>
                        <FieldLabel>ຜ້າ</FieldLabel>
                        <select
                          value={item.fabricId}
                          onChange={(e) => updatePantsItem(item.clientId, (current) => ({ ...current, fabricId: e.target.value }))}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                        >
                          <option value="">ເລືອກຜ້າ</option>
                          {fabrics.map((fabric) => (
                            <option key={fabric.id} value={fabric.id}>
                              {fabric.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <FieldLabel>ຈຳນວນຄິດເງິນ</FieldLabel>
                        <NumberField value={item.qty} onChange={(value) => updatePantsItem(item.clientId, (current) => ({ ...current, qty: value }))} />
                      </div>
                      <div>
                        <FieldLabel>ຈຳນວນແຖມ</FieldLabel>
                        <NumberField value={item.freeQty} onChange={(value) => updatePantsItem(item.clientId, (current) => ({ ...current, freeQty: value }))} />
                      </div>
                      <div>
                        <FieldLabel>ລາຄາຂາຍ/ຕົວ</FieldLabel>
                        <NumberField value={item.unitPrice} onChange={(value) => updatePantsItem(item.clientId, (current) => ({ ...current, unitPrice: value }))} />
                      </div>
                      <div>
                        <FieldLabel>ຕົ້ນທຶນໂຮງງານຂອງລາຍການ</FieldLabel>
                        <NumberField value={item.factoryCost} onChange={(value) => updatePantsItem(item.clientId, (current) => ({ ...current, factoryCost: value }))} />
                      </div>
                      <div className="md:col-span-2">
                        <FieldLabel>ໝາຍເຫດ</FieldLabel>
                        <textarea
                          rows={2}
                          value={item.notes}
                          onChange={(e) => updatePantsItem(item.clientId, (current) => ({ ...current, notes: e.target.value }))}
                          placeholder="ເຊັ່ນ ໄຊສ໌, ຊົງໂສ້ງ, ກະເປົາ..."
                          className="w-full rounded-2xl border border-slate-200 px-3 py-2.5 text-sm font-medium outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                        />
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3">
                      <div className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-600">
                        ຜະລິດລວມ: <span className="text-slate-900">{getPantsTotalQty(item).toLocaleString()}</span>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-600">
                        ຍອດຂາຍ: <span className="text-slate-900">{getPantsLineGross(item).toLocaleString()}</span>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-600">
                        ຕົ້ນທຶນ: <span className="text-slate-900">{Math.max(0, Number(item.factoryCost) || 0).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={ReceiptText} title="ສະຫຼຸບ" subtitle="ຫັກຄ່າແບບ, ສ່ວນຫຼຸດ ແລະ ມັດຈຳ" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label htmlFor="quote-design-deposit" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">ຫັກຄ່າແບບ</label>
                <input id="quote-design-deposit" type="number" min={0} step="0.01" value={designDeposit > 0 ? designDeposit : ""} onChange={(event) => setDesignDeposit(Number(event.target.value))} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-sky-400" />
                <p className="mt-1 text-xs text-slate-500">ປ້ອນສະເພາະຍອດທີ່ຈະຫັກໃນບິນນີ້; ຖ້າບໍ່ຫັກ ໃຫ້ປ່ອຍວ່າງ</p>
              </div>
              <div><FieldLabel>ສ່ວນຫຼຸດ</FieldLabel><NumberField value={discount} onChange={setDiscount} /></div>
              <div><FieldLabel>ມັດຈຳກ່ອນ</FieldLabel><NumberField value={deposit} onChange={setDeposit} /></div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
              {summaryItems.map((item) => (
                <div key={item.label} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{item.label}</div>
                  <div className={`mt-2 text-xl font-black ${item.color}`}>{formatMoney(item.value)}</div>
                </div>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-amber-700">ຫັກຄ່າແບບ</div>
                <div className="mt-2 text-2xl font-black text-amber-900">{formatMoney(designDeposit)}</div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-rose-700">ສ່ວນຫຼຸດ</div>
                <div className="mt-2 text-2xl font-black text-rose-900">{formatMoney(discount)}</div>
              </div>
              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-sky-700">ຄົງເຫຼືອຫຼັງຫັກ</div>
                <div className="mt-2 text-2xl font-black text-sky-900">{formatMoney(customerBillTotal)}</div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-emerald-700">ມັດຈຳກ່ອນ</div>
                <div className="mt-2 text-2xl font-black text-emerald-900">
                  {formatMoney(deposit)}
                  {deposit > 0 && customerBillTotal > 0 ? <span className="ml-2 text-sm font-bold">({formattedDepositPercent}%)</span> : null}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-rose-700">ຍອດຄ້າງຊຳລະ</div>
                <div className="mt-2 text-2xl font-black text-rose-900">{formatMoney(outstanding)}</div>
              </div>
            </div>
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={FileText} title="ໝາຍເຫດ" subtitle="ຂຽນລາຍລະອຽດເພີ່ມເຕີມສຳລັບເອກະສານ" />
            <div className="space-y-4">
              <div>
                <FieldLabel>ເງື່ອນໄຂການຊຳລະ</FieldLabel>
                <textarea rows={3} value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} className="w-full rounded-2xl border border-slate-200 px-3 py-2.5 text-sm font-medium outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100" />
              </div>
              <div>
                <FieldLabel>ໝາຍເຫດ</FieldLabel>
                <textarea
                  rows={5}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ພິມລາຍລະອຽດເພີ່ມ, ການນັດໝາຍ, ຫຼື ຂໍ້ຕົກລົງພິເສດ..."
                  className="w-full rounded-2xl border border-slate-200 px-3 py-2.5 text-sm font-medium outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                />
              </div>
              <div className="flex gap-2">
                <button onClick={handleSaveDraft} disabled={saving || creatingDeposit || loadingFabrics} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">
                  <Save size={16} />
                  ບັນທຶກຮ່າງ
                </button>
                <button onClick={handleCreateDepositOrder} disabled={saving || creatingDeposit || loadingFabrics} className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-sky-700 disabled:opacity-60">
                  <ReceiptText size={16} />
                  ສ້າງໃບມັດຈຳ
                </button>
                <button onClick={resetForm} className="rounded-xl border border-slate-200 bg-slate-100 px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-200">
                  ລ້າງຟອມ
                </button>
              </div>
            </div>
          </section>
        </div>

        <aside className="print:mt-0">
          <div className="sticky top-4 rounded-[32px] border border-slate-200 bg-white p-4 shadow-sm print:static print:rounded-none print:border-0 print:p-0 print:shadow-none">
            <div className="mb-3 flex items-center justify-between print:hidden">
              <div>
                <div className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">ໃບປະເມີນ Preview</div>
                <div className="mt-1 text-sm font-medium text-slate-500">ຕົວຢ່າງເອກະສານກ່ອນພິມ</div>
              </div>
              <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-600">
                {status === "draft" ? "ຮ່າງ" : status === "confirmed" ? "ຢືນຢັນແລ້ວ" : "ຍົກເລີກ"}
              </div>
            </div>

	            <div ref={previewRef} className='mx-auto aspect-[148/210] w-full max-w-[430px] border border-slate-300 bg-white print:aspect-auto print:max-w-none print:border-0 [font-family:"Noto_Sans_Lao_Looped","Noto_Sans_Lao",Tahoma,Arial,sans-serif]'>
	              <div className="flex min-h-full flex-col bg-white p-4 text-slate-900">
	                <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
	                  <div>
	                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shop.logoUrl ?? bgSportLogo.src} alt={`${shop.shop_name} Logo`} className="h-auto max-h-[56px] w-[78px] object-contain object-left" />
                    <div className="text-[18px] font-black text-slate-900">{shop.shop_name}</div>
                    <div className="mt-1 max-w-[155px] whitespace-pre-line text-[10px] font-medium leading-4 text-slate-500">{shop.address}</div>
                    <div className="mt-1 text-[10px] font-bold text-slate-600">{shop.phone}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[19px] font-black tracking-tight text-sky-700">ໃບປະເມີນລາຄາ</div>
                    <div className="mt-1 space-y-1 text-[12px]">
                      <div>ວັນທີ: <span className="font-bold text-slate-900">{formatDate(quoteDate)}</span></div>
                      <div>ເລກທີ່: <span className="font-bold text-slate-900">{quoteNo || documentNumberHint("QT", quoteDate)}</span></div>
                      <div>ອໍເດີ: <span className="font-bold text-slate-900">{orderCode || "-"}</span></div>
                      <div>ປະເພດງານ: <span className="font-bold text-slate-900">{workCategoryLabel || getOrderWorkCategoryLabel(workCategory, documentOptions.workCategories.map(row => ({ value: row.code, label: row.label })))}</span></div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 py-2 text-[11px]">
                  <div className="space-y-1 leading-5">
                    <div className="font-black text-sky-700">ຊ່ອງທາງຕິດຕໍ່</div>
                    <div className="text-slate-600">ເບີໂທ: {customerPhone || "-"}</div>
                    <div className="text-slate-600">WhatsApp: {customerWhatsapp || "-"}</div>
                    <div className="text-slate-600">Facebook: {customerFacebook || "-"}</div>
                  </div>
                  <div className="space-y-1 text-right leading-5">
                    <div className="font-black text-sky-700">ຂໍ້ມູນໃບປະເມີນ</div>
                    <div className="text-slate-600">ຜູ້ອອກໃບປະເມີນ: <span className="font-bold text-slate-900">{createdByName || "-"}</span></div>
                  </div>
                </div>

                <div className="py-2">
                  <table className="w-full border-collapse text-[10px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700">
                        <th className="border border-slate-300 px-1 py-1 text-center font-black">#</th>
                        <th className="border border-slate-300 px-1 py-1 text-left font-black">ລາຍການ</th>
                        <th className="border border-slate-300 px-1 py-1 text-center font-black">ຈຳນວນ</th>
                        <th className="border border-slate-300 px-1 py-1 text-right font-black">ລາຄາ</th>
                        <th className="border border-slate-300 px-1 py-1 text-right font-black">ລວມ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((row, index) => (
                        <tr key={row.key}>
                          <td className="border border-slate-300 px-1.5 py-1.5 text-center font-bold">{index + 1}</td>
                          <td className={`border border-slate-300 px-1.5 py-1.5 ${row.muted ? "font-bold text-slate-900" : ""}`}>{row.label}</td>
                          <td className="border border-slate-300 px-1.5 py-1.5 text-center font-bold">{typeof row.qty === "number" && row.qty > 0 ? row.qty : ""}</td>
                          <td className="border border-slate-300 px-1.5 py-1.5 text-right font-bold">{typeof row.price === "number" && row.price > 0 ? row.price.toLocaleString() : ""}</td>
                          <td className="border border-slate-300 px-1.5 py-1.5 text-right font-black">{row.total > 0 ? row.total.toLocaleString() : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-[1fr_150px] gap-3">
                  <div className="space-y-2 text-[10px] leading-4 text-slate-600">
                    <div>
                      <div className="font-black text-slate-700">ເງື່ອນໄຂການຊຳລະ</div>
                      <div>{paymentTerms || "-"}</div>
                    </div>
                    <div>
                      <div className="font-black text-slate-700">ໝາຍເຫດ</div>
                      <div>{notes || "-"}</div>
                    </div>
                    <div>
                      <div className="font-black text-slate-700">ຈຳນວນລວມ</div>
                      <div>ເສື້ອ: ໄລ່ເງິນ {billableQty} ຜືນ / ຜະລິດລວມ {totalQty} ຜືນ</div>
                      {pantsItems.length > 0 ? (
                        <div>ໂສ້ງ: ໄລ່ເງິນ {pantsSummary.billableQty} ຕົວ / ຜະລິດລວມ {(pantsSummary.billableQty + pantsSummary.freeQty).toLocaleString()} ຕົວ</div>
                      ) : null}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {shop.qrUrl ? <img src={shop.qrUrl} alt="QR ຮ້ານ" className="mt-2 h-24 w-24 break-inside-avoid object-contain" /> : null}
                    </div>
                  </div>
                  <div className="space-y-1.5 self-start rounded-3xl bg-slate-50 p-2 text-[10px]">
                    <div className="flex items-center justify-between"><span className="font-medium text-slate-500">ຍອດລວມ</span><span className="font-bold text-slate-900">{grossTotal.toLocaleString()}</span></div>
                    <div className="flex items-center justify-between"><span className="font-medium text-slate-500">ຫັກຄ່າແບບ</span><span className="font-bold text-amber-700">{designDeposit.toLocaleString()}</span></div>
                    <div className="flex items-center justify-between"><span className="font-medium text-slate-500">ສ່ວນຫຼຸດ</span><span className="font-bold text-rose-600">- {discount.toLocaleString()}</span></div>
                    <div className="border-t border-slate-200 pt-2">
                      <div className="flex items-center justify-between"><span className="font-black text-slate-800">ຄົງເຫຼືອ</span><span className="text-[13px] font-black text-slate-950">{customerBillTotal.toLocaleString()}</span></div>
                    </div>
                    <div className="flex items-center justify-between"><span className="font-medium text-slate-500">ມັດຈຳກ່ອນ</span><span className="font-bold text-emerald-600">{deposit.toLocaleString()} {deposit > 0 && customerBillTotal > 0 ? `(${formattedDepositPercent}%)` : ""}</span></div>
                    <div className="flex items-center justify-between"><span className="font-black text-slate-800">ຍອດຄ້າງຊຳລະ</span><span className="text-[13px] font-black text-sky-700">{outstanding.toLocaleString()}</span></div>

                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 text-center text-[10px]">
                  <div>
                    <div className="font-bold text-slate-800">ຜູ້ອອກໃບປະເມີນ</div>
                  </div>
                  <div>
                    <div className="font-bold text-slate-800">ຜູ້ອະນຸມັດ</div>
                  </div>
                </div>

              </div>
            </div>
          </div>
        </aside>
      </div>

      <style jsx global>{`
        @media print {
          @page {
            size: A5 portrait;
            margin: 5mm;
          }

          .app-shell,
          .app-content {
            display: block !important;
            background: #ffffff !important;
          }

          .app-sidebar,
          .app-header {
            display: none !important;
          }

          .app-main {
            padding: 0 !important;
            overflow: visible !important;
          }

          body {
            background: #ffffff;
          }

          /* Scroll containers cannot span pages, so long quotations would be cut off. */
          body,
          .app-shell {
            height: auto !important;
            overflow: visible !important;
          }
        }
      `}</style>
    </div>
  );
}
