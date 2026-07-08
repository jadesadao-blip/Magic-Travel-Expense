import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Plane, LogOut, User } from "lucide-react";
import { useI18n } from "@/i18n";
import LanguageToggle from "@/components/LanguageToggle";
import UserAvatar from "@/components/UserAvatar";
import ExternalProfileModal from "@/components/ExternalProfileModal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ExternalLayoutProps {
  children: React.ReactNode;
}

export default function ExternalLayout({ children }: ExternalLayoutProps) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { t } = useI18n();
  const { data: user } = useGetCurrentUser();
  const [profileOpen, setProfileOpen] = useState(false);

  const isActive =
    location === "/external" || location.startsWith("/external/trips");

  return (
    <div className="relative min-h-[100dvh] flex flex-col">
      <header className="relative z-10 flex h-16 items-center gap-3 px-3 sm:px-6 md:px-8 border-b bg-card">
        <div className="flex shrink-0 items-center gap-2 text-primary font-bold text-lg sm:text-xl">
          <img src="/logo.png" alt="MTE" className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg" />
          <span className="hidden sm:inline">MagicTravel</span>
        </div>
        <nav className="flex shrink-0">
          <Link href="/external">
            <span
              data-testid="nav-external-trips"
              className={`relative flex items-center gap-1.5 whitespace-nowrap text-sm font-medium transition-colors hover:text-primary ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <Plane className="h-4 w-4 shrink-0" />
              {t.external.brandNav}
            </span>
          </Link>
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <LanguageToggle />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                data-testid="button-external-avatar-menu"
                className="flex items-center rounded-full outline-none ring-offset-2 transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={t.external.profile}
              >
                <UserAvatar
                  userId={user?.id}
                  name={user?.fullName ?? ""}
                  hasAvatar={!!user?.avatarUrl}
                  size={36}
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                data-testid="menu-external-profile"
                className="gap-2"
                onSelect={() => setProfileOpen(true)}
              >
                <User className="h-4 w-4" />
                {t.external.profile}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                data-testid="button-external-signout"
                className="gap-2"
                onSelect={() => signOut()}
              >
                <LogOut className="h-4 w-4" />
                {t.external.signOut}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="relative z-10 flex-1 overflow-y-auto pb-10">
        <div className="max-w-5xl mx-auto w-full p-4 md:p-6">{children}</div>
      </main>

      <ExternalProfileModal open={profileOpen} onOpenChange={setProfileOpen} />
    </div>
  );
}
