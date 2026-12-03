import type { FactoryDepositOrder, FactoryDepositOrderStatus } from "@/lib/factory-deposit-orders";
import { toDisplayMediaUrl } from "@/lib/order-media";
import { getOrderWorkCategoryLabel, normalizeOrderWorkCategory, ORDER_WORK_CATEGORIES, UNSPECIFIED_WORK_CATEGORY } from "@/lib/order-work-category";

export { UNSPECIFIED_WORK_CATEGORY, buildOrderWorkCategoryFilterOptions as getDepositAssetCategoryOptions } from "@/lib/order-work-category";
export type DepositAssetProduct = "shirt" | "pants";
export type DepositAssetOrder = Pick<FactoryDepositOrder,
  "id" | "deposit_no" | "deposit_date" | "order_code" | "status" | "customer_name" |
  "customer_phone" | "team_name" | "production_priority" | "work_category" |
  "work_category_label" | "production_items" | "created_by_user_id"
> & { pants_items?: unknown; agent_user_id?: string | null };

export type DepositAsset = {
  id: string;
  order: DepositAssetOrder;
  product: DepositAssetProduct;
  itemIndex: number;
  fileName: string;
  url: string;
  category: string;
};

export type DepositAssetFilters = {
  query: string;
  category: string;
  product: "ALL" | DepositAssetProduct;
  priority: "ALL" | "normal" | "urgent";
  status: "ALL" | FactoryDepositOrderStatus;
  year: "ALL" | number;
  month: "ALL" | number;
  dateFrom: string;
  dateTo: string;
};

export const EMPTY_DEPOSIT_ASSET_FILTERS: DepositAssetFilters = {
  query: "", category: "ALL", product: "ALL", priority: "ALL", status: "ALL",
  year: "ALL", month: "ALL", dateFrom: "", dateTo: "",
};

function fileNameFromUrl(url: string) {
  try {
    return decodeURIComponent(new URL(url, "https://local.invalid").pathname.split("/").pop() || "");
  } catch {
    return "";
  }
}

export function extractDepositAssets(
  orders: readonly DepositAssetOrder[],
  resolveStoragePath?: (path: string) => string,
): DepositAsset[] {
  return orders.flatMap(order => {
    const groups: Array<[DepositAssetProduct, unknown]> = [["shirt", order.production_items], ["pants", order.pants_items]];
    return groups.flatMap(([product, items]) => {
      if (!Array.isArray(items)) return [];
      return items.flatMap((raw, itemIndex): DepositAsset[] => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
        const item = raw as Record<string, unknown>;
        const storedUrl = typeof item.mockup_url === "string" ? item.mockup_url.trim() : "";
        const path = typeof item.mockup_path === "string" ? item.mockup_path.trim() : "";
        const url = toDisplayMediaUrl(storedUrl || (path && resolveStoragePath ? resolveStoragePath(path) : ""));
        if (!url) return [];
        const fileName = typeof item.mockup_file_name === "string" ? item.mockup_file_name.trim() : "";
        return [{
          id: `${order.id}:${product}:${itemIndex}`, order, product, itemIndex, url,
          fileName: fileName || fileNameFromUrl(url) || `${product}-${itemIndex + 1}.jpg`,
          category: normalizeOrderWorkCategory(order.work_category) || UNSPECIFIED_WORK_CATEGORY,
        }];
      });
    });
  });
}

export function filterDepositAssets(
  assets: readonly DepositAsset[],
  filters: DepositAssetFilters,
  categoryOptions: ReadonlyArray<{ value: string; label: string }> = ORDER_WORK_CATEGORIES,
) {
  const search = filters.query.trim().toLocaleLowerCase();
  return assets.filter(asset => {
    const order = asset.order;
    const date = order.deposit_date || "";
    if (filters.category !== "ALL" && asset.category !== filters.category) return false;
    if (filters.product !== "ALL" && asset.product !== filters.product) return false;
    if (filters.priority !== "ALL" && order.production_priority !== filters.priority) return false;
    if (filters.status !== "ALL" && order.status !== filters.status) return false;
    if (filters.year !== "ALL" && Number(date.slice(0, 4)) !== filters.year) return false;
    if (filters.month !== "ALL" && Number(date.slice(5, 7)) !== filters.month) return false;
    if (filters.dateFrom && date < filters.dateFrom) return false;
    if (filters.dateTo && date > filters.dateTo) return false;
    if (!search) return true;
    return [order.deposit_no, order.order_code, order.customer_name, order.customer_phone, order.team_name,
      order.work_category_label, getOrderWorkCategoryLabel(order.work_category, categoryOptions), asset.fileName]
      .join(" ").toLocaleLowerCase().includes(search);
  });
}

export function buildDepositAssetExportName(asset: DepositAsset) {
  const safe = (value: string) => value.replace(/[^a-z0-9_+-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  const extension = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif)$/i.exec(asset.fileName)?.[1].toLowerCase()
    || /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif)$/i.exec(fileNameFromUrl(asset.url))?.[1].toLowerCase() || "jpg";
  const orderCode = safe(asset.order.order_code || "deposit");
  const deposit = safe(asset.order.deposit_no || "deposit");
  const id = safe(asset.order.id);
  return `${orderCode}-${deposit}-${id}-${asset.product}-${String(asset.itemIndex + 1).padStart(2, "0")}.${extension}`;
}
