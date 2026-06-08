import React from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, Plane, Settings as SettingsIcon, ShieldCheck, Users } from "lucide-react";
import { useGetCurrentUser } from "@workspace/api-client-react";

interface AppLayoutProps {
  children: React.ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const [location] = useLocation();
  const { data: user } = useGetCurrentUser();

  const navItems = [
    { href: "/dashboard", label: "ໜ້າຫຼັກ", icon: LayoutDashboard },
    { href: "/trips", label: "ການເດີນທາງ", icon: Plane },
    { href: "/settings", label: "ຕັ້ງຄ່າ", icon: SettingsIcon },
    ...(user?.role === "ADMIN"
      ? [
          { href: "/admin/categories", label: "ໝວດໝູ່", icon: ShieldCheck },
          { href: "/admin/users", label: "ຜູ້ໃຊ້", icon: Users },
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
                  className={`flex items-center gap-2 text-sm font-medium transition-colors hover:text-primary ${
                    isActive ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>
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
                className="flex flex-col items-center justify-center gap-1 min-w-[56px]"
              >
                <div
                  className={`flex items-center justify-center p-1.5 rounded-full transition-colors ${
                    isActive ? "bg-primary/10 text-primary" : "text-muted-foreground"
                  }`}
                >
                  <item.icon className={`h-5 w-5 ${isActive ? "stroke-[2.5px]" : "stroke-2"}`} />
                </div>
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
