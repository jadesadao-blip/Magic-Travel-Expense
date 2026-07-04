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
  Globe,
  type LucideIcon,
} from "lucide-react";

export type BadgeKey = "trips_pending" | "approvals_pending";

export type AdminLabelKey =
  | "dashboard"
  | "trips"
  | "approvals"
  | "advancesList"
  | "externalPlans"
  | "batchExport"
  | "excelExport"
  | "auditTrail"
  | "users"
  | "levels"
  | "categories"
  | "templates"
  | "perDiem"
  | "companySettings";

export type AdminGroupKey = "groupMain" | "groupFinance" | "groupSystem";

export type NavItem = {
  labelKey: AdminLabelKey;
  icon: LucideIcon;
  href: string;
  badge?: BadgeKey;
  roles: ("ADMIN" | "SUPER_ADMIN")[];
};

export type NavGroup = {
  labelKey: AdminGroupKey;
  items: NavItem[];
};

export const adminNavGroups: NavGroup[] = [
  {
    labelKey: "groupMain",
    items: [
      { labelKey: "dashboard",     icon: LayoutDashboard, href: "/dashboard",              roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "trips",         icon: Plane,           href: "/trips",                 roles: ["ADMIN", "SUPER_ADMIN"], badge: "trips_pending" },
      { labelKey: "approvals",     icon: CheckSquare,     href: "/approvals",             roles: ["ADMIN", "SUPER_ADMIN"], badge: "approvals_pending" },
      { labelKey: "advancesList",  icon: FileText,        href: "/advances",              roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "externalPlans", icon: Globe,           href: "/admin/external-plans",  roles: ["ADMIN", "SUPER_ADMIN"] },
    ],
  },
  {
    labelKey: "groupFinance",
    items: [
      { labelKey: "batchExport",   icon: Download,        href: "/batch-export",          roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "excelExport",   icon: FileSpreadsheet, href: "/finance/export",        roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "auditTrail",    icon: ClipboardList,   href: "/admin/audit-trail",     roles: ["ADMIN", "SUPER_ADMIN"] },
    ],
  },
  {
    labelKey: "groupSystem",
    items: [
      { labelKey: "users",            icon: Users,           href: "/admin/users",           roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "levels",           icon: Award,           href: "/admin/levels",          roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "categories",       icon: Tag,             href: "/admin/categories",      roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "templates",        icon: LayoutTemplate,  href: "/admin/templates",       roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "perDiem",          icon: DollarSign,      href: "/admin/allowances",      roles: ["ADMIN", "SUPER_ADMIN"] },
      { labelKey: "companySettings",  icon: Settings,        href: "/admin/company-settings", roles: ["ADMIN", "SUPER_ADMIN"] },
    ],
  },
];

export const allNavItems: NavItem[] = adminNavGroups.flatMap((g) => g.items);
