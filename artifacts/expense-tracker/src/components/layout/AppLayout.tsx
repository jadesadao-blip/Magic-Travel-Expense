import React from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, Plane, Settings as SettingsIcon, ShieldCheck, Users, ClipboardCheck, Layers, Tag, Wallet, TableProperties, LayoutTemplate, FileDown, FileSpreadsheet, Trash2 } from "lucide-react";
import { useGetCurrentUser, useListTrips, getListTripsQueryKey } from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
import AdminLayout from "./AdminLayout";
import NotificationBell from "./NotificationBell";
import LanguageToggle from "@/components/LanguageToggle";
import { useI18n } from "@/i18n";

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
  const { t } = useI18n();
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

  const navItems = [
    { href: "/dashboard", label: t.nav.home, icon: LayoutDashboard },
    { href: "/trips", label: t.nav.trips, icon: Plane },
    ...(isManager
      ? [{ href: "/approvals", label: t.nav.approvals, icon: ClipboardCheck, badge: pendingApprovalCount }]
      : []),
    ...(canSeeAdvancesLedger
      ? [{ href: "/advances", label: t.nav.advances, icon: Wallet }]
      : []),
    ...(canBatchExport
      ? [
          { href: "/batch-export", label: t.nav.exportBatch, icon: FileDown },
          { href: "/finance/export", label: t.nav.exportExcel, icon: FileSpreadsheet },
        ]
      : []),
    { href: "/settings", label: t.nav.settings, icon: SettingsIcon },
    ...(user?.role === "ADMIN"
      ? [
          { href: "/admin/categories", label: t.nav.categories, icon: ShieldCheck },
          { href: "/admin/users", label: t.nav.users, icon: Users },
          { href: "/admin/levels", label: t.nav.levels, icon: Layers },
          { href: "/admin/advance-cash", label: t.nav.advanceCash, icon: Tag },
          { href: "/admin/templates", label: t.nav.templates, icon: LayoutTemplate },
          { href: "/admin/company-settings", label: t.nav.companySettings, icon: ShieldCheck },
          { href: "/admin/deleted", label: t.nav.deleted, icon: Trash2 },
        ]
      : []),
    ...(user?.role === "SUPER_ADMIN"
      ? [
          { href: "/admin/allowances", label: t.nav.rates, icon: TableProperties },
          { href: "/admin/company-settings", label: t.nav.companySettings, icon: ShieldCheck },
          { href: "/admin/deleted", label: t.nav.deleted, icon: Trash2 },
        ]
      : []),
  ];

  const bottomBarItems = navItems.slice(0, 5);
  const settingsInBottomBar = bottomBarItems.some((i) => i.href === "/settings");

  return (
    <div className="relative min-h-[100dvh] flex flex-col">
      {/* Top Header - Desktop only */}
      <header className="relative z-10 hidden md:flex h-16 items-center px-8 border-b bg-card">
        <div className="flex items-center gap-2 text-primary font-bold text-xl">
          <img src="/logo.png" alt="MTE" className="h-8 w-8 rounded-lg" />
          MagicTravel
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
        <div className="ml-auto flex items-center gap-2">
          <LanguageToggle />
          <NotificationBell />
        </div>
      </header>

      {/* Mobile top bar — language toggle only. The bottom "Settings" tab is
          the single entry point to Settings; a top gear is rendered ONLY for
          roles whose nav items overflow the 5-slot bottom bar (e.g. FINANCE),
          where Settings would otherwise be unreachable on mobile. */}
      <div className="relative z-10 md:hidden flex items-center justify-end gap-1 h-12 px-4 border-b bg-card">
        <LanguageToggle />
        {!settingsInBottomBar && (
          <Link href="/settings">
            <span
              data-testid="nav-mobile-top-settings"
              aria-label={t.nav.settings}
              className={`flex items-center justify-center p-2 rounded-full transition-colors ${
                location.startsWith("/settings") ? "bg-primary/10 text-primary" : "text-muted-foreground"
              }`}
            >
              <SettingsIcon className="h-5 w-5" />
            </span>
          </Link>
        )}
      </div>

      {/* Main Content */}
      <main className="relative z-10 flex-1 overflow-y-auto pb-20 md:pb-0">
        <div className="max-w-7xl mx-auto w-full p-4 md:p-6">
          {children}
        </div>
      </main>

      {/* Bottom Tab Bar - Mobile only (cap to 5 items so labels fit at 390px) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-card border-t flex justify-around items-center px-4 pb-safe shadow-[0_-4px_12px_rgba(0,0,0,0.02)] z-50">
        {bottomBarItems.map((item) => {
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
