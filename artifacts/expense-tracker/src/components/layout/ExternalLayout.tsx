import React from "react";
import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { Plane, LogOut } from "lucide-react";
import { useI18n } from "@/i18n";
import LanguageToggle from "@/components/LanguageToggle";
import { TravelBackground } from "@/components/auth/TravelBackground";

interface ExternalLayoutProps {
  children: React.ReactNode;
}

export default function ExternalLayout({ children }: ExternalLayoutProps) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { t } = useI18n();

  const isActive =
    location === "/external" || location.startsWith("/external/trips");

  return (
    <div className="relative min-h-[100dvh] flex flex-col bg-background">
      <TravelBackground />
      <header className="relative z-10 flex h-16 items-center px-4 md:px-8 border-b bg-card">
        <div className="flex items-center gap-2 text-primary font-bold text-xl">
          <img src="/logo.png" alt="MTE" className="h-8 w-8 rounded-lg" />
          MagicTravel
        </div>
        <nav className="ml-6 md:ml-10 flex gap-6">
          <Link href="/external">
            <span
              data-testid="nav-external-trips"
              className={`relative flex items-center gap-2 text-sm font-medium transition-colors hover:text-primary ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <Plane className="h-4 w-4" />
              {t.external.brandNav}
            </span>
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LanguageToggle />
          <button
            onClick={() => signOut()}
            data-testid="button-external-signout"
            className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary transition-colors"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">{t.external.signOut}</span>
          </button>
        </div>
      </header>

      <main className="relative z-10 flex-1 overflow-y-auto pb-10">
        <div className="max-w-5xl mx-auto w-full p-4 md:p-6">{children}</div>
      </main>
    </div>
  );
}
