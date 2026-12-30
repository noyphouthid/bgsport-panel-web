// Shared by the sidebar and the employee page-permission catalog.
export type NavigationIcon =
  | "LayoutDashboard"
  | "ClipboardList"
  | "BellRing"
  | "Palette"
  | "Globe"
  | "Images"
  | "ReceiptText"
  | "Factory"
  | "FileSpreadsheet"
  | "Wallet"
  | "HandCoins"
  | "Banknote"
  | "Settings2"
  | "Users"
  | "QrCode"
  | "PackagePlus"
  | "Truck"
  | "MapPin"
  | "ScanLine"
  | "PackageCheck"
  | "CheckCheck"
  | "History"
  | "ClipboardCheck"
  | "Clock3"
  | "PiggyBank";

export type NavLinkItem = {
  type: "link";
  href: `/${string}`;
  label: string;
  icon: NavigationIcon;
};

export type NavGroupItem = {
  type: "group";
  label: string;
  icon: NavigationIcon;
  items: NavLinkItem[];
};

export type NavItem = NavLinkItem | NavGroupItem;

export const APP_NAVIGATION: NavItem[] = [
  { type: "link", href: "/dashboard", label: "ໜ້າຫຼັກ", icon: "LayoutDashboard" },
  { type: "link", href: "/orders", label: "ລາຍການອໍເດີ", icon: "ClipboardList" },
  { type: "link", href: "/order-alerts", label: "ແຈ້ງເຕືອນອໍເດີ", icon: "BellRing" },
  { type: "link", href: "/design-queue", label: "ຄິວອອກແບບ", icon: "Palette" },
  {
    type: "group",
    label: "ຈັດການໜ້າເວັບໄຊ໌",
    icon: "Globe",
    items: [
      { type: "link", href: "/design-queue/assets", label: "ຄັງຮູບເສື້ອ", icon: "Images" },
      { type: "link", href: "/factory-deposit-orders/assets", label: "Export ຮູບໃບມັດຈຳ", icon: "Images" },
      { type: "link", href: "/shirt-catalog", label: "ເຜີຍແຜ່ແບບເສື້ອ", icon: "Images" },
      { type: "link", href: "/shirt-catalog/reviews", label: "ລີວິວສິນຄ້າຈິງ", icon: "Images" },
      { type: "link", href: "/shirt-catalog/fabrics", label: "ລາຍການຜ້າໜ້າຮ້ານ", icon: "Images" },
      { type: "link", href: "/shirt-catalog/collars", label: "ປະເພດຄໍເສື້ອ", icon: "Images" },
    ],
  },
  { type: "link", href: "/quotations", label: "ໃບປະເມີນລາຄາ", icon: "ReceiptText" },
  { type: "link", href: "/factory-deposit-orders", label: "ມັດຈຳສັ່ງຜະລິດ", icon: "ReceiptText" },
  { type: "link", href: "/factory-deposit-orders/agents", label: "ມັດຈຳຈາກຕົວແທນ", icon: "ReceiptText" },
  { type: "link", href: "/factory-production-queue", label: "ຄິວວາງຜະລິດ", icon: "Factory" },
  { type: "link", href: "/factory-production-queue/records", label: "ລາຍການວາງຜະລິດ", icon: "ClipboardList" },
  { type: "link", href: "/factory-production-queue/activity", label: "ສະຫຼຸບການວາງຜະລິດ", icon: "FileSpreadsheet" },
  {
    type: "group",
    label: "ໜ້າລາຍງານ",
    icon: "FileSpreadsheet",
    items: [
      { type: "link", href: "/reports/sales-profit", label: "ລາຍງານຍອດຂາຍ-ກຳໄລ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/income-expense", label: "ບັນຊີລາຍຮັບ-ລາຍຈ່າຍ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/monthly-close", label: "ປິດຍອດຂາຍ-ກຳໄລປະຈໍາເດືອນ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/order-status-payments", label: "ລາຍງານຕິດຕາມອໍເດີ-ການຊຳລະ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/orders", label: "ລາຍງານອໍເດີ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/order-alerts", label: "ລາຍງານອໍເດີ້ເກີນກຳນົດ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/order-activity", label: "Statement ການແກ້ໄຂອໍເດີ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/customer-delivery", label: "ລາຍງານຈັດສົ່ງລູກຄ້າ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/transport-bills", label: "ລາຍງານໃບບິນຂົນສົ່ງ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/factory-payments", label: "ລາຍງານຈ່າຍໂຮງງານ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/data-export", label: "ລາຍງານດຶງຂໍ້ມູນ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/admin-sales", label: "ລາຍງານຍອດຂາຍແອັດມິນ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/agent-sales", label: "ຍອດຂາຍ-ຄ່າຄອມຕົວແທນ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/production-scan", label: "ລາຍງານຍອດວາງຜະລິດ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/graphic-work", label: "ລາຍງານກຣາຟິກ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/factory-imports", label: "ລາຍງານການນຳເຂົ້າສິນຄ້າ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/shipped-orders", label: "ລາຍງານການຈັດສົ່ງສິນຄ້າ", icon: "FileSpreadsheet" },
      { type: "link", href: "/reports/design-phone-status", label: "ລາຍງານເບີຄິວອອກແບບ", icon: "FileSpreadsheet" },
    ],
  },
  { type: "link", href: "/payments", label: "ບັນຊີການຊຳລະເງິນ", icon: "Wallet" },
  {
    type: "group",
    label: "ບຸກຄະລາກອນ",
    icon: "Users",
    items: [
      { type: "link", href: "/personnel/departments", label: "ພະແນກ", icon: "Factory" },
      { type: "link", href: "/personnel/employees", label: "ພະນັກງານ", icon: "Users" },
      { type: "link", href: "/personnel/payroll", label: "ເງິນເດືອນ", icon: "Banknote" },
      { type: "link", href: "/personnel/benefits", label: "ຜົນປະໂຫຍດ", icon: "HandCoins" },
      { type: "link", href: "/personnel/summary", label: "ສະຫຼຸບເງິນເດືອນ", icon: "FileSpreadsheet" },
    ],
  },
  { type: "link", href: "/factory-payments", label: "ຊຳລະຄ່າໂຮງງານແບບກຸ່ມ", icon: "Wallet" },
  { type: "link", href: "/profit-split", label: "ແບ່ງກຳໄລ", icon: "PiggyBank" },
  { type: "link", href: "/money", label: "ຍອດເງິນສົດ-ເງິນໂອນ", icon: "Wallet" },
  {
    type: "group",
    label: "ຕັ້ງຄ່າ",
    icon: "Settings2",
    items: [
      { type: "link", href: "/imports", label: "ນຳເຂົ້າ Excel", icon: "FileSpreadsheet" },
      { type: "link", href: "/users", label: "ຕັ້ງຄ່າຜູ້ໃຊ້", icon: "Users" },
      { type: "link", href: "/fabric", label: "ລາຄາຜ້າ", icon: "Banknote" },
      { type: "link", href: "/order-code-types", label: "ປະເພດລະຫັດ", icon: "Settings2" },
      { type: "link", href: "/settings/shop", label: "ຂໍ້ມູນຮ້ານ", icon: "Settings2" },
      { type: "link", href: "/settings/collars", label: "ລາຍການຄໍເສື້ອບວກເພີ່ມ", icon: "Settings2" },
      { type: "link", href: "/settings/production-collars", label: "ເພີ່ມຄໍເສື້ອ", icon: "Settings2" },
      { type: "link", href: "/settings/work-categories", label: "ປະເພດງານ", icon: "Settings2" },
      { type: "link", href: "/settings/shipping-branches", label: "ຈັດການຂໍ້ມູນການຈັດສົ່ງ", icon: "Truck" },
      { type: "link", href: "/settings/bank-accounts", label: "ບັນຊີເງິນສົດ-ທະນາຄານ", icon: "Banknote" },
      { type: "link", href: "/settings/delivery-locations", label: "ກວດເມືອງ-ແຂວງຈັດສົ່ງ", icon: "Settings2" },
    ],
  },
  { type: "link", href: "/inventory-qr", label: "ສ້າງ QR", icon: "QrCode" },
  { type: "link", href: "/factory-receipts", label: "ຮັບສິນຄ້າເຂົ້າ", icon: "PackagePlus" },
  { type: "link", href: "/factory-receipts/orders", label: "ລາຍການອໍເດີນຳເຂົ້າ", icon: "ClipboardList" },
  { type: "link", href: "/shipments", label: "ຈັດສົ່ງສິນຄ້າ", icon: "Truck" },
  { type: "link", href: "/shipments/branches", label: "ທີ່ຢູ່ສາຂາຂົນສົ່ງ", icon: "MapPin" },
  { type: "link", href: "/shipments/notes", label: "ລາຍການໃບຝາກເຄື່ອງ", icon: "ReceiptText" },
  { type: "link", href: "/shipments/cod", label: "ລາຍການ COD", icon: "Banknote" },
  { type: "link", href: "/shipments/deposits/scan", label: "ສະແກນຢືນຢັນຝາກ", icon: "ScanLine" },
  { type: "link", href: "/shipments/deposits", label: "ລາຍການຝາກສຳເລັດ", icon: "PackageCheck" },
  { type: "link", href: "/shipments/approvals", label: "ອະນຸມັດສົ່ງມອບ", icon: "CheckCheck" },
  { type: "link", href: "/shipments/approvals/history", label: "ປະຫວັດອະນຸມັດສົ່ງມອບ", icon: "History" },
  { type: "link", href: "/shipments/orders", label: "ລາຍການອໍເດີຈັດສົ່ງ", icon: "ClipboardCheck" },
  { type: "link", href: "/change-requests", label: "ຄຳຂໍລໍຖ້າອະນຸມັດ", icon: "Clock3" },
];

