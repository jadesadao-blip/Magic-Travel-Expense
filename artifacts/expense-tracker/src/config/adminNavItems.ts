import {
  LayoutDashboard,
  Plane,
  CheckSquare,
  FileText,
  Download,
  FileSpreadsheet,
  Users,
  Award,
  Tag,
  LayoutTemplate,
  DollarSign,
  Settings,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";

export type BadgeKey = "trips_pending" | "approvals_pending";

export type NavItem = {
  label: string;
  icon: LucideIcon;
  href: string;
  badge?: BadgeKey;
  roles: ("ADMIN" | "SUPER_ADMIN")[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const adminNavGroups: NavGroup[] = [
  {
    label: "ຫຼັກ",
    items: [
      { label: "ໜ້າຫຼັກ",          icon: LayoutDashboard, href: "/dashboard",              roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ການເດີນທາງ",       icon: Plane,           href: "/trips",                 roles: ["ADMIN", "SUPER_ADMIN"], badge: "trips_pending" },
      { label: "ການອະນຸມັດ",       icon: CheckSquare,     href: "/approvals",             roles: ["ADMIN", "SUPER_ADMIN"], badge: "approvals_pending" },
      { label: "ລາຍການຜູ້ເບີກ",   icon: FileText,        href: "/advances",              roles: ["ADMIN", "SUPER_ADMIN"] },
    ],
  },
  {
    label: "ການເງິນ",
    items: [
      { label: "Batch Export",      icon: Download,        href: "/batch-export",          roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ສໍ່ຈ່ອກ Excel",     icon: FileSpreadsheet, href: "/finance/export",        roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "Audit Trail",       icon: ClipboardList,   href: "/admin/audit-trail",     roles: ["ADMIN", "SUPER_ADMIN"] },
    ],
  },
  {
    label: "ຈັດການລະບົບ",
    items: [
      { label: "ຜູ້ໃຊ້",            icon: Users,           href: "/admin/users",           roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ລະດັບພະນັກງານ",    icon: Award,           href: "/admin/levels",          roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ໝວດໝູ່ຄ່າໃຊ້ຈ່າຍ", icon: Tag,             href: "/admin/categories",      roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ແບບການເດີນທາງ",    icon: LayoutTemplate,  href: "/admin/templates",       roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ອັດຕາ Per Diem",   icon: DollarSign,      href: "/admin/allowances",      roles: ["ADMIN", "SUPER_ADMIN"] },
      { label: "ຕັ້ງຄ່າລະບົບ",     icon: Settings,        href: "/admin/company-settings", roles: ["ADMIN", "SUPER_ADMIN"] },
    ],
  },
];

export const allNavItems: NavItem[] = adminNavGroups.flatMap((g) => g.items);
