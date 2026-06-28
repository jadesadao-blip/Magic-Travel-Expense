import React, { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { PanelLeftClose, PanelLeftOpen, LogOut, ChevronRight } from "lucide-react";
import { useClerk } from "@clerk/react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useGetCurrentUser, useListTrips, getListTripsQueryKey } from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";
import { adminNavGroups } from "@/config/adminNavItems";
import type { NavItem } from "@/config/adminNavItems";
import { useI18n } from "@/i18n";

interface AdminSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export default function AdminSidebar({
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
}: AdminSidebarProps) {
  const [location, setLocation] = useLocation();
  const { t } = useI18n();
  const { data: user } = useGetCurrentUser();
  const { signOut } = useClerk();
  const role = user?.role as "ADMIN" | "SUPER_ADMIN" | undefined;
  const roleLabel = role === "SUPER_ADMIN" ? t.nav.admin.roleSuperAdmin : t.nav.admin.roleAdmin;

  const { data: tripsPage } = useListTrips(undefined, {
    query: { queryKey: getListTripsQueryKey(), enabled: !!user },
  });
  const pendingCount = (tripsPage?.data ?? [] as Trip[]).filter(
    (t: Trip) => t.status === "SUBMITTED"
  ).length;

  const badgeCounts: Record<string, number> = {
    trips_pending: pendingCount,
    approvals_pending: pendingCount,
  };

  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseMobile();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  function isActive(href: string) {
    return location === href || (href !== "/dashboard" && location.startsWith(href));
  }

  function NavItemRow({ item }: { item: NavItem }) {
    if (!role || !item.roles.includes(role)) return null;
    const active = isActive(item.href);
    const badge = item.badge ? badgeCounts[item.badge] : 0;
    const label = t.nav.admin[item.labelKey];

    const inner = (
      <Link href={item.href} onClick={onCloseMobile}>
        <div
          className={cn(
            "relative flex items-center gap-3 px-3 py-2 rounded-sm cursor-pointer transition-all duration-150 group",
            "hover:bg-sidebar-accent",
            active
              ? "bg-sidebar-accent border-l-2 border-primary text-primary"
              : "text-sidebar-foreground/70 border-l-2 border-transparent"
          )}
        >
          <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "")} />
          {!collapsed && (
            <span className="text-sm font-medium truncate flex-1">{label}</span>
          )}
          {!collapsed && badge > 0 && (
            <span
              data-testid={item.badge ? `nav-badge-${item.badge}` : undefined}
              className="ml-auto min-w-[20px] h-5 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold px-1.5 leading-none"
            >
              {badge > 99 ? "99+" : badge}
            </span>
          )}
          {collapsed && badge > 0 && (
            <span
              data-testid={item.badge ? `nav-badge-${item.badge}` : undefined}
              className="absolute top-1 right-1 w-2 h-2 rounded-full bg-primary"
            />
          )}
        </div>
      </Link>
    );

    if (collapsed) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>{inner}</TooltipTrigger>
          <TooltipContent side="right" className="flex items-center gap-2">
            {label}
            {badge > 0 && (
              <span className="min-w-[20px] h-5 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold px-1.5 leading-none">
                {badge > 99 ? "99+" : badge}
              </span>
            )}
          </TooltipContent>
        </Tooltip>
      );
    }

    return inner;
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-sidebar border-r border-sidebar-border overflow-hidden">
      {/* Logo */}
      <div className={cn("flex items-center gap-3 px-3 py-4 border-b border-sidebar-border shrink-0", collapsed ? "justify-center" : "")}>
        <div className="w-8 h-8 rounded bg-primary text-primary-foreground flex items-center justify-center text-sm font-black shrink-0">
          MT
        </div>
        {!collapsed && (
          <div className="overflow-hidden">
            <p className="text-sm font-bold text-sidebar-foreground truncate leading-tight">MagicTravel</p>
            <p className="text-[10px] text-muted-foreground truncate leading-tight">{roleLabel}</p>
          </div>
        )}
      </div>

      {/* Toggle button */}
      <button
        onClick={onToggleCollapse}
        className={cn(
          "flex items-center gap-2 px-3 py-2.5 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors border-b border-sidebar-border shrink-0",
          collapsed ? "justify-center" : ""
        )}
      >
        {collapsed
          ? <PanelLeftOpen className="h-4 w-4" />
          : <>
              <PanelLeftClose className="h-4 w-4" />
              <span className="text-xs">{t.nav.admin.collapseMenu}</span>
            </>
        }
      </button>

      {/* Nav groups */}
      <div className="flex-1 overflow-y-auto py-2 space-y-4">
        {adminNavGroups.map((group) => {
          const visibleItems = group.items.filter(
            (item) => role && item.roles.includes(role)
          );
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.labelKey}>
              {!collapsed && (
                <p className="px-4 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                  {t.nav.admin[group.labelKey]}
                </p>
              )}
              {collapsed && <div className="mx-3 border-t border-sidebar-border/50 mb-1" />}
              <div className="px-2 space-y-0.5">
                {visibleItems.map((item) => (
                  <NavItemRow key={item.href} item={item} />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="border-t border-sidebar-border shrink-0 p-2">
        {!collapsed && user && (
          <div className="flex items-center gap-2 px-2 py-1.5 mb-1">
            <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold shrink-0">
              {user.fullName?.charAt(0) ?? "U"}
            </div>
            <div className="overflow-hidden flex-1">
              <p className="text-xs font-medium text-sidebar-foreground truncate leading-tight">{user.fullName}</p>
              <p className="text-[10px] text-muted-foreground truncate leading-tight">{roleLabel}</p>
            </div>
          </div>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => signOut(() => setLocation("/sign-in"))}
              className={cn(
                "w-full flex items-center gap-2 px-3 py-2 rounded-sm text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors text-sm",
                collapsed ? "justify-center" : ""
              )}
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{t.nav.admin.signOut}</span>}
              {!collapsed && <ChevronRight className="h-3 w-3 ml-auto opacity-40" />}
            </button>
          </TooltipTrigger>
          {collapsed && (
            <TooltipContent side="right">{t.nav.admin.signOut}</TooltipContent>
          )}
        </Tooltip>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Sidebar — desktop: always visible; mobile: drawer overlay */}
      <aside
        className={cn(
          "fixed top-0 left-0 h-full z-50 transition-all duration-200 ease-in-out",
          "md:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        )}
        style={{ width: collapsed ? 64 : 220 }}
      >
        {sidebarContent}
      </aside>
    </>
  );
}
