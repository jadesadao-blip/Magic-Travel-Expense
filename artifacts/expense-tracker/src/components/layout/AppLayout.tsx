import React from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, Plane, Settings as SettingsIcon, ShieldCheck, Users, ClipboardCheck, Layers, Tag, Wallet, TableProperties, Bell, LayoutTemplate, FileDown, FileSpreadsheet, Trash2 } from "lucide-react";
import { useGetCurrentUser, useListTrips, getListTripsQueryKey, customFetch } from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import AdminLayout from "./AdminLayout";

interface AppLayoutProps {
  children: React.ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const { data: currentUser } = useGetCurrentUser();
  const role = currentUser?.role;

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return <AdminLayout>{children}</AdminLayout>;
  }

  return <TopNavLayout>{children}</TopNavLayout>;
}

function TopNavLayout({ children }: AppLayoutProps) {
  const [location] = useLocation();
  const { data: user } = useGetCurrentUser();
  const isManager = user?.role === "PRESIDENT" || user?.role === "ADMIN";
  const canSeeAdvancesLedger =
    user?.role === "PRESIDENT" || user?.role === "FINANCE" || user?.role === "ADMIN";
  const canBatchExport =
    user?.role === "FINANCE" || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  const { data: tripsPage } = useListTrips(undefined, {
    query: { queryKey: getListTripsQueryKey(), enabled: isManager },
  });
  const pendingApprovalCount = isManager
    ? (tripsPage?.data ?? [] as Trip[]).filter((t: Trip) => t.status === "SUBMITTED").length
    : 0;

  const { data: notifData } = useQuery<{ unreadCount: number }>({
    queryKey: ["notifications", "unreadCount"],
    queryFn: () =>
      customFetch<Response>("/api/notifications?is_read=false&limit=1").then((r) => r.json()),
    refetchInterval: 30_000,
    enabled: !!user,
  });
  const unreadNotifCount = notifData?.unreadCount ?? 0;

  const navItems = [
    { href: "/dashboard", label: "ໜ້າຫຼັກ", icon: LayoutDashboard },
    { href: "/trips", label: "ການເດີນທາງ", icon: Plane },
    ...(isManager
      ? [{ href: "/approvals", label: "ການອະນຸມັດ", icon: ClipboardCheck, badge: pendingApprovalCount }]
      : []),
    ...(canSeeAdvancesLedger
      ? [{ href: "/advances", label: "ລາຍການຜູ້ເບີກເງິນ", icon: Wallet }]
      : []),
    ...(canBatchExport
      ? [
          { href: "/batch-export", label: "Batch Export", icon: FileDown },
          { href: "/finance/export", label: "ສົ່ງອອກ Excel", icon: FileSpreadsheet },
        ]
      : []),
    { href: "/settings", label: "ຕັ້ງຄ່າ", icon: SettingsIcon },
    ...(user?.role === "ADMIN"
      ? [
          { href: "/admin/categories", label: "ໝວດໝູ່", icon: ShieldCheck },
          { href: "/admin/users", label: "ຜູ້ໃຊ້", icon: Users },
          { href: "/admin/levels", label: "ລະດັບ", icon: Layers },
          { href: "/admin/advance-cash", label: "ເງິນແຮ", icon: Tag },
          { href: "/admin/templates", label: "ແມ່ແບບ", icon: LayoutTemplate },
          { href: "/admin/company-settings", label: "ຕັ້ງຄ່າລະບົບ", icon: ShieldCheck },
          { href: "/admin/deleted", label: "ລຶບແລ້ວ", icon: Trash2 },
        ]
      : []),
    ...(user?.role === "SUPER_ADMIN"
      ? [
          { href: "/admin/allowances", label: "ອັດຕາ", icon: TableProperties },
          { href: "/admin/company-settings", label: "ຕັ້ງຄ່າລະບົບ", icon: ShieldCheck },
          { href: "/admin/deleted", label: "ລຶບແລ້ວ", icon: Trash2 },
        ]
      : []),
  ];

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background">
      {/* Top Header - Desktop only */}
      <header className="hidden md:flex h-16 items-center px-8 border-b bg-card">
        <div className="flex items-center gap-2 text-primary font-bold text-xl">
          <div className="w-8 h-8 rounded bg-primary text-primary-foreground flex items-center justify-center text-sm">
            MT
          </div>
          Magic Expense
        </div>
        <nav className="ml-10 flex gap-6">
          {navItems.map((item) => {
            const isActive = location === item.href || (item.href !== "/dashboard" && location.startsWith(item.href));
            return (
              <Link key={item.href} href={item.href}>
                <span
                  data-testid={`nav-desktop-${item.href.replace(/\//g, "")}`}
                  className={`relative flex items-center gap-2 text-sm font-medium transition-colors hover:text-primary ${
                    isActive ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                  {"badge" in item && (item.badge as number) > 0 && (
                    <span className="absolute -top-2 -right-3 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-warning text-[10px] font-bold text-black px-1 leading-none">
                      {item.badge as number}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center">
          <div className="relative" data-testid="notification-bell">
            <Bell className="h-5 w-5 text-muted-foreground" />
            {unreadNotifCount > 0 && (
              <span
                data-testid="notification-unread-badge"
                className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-destructive text-[9px] font-bold text-white px-1 leading-none"
              >
                {unreadNotifCount > 99 ? "99+" : unreadNotifCount}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto pb-20 md:pb-0">
        <div className="max-w-7xl mx-auto w-full p-4 md:p-6">
          {children}
        </div>
      </main>

      {/* Bottom Tab Bar - Mobile only */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-card border-t flex justify-around items-center px-4 pb-safe shadow-[0_-4px_12px_rgba(0,0,0,0.02)] z-50">
        {navItems.map((item) => {
          const isActive = location === item.href || (item.href !== "/dashboard" && location.startsWith(item.href));
          return (
            <Link key={item.href} href={item.href}>
              <div
                data-testid={`nav-mobile-${item.href.replace(/\//g, "")}`}
                className="relative flex flex-col items-center justify-center gap-1 min-w-[56px]"
              >
                <div
                  className={`flex items-center justify-center p-1.5 rounded-full transition-colors ${
                    isActive ? "bg-primary/10 text-primary" : "text-muted-foreground"
                  }`}
                >
                  <item.icon className={`h-5 w-5 ${isActive ? "stroke-[2.5px]" : "stroke-2"}`} />
                </div>
                {"badge" in item && (item.badge as number) > 0 && (
                  <span className="absolute top-0 right-1 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-warning text-[9px] font-bold text-black px-1 leading-none">
                    {item.badge as number}
                  </span>
                )}
                <span className={`text-[10px] font-medium ${isActive ? "text-primary" : "text-muted-foreground"}`}>
                  {item.label}
                </span>
              </div>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
