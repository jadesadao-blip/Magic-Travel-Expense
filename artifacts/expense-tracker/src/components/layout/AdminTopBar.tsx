import React from "react";
import { useLocation, Link } from "wouter";
import { Menu, Bell, ChevronRight, User, Settings, LogOut } from "lucide-react";
import { useClerk } from "@clerk/clerk-react";
import { useQuery } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useGetCurrentUser, customFetch } from "@workspace/api-client-react";
import { allNavItems } from "@/config/adminNavItems";

interface AdminTopBarProps {
  onToggleMobile: () => void;
}

const routeLabels: Record<string, string> = {
  "/dashboard": "ໜ້າຫຼັກ",
  "/trips": "ການເດີນທາງ",
  "/approvals": "ການອະນຸມັດ",
  "/advances": "ລາຍການຜູ້ເບີກ",
  "/batch-export": "Batch Export",
  "/finance/export": "ສໍ່ຈ່ອກ Excel",
  "/admin/users": "ຜູ້ໃຊ້",
  "/admin/levels": "ລະດັບພະນັກງານ",
  "/admin/categories": "ໝວດໝູ່ຄ່າໃຊ້ຈ່າຍ",
  "/admin/templates": "ແບບການເດີນທາງ",
  "/admin/allowances": "ອັດຕາ Per Diem",
  "/admin/company-settings": "ຕັ້ງຄ່າລະບົບ",
  "/admin/advance-cash": "ເງິນສົດລ່ວງໜ້າ",
  "/admin/deleted": "ລາຍການລຶບ",
  "/settings": "ຕັ້ງຄ່າ",
};

function getBreadcrumb(location: string): string {
  if (routeLabels[location]) return routeLabels[location];
  const match = allNavItems.find(
    (item) => location !== "/dashboard" && location.startsWith(item.href)
  );
  return match?.label ?? "ໜ້າຫຼັກ";
}

export default function AdminTopBar({ onToggleMobile }: AdminTopBarProps) {
  const [location, setLocation] = useLocation();
  const { data: user } = useGetCurrentUser();
  const { signOut } = useClerk();

  const { data: notifData } = useQuery<{ unreadCount: number }>({
    queryKey: ["notifications", "unreadCount"],
    queryFn: () =>
      customFetch<Response>("/api/notifications?is_read=false&limit=1").then((r) => r.json()),
    refetchInterval: 30_000,
    enabled: !!user,
  });
  const unreadCount = notifData?.unreadCount ?? 0;
  const breadcrumb = getBreadcrumb(location);

  return (
    <header className="sticky top-0 z-30 h-12 flex items-center px-4 gap-3 bg-card border-b border-border shrink-0">
      {/* Mobile hamburger */}
      <button
        onClick={onToggleMobile}
        className="md:hidden flex items-center justify-center w-8 h-8 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
        aria-label="ເປີດເມນູ"
      >
        <Menu className="h-4 w-4" />
      </button>

      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm min-w-0">
        <span className="text-muted-foreground hidden sm:inline">Magic Expense</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 hidden sm:inline" />
        <span className="font-medium text-foreground truncate">{breadcrumb}</span>
      </div>

      <div className="ml-auto flex items-center gap-1">
        {/* Notification bell */}
        <Link href="/dashboard">
          <button
            className="relative flex items-center justify-center w-8 h-8 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
            aria-label="ການແຈ້ງເຕືອນ"
            data-testid="notification-bell"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span
                data-testid="notification-unread-badge"
                className="absolute top-1 right-1 w-2 h-2 rounded-full bg-destructive"
              />
            )}
          </button>
        </Link>

        {/* Avatar dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center justify-center w-8 h-8 rounded-full bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity ml-1">
              {user?.fullName?.charAt(0) ?? "U"}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <div className="px-2 py-1.5 border-b border-border mb-1">
              <p className="text-xs font-medium truncate">{user?.fullName}</p>
              <p className="text-[10px] text-muted-foreground truncate">{user?.email}</p>
            </div>
            <DropdownMenuItem onClick={() => setLocation("/settings")} className="gap-2 cursor-pointer">
              <User className="h-3.5 w-3.5" />
              ໂປຣໄຟລ
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setLocation("/admin/company-settings")} className="gap-2 cursor-pointer">
              <Settings className="h-3.5 w-3.5" />
              ຕັ້ງຄ່າ
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => signOut(() => setLocation("/sign-in"))}
              className="gap-2 cursor-pointer text-destructive focus:text-destructive"
            >
              <LogOut className="h-3.5 w-3.5" />
              ອອກຈາກລະບົບ
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
