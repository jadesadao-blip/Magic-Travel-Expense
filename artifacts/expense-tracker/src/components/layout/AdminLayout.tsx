import React, { useState, useCallback } from "react";
import { cn } from "@/lib/utils";
import AdminSidebar from "./AdminSidebar";
import AdminTopBar from "./AdminTopBar";
import { TravelBackground } from "@/components/auth/TravelBackground";

interface AdminLayoutProps {
  children: React.ReactNode;
}

function getInitialCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  const stored = localStorage.getItem("sidebar_collapsed");
  if (stored !== null) return stored === "true";
  return window.innerWidth < 1024;
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const [collapsed, setCollapsed] = useState(getInitialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleToggleCollapse = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("sidebar_collapsed", String(next));
      return next;
    });
  }, []);

  const handleCloseMobile = useCallback(() => setMobileOpen(false), []);
  const handleToggleMobile = useCallback(() => setMobileOpen((prev) => !prev), []);

  return (
    <div className="relative min-h-[100dvh] bg-background">
      <TravelBackground />
      <AdminSidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onToggleCollapse={handleToggleCollapse}
        onCloseMobile={handleCloseMobile}
      />

      {/* Main content area — offset by sidebar width on md+ (mobile: sidebar is overlay, no margin) */}
      <div
        className={cn(
          "relative z-10 flex flex-col min-h-[100dvh] transition-[margin-left] duration-200 ease-in-out",
          collapsed ? "md:ml-16" : "md:ml-[220px]"
        )}
      >
        <AdminTopBar onToggleMobile={handleToggleMobile} />
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-7xl mx-auto w-full p-4 md:p-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
