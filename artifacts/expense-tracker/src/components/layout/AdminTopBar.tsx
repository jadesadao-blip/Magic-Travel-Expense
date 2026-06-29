import React from "react";
import { useLocation } from "wouter";
import { Menu, ChevronRight, User, Settings, LogOut } from "lucide-react";
import { useClerk, useUser } from "@clerk/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useGetCurrentUser } from "@workspace/api-client-react";
import NotificationBell from "./NotificationBell";
import LanguageToggle from "@/components/LanguageToggle";
import { allNavItems } from "@/config/adminNavItems";
import { useI18n } from "@/i18n";
import type { Strings } from "@/i18n";

interface AdminTopBarProps {
  onToggleMobile: () => void;
}

function getBreadcrumb(location: string, t: Strings): string {
  const a = t.nav.admin;
  const routeLabels: Record<string, string> = {
    "/dashboard": a.dashboard,
    "/trips": a.trips,
    "/approvals": a.approvals,
    "/advances": a.advancesList,
    "/batch-export": a.batchExport,
    "/finance/export": a.excelExport,
    "/admin/users": a.users,
    "/admin/levels": a.levels,
    "/admin/categories": a.categories,
    "/admin/templates": a.templates,
    "/admin/allowances": a.perDiem,
    "/admin/company-settings": a.companySettings,
    "/admin/advance-cash": a.advanceCash,
    "/admin/deleted": a.deleted,
    "/settings": a.settings,
  };
  if (routeLabels[location]) return routeLabels[location];
  const match = allNavItems.find(
    (item) => location !== "/dashboard" && location.startsWith(item.href)
  );
  return match ? a[match.labelKey] : a.dashboard;
}

export default function AdminTopBar({ onToggleMobile }: AdminTopBarProps) {
  const [location, setLocation] = useLocation();
  const { t } = useI18n();
  const { data: user } = useGetCurrentUser();
  const { signOut } = useClerk();
  const { user: clerkUser } = useUser();

  const avatarSrc = user?.avatarUrl ? `/api/me/avatar` : (clerkUser?.imageUrl ?? null);

  const breadcrumb = getBreadcrumb(location, t);

  return (
    <header className="sticky top-0 z-30 h-12 flex items-center px-4 gap-3 bg-card border-b border-border shrink-0">
      {/* Mobile hamburger */}
      <button
        onClick={onToggleMobile}
        className="md:hidden flex items-center justify-center w-8 h-8 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
        aria-label={t.nav.admin.openMenu}
      >
        <Menu className="h-4 w-4" />
      </button>

      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm min-w-0">
        <span className="text-muted-foreground hidden sm:inline">MagicTravel</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 hidden sm:inline" />
        <span className="font-medium text-foreground truncate">{breadcrumb}</span>
      </div>

      <div className="ml-auto flex items-center gap-1">
        <LanguageToggle />
        <NotificationBell />

        {/* Avatar dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center justify-center w-8 h-8 rounded-full overflow-hidden bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity ml-1">
              {avatarSrc ? (
                <img src={avatarSrc} alt={user?.fullName ?? ""} className="w-full h-full object-cover" />
              ) : (
                user?.fullName?.charAt(0) ?? "U"
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <div className="px-2 py-1.5 border-b border-border mb-1">
              <p className="text-xs font-medium truncate">{user?.fullName}</p>
              <p className="text-[10px] text-muted-foreground truncate">{user?.email}</p>
            </div>
            <DropdownMenuItem onClick={() => setLocation("/settings")} className="gap-2 cursor-pointer">
              <User className="h-3.5 w-3.5" />
              {t.nav.admin.profile}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setLocation("/admin/company-settings")} className="gap-2 cursor-pointer">
              <Settings className="h-3.5 w-3.5" />
              {t.nav.admin.settings}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => signOut(() => setLocation("/sign-in"))}
              className="gap-2 cursor-pointer text-destructive focus:text-destructive"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t.nav.admin.signOut}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
