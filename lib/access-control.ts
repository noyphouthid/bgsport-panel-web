import { findAccessPermissionKey, getAccessPermissionMode, resolvePermissionMode, type UserPermissionSettings } from "@/lib/user-permissions";

export type AppRole = "superadmin" | "admin" | "manager" | "staff" | "graphic" | "production" | "accountant" | "agent";

type RouteRule = {
  prefix: string;
  roles: AppRole[];
};

const ALL_ROLES: AppRole[] = ["superadmin", "admin", "manager", "staff", "graphic", "production", "accountant"];
const ROLE_LOCKED_PATHS = [
  "/reports/agent-sales",
  "/factory-deposit-orders/agents",
  "/factory-production-queue",
  "/reports/admin-sales",
  "/reports/design-phone-status",
  "/reports/data-export",
  "/reports/monthly-close",
  "/reports/income-expense",
  "/profit-split",
  "/money",
  "/settings/bank-accounts",
];
const STAFF_ALLOWED_PATHS = new Set([
  "/factory-deposit-orders",
  "/factory-deposit-orders/new",
  "/factory-deposit-orders/assets",
  // Print-only: staff download, print and confirm printing of agent deposits.
  "/factory-deposit-orders/agents",
  "/inventory-qr",
  "/factory-receipts",
  "/factory-receipts/orders",
  "/shipments",
  "/shipments/branches",
  "/shipments/deposits",
  "/shipments/deposits/scan",
  "/shipments/notes",
  "/shipments/cod",
  "/shipments/transport-note",
  "/shipments/orders",
]);

// An agent's page boundary cannot be expanded by employee permission overrides.
const AGENT_ALLOWED_PATHS = new Set([
  "/orders", "/orders/new", "/order-alerts", "/design-queue",
  "/design-queue/completed", "/design-queue/assets",
  "/quotations", "/quotations/new", "/factory-deposit-orders",
  "/factory-deposit-orders/new",
  "/factory-deposit-orders/assets",
  "/factory-receipts/orders", "/shipments", "/shipments/notes",
  // Own sales and commission only; the API never returns other agents or rates.
  "/reports/agent-sales",
]);

const ROUTE_RULES: RouteRule[] = [
  { prefix: "/reports/agent-sales", roles: ["superadmin", "manager", "accountant"] },
  // Only a superadmin reviews, approves and converts agent deposits; staff get a
  // print-only view through STAFF_ALLOWED_PATHS.
  { prefix: "/factory-deposit-orders/agents", roles: ["superadmin"] },
  { prefix: "/users", roles: ["superadmin"] },
  // The owner's own profit split and savings funds.
  { prefix: "/profit-split", roles: ["superadmin"] },
  // Cash and bank money: the owner only.
  { prefix: "/money", roles: ["superadmin"] },
  { prefix: "/settings/bank-accounts", roles: ["superadmin"] },
  // Superadmin by default; others only when granted in /users/permissions.
  { prefix: "/settings/delivery-locations", roles: ["superadmin"] },
  { prefix: "/shipments/approvals", roles: ["superadmin"] },
  { prefix: "/imports", roles: ["superadmin", "manager"] },
  { prefix: "/fabric", roles: ["superadmin", "manager"] },
  { prefix: "/order-code-types", roles: ["superadmin", "manager"] },
  { prefix: "/settings", roles: ["superadmin", "manager"] },
  { prefix: "/payments", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/factory-payments", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/design-queue", roles: ["superadmin", "admin", "manager", "staff", "graphic"] },
  { prefix: "/shirt-catalog", roles: ["superadmin", "admin", "manager"] },
  { prefix: "/factory-deposit-orders", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  // The overview board shows every worker's jobs.
  { prefix: "/factory-production-queue/board", roles: ["superadmin"] },
  { prefix: "/factory-production-queue", roles: ["superadmin", "production"] },
  { prefix: "/order-alerts", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  { prefix: "/inventory-qr", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  { prefix: "/factory-receipts", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  { prefix: "/shipments", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  { prefix: "/change-requests", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  // Production workers scan their own sheets; managers review the monthly totals.
  { prefix: "/reports/production-scan", roles: ["superadmin", "manager", "production"] },
  { prefix: "/reports/graphic-work", roles: ["superadmin", "manager"] },
  { prefix: "/reports/factory-imports", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/shipped-orders", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/admin-sales", roles: ["superadmin", "admin", "manager"] },
  { prefix: "/reports/design-phone-status", roles: ["superadmin", "admin", "manager"] },
  { prefix: "/reports/data-export", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/monthly-close", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/order-activity", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/income-expense", roles: ["superadmin"] },
  { prefix: "/reports/sales-profit", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/order-status-payments", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/orders", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/factory-payments", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports/sale-admin", roles: ["superadmin", "manager", "accountant"] },
  { prefix: "/reports", roles: ["superadmin", "admin", "manager", "accountant"] },
  { prefix: "/quotations", roles: ["superadmin", "admin", "manager", "staff"] },
  { prefix: "/orders/new", roles: ["superadmin", "admin", "manager", "staff"] },
  { prefix: "/orders", roles: ["superadmin", "admin", "manager", "staff", "accountant"] },
  { prefix: "/dashboard", roles: ALL_ROLES },
];

function normalizePathname(pathname: string) {
  if (!pathname) return "/";
  if (pathname === "/") return "/";
  return pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

function matchesPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isRoleLockedPath(pathname: string) {
  return ROLE_LOCKED_PATHS.some((prefix) => matchesPrefix(normalizePathname(pathname), prefix));
}

export function getDefaultPathForRole(role: AppRole) {
  if (role === "agent") return "/orders";
  if (role === "staff") return "/inventory-qr";
  if (role === "production") return "/factory-production-queue/my-work";
  return "/dashboard";
}

export function canAccessPath(pathname: string, role: AppRole, permissionSettings?: UserPermissionSettings | null) {
  const normalizedPath = normalizePathname(pathname);
  if (role === "superadmin") return true;
  if (role === "agent") {
    const allowed = AGENT_ALLOWED_PATHS.has(normalizedPath) || /^\/orders\/[^/]+\/edit$/.test(normalizedPath);
    if (!allowed) return false;
    const key = findAccessPermissionKey(normalizedPath);
    return !key || getAccessPermissionMode(permissionSettings, key) !== "deny";
  }
  // Salaries and personal documents: an accountant only once a superadmin
  // grants the page, and no other role even with an override.
  if (matchesPrefix(normalizedPath, "/personnel")) {
    const key = findAccessPermissionKey(normalizedPath);
    return role === "accountant" && !!key && getAccessPermissionMode(permissionSettings, key) === "allow";
  }
  if (matchesPrefix(normalizedPath, "/shirt-catalog") && !["admin", "manager", "staff", "graphic"].includes(role)) return false;
  const accessKey = findAccessPermissionKey(normalizedPath);

  let baseAllowed = false;
  if (role === "staff") {
    baseAllowed = STAFF_ALLOWED_PATHS.has(normalizedPath);
  } else {
    const matched = ROUTE_RULES.find((rule) => matchesPrefix(normalizedPath, rule.prefix));
    baseAllowed = matched ? matched.roles.includes(role) : false;
  }

  if (isRoleLockedPath(normalizedPath)) {
    return baseAllowed;
  }

  if (!accessKey) return baseAllowed;
  return resolvePermissionMode(getAccessPermissionMode(permissionSettings, accessKey), baseAllowed);
}
