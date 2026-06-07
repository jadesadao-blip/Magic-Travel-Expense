import React, { useEffect, useRef, useState } from "react";
import { ClerkProvider, SignIn, SignUp, SignedIn, SignedOut, useClerk } from "@clerk/clerk-react";
import { shadcn } from "@clerk/themes";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import TestStatusWidget from "@/components/TestStatusWidget";
import { useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";

import AppLayout from "@/components/layout/AppLayout";
import Dashboard from "@/pages/dashboard";
import Settings from "@/pages/settings";
import TripsList from "@/pages/trips/list";
import TripNew from "@/pages/trips/new";
import TripDetail from "@/pages/trips/detail";
import TripSummary from "@/pages/trips/summary";
import NotFound from "@/pages/not-found";

const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  variables: {
    colorPrimary: "#E8FF00",
    colorBackground: "#000000",
    colorText: "#FFFFFF",
    colorTextSecondary: "#A0A0A0",
    colorInputBackground: "#1a1a1a",
    colorInputText: "#FFFFFF",
    colorNeutral: "#FFFFFF",
    fontFamily: "'Noto Sans Lao', 'Inter', sans-serif",
    borderRadius: "4px",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "!bg-[#121212] border border-[#292929] rounded w-[440px] max-w-full overflow-hidden shadow-lg",
  },
};

/* ── Test-user quick-login (DEV only) ─────────────────────────────────── */
const TEST_USERS = [
  {
    email: "magic.employee@example.com",
    password: "Test@Magic123!",
    role: "EMPLOYEE",
    label: "ພະນັກງານ",
    colorClass: "border-muted-foreground/50 text-muted-foreground hover:border-muted-foreground",
  },
  {
    email: "magic.manager@example.com",
    password: "Test@Magic123!",
    role: "MANAGER",
    label: "ຜູ້ຈັດການ",
    colorClass: "border-warning/60 text-warning hover:border-warning",
  },
  {
    email: "magic.finance@example.com",
    password: "Test@Magic123!",
    role: "FINANCE",
    label: "ການເງິນ",
    colorClass: "border-success/60 text-success hover:border-success",
  },
] as const;

const DEV_HINT_KEY = "dev-login-hint";

type TestUser = (typeof TEST_USERS)[number];

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground w-16 shrink-0">{label}:</span>
      <code className="flex-1 truncate text-foreground">{value}</code>
      <button
        onClick={copy}
        className="shrink-0 px-1.5 py-0.5 rounded border border-border text-[10px] hover:bg-muted transition-colors"
      >
        {copied ? "✓" : "Copy"}
      </button>
    </div>
  );
}

function TestUserPanel() {
  const [, setLocation] = useLocation();
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [hint, setHint] = useState<TestUser | null>(null);

  /** Fills Clerk's two-step sign-in form via DOM native-value-setter trick. */
  const autoFill = React.useCallback((user: TestUser) => {
    setActiveRole(user.role);
    setHint(user);

    const nativeSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;

    function fill(el: HTMLInputElement, val: string) {
      nativeSetter.call(el, val);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.focus();
    }

    function clickSubmit() {
      const btn = document.querySelector<HTMLButtonElement>(
        "form button[type='submit'], button[data-localization-key$='actionButton']",
      );
      btn?.click();
    }

    /** Returns true if the password step is already visible and was filled. */
    function tryFillPassword(): boolean {
      const pw = document.querySelector<HTMLInputElement>("input[type='password']");
      if (!pw) return false;
      fill(pw, user.password);
      setTimeout(clickSubmit, 200);
      setTimeout(() => setActiveRole(null), 800);
      return true;
    }

    setTimeout(() => {
      // Already on password step?
      if (tryFillPassword()) return;

      const identifier = document.querySelector<HTMLInputElement>(
        "input[name='identifier'], input[type='email']",
      );
      if (!identifier) {
        setActiveRole(null);
        return;
      }

      // Step 1: fill identifier
      fill(identifier, user.email);

      // Watch for password field appearing after step 1 submits
      const obs = new MutationObserver(() => {
        if (tryFillPassword()) obs.disconnect();
      });
      obs.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { obs.disconnect(); setActiveRole(null); }, 7000);

      // Submit step 1
      setTimeout(clickSubmit, 200);
    }, 300);
  }, []);

  useEffect(() => {
    const stored = sessionStorage.getItem(DEV_HINT_KEY);
    if (!stored) return;
    sessionStorage.removeItem(DEV_HINT_KEY);
    const user = TEST_USERS.find((u) => u.role === stored) ?? null;
    if (user) setTimeout(() => autoFill(user), 600);
  }, [autoFill]);

  const selectRole = (user: TestUser) => {
    if (window.location.pathname.includes("/sign-in")) {
      autoFill(user);
    } else {
      sessionStorage.setItem(DEV_HINT_KEY, user.role);
      setLocation("/sign-in");
    }
  };

  return (
    <div className="w-full max-w-sm mt-6">
      <div className="flex items-center gap-2 mb-3">
        <div className="flex-1 h-px bg-border" />
        <span className="text-[10px] font-bold tracking-widest text-muted-foreground uppercase px-2">
          DEV · ທົດສອບ Role
        </span>
        <div className="flex-1 h-px bg-border" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {TEST_USERS.map((u) => (
          <button
            key={u.role}
            onClick={() => selectRole(u)}
            title={u.email}
            className={`flex flex-col items-center gap-1 p-3 rounded border text-xs font-semibold transition-all active:scale-95 ${u.colorClass} ${activeRole === u.role ? "ring-1 ring-current opacity-80" : ""}`}
          >
            {activeRole === u.role ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <span className="font-num font-extrabold tracking-tight">{u.role}</span>
            )}
            <span className="text-[10px] font-normal opacity-70">{u.label}</span>
          </button>
        ))}
      </div>
      {hint && !activeRole && (
        <div className="mt-3 p-3 rounded border border-border bg-muted/30 text-[11px] space-y-1.5">
          <p className="text-muted-foreground text-center mb-1">
            ຖ້າ auto-fill ບໍ່ສຳເລັດ, ໃຊ້ຂໍ້ມູນນີ້:
          </p>
          <CopyField label="Email" value={hint.email} />
          <CopyField label="Password" value={hint.password} />
        </div>
      )}
    </div>
  );
}

const queryClient = new QueryClient();

// Invalidate cache when Clerk user changes
function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

// Fetch user on login to provision
function UserProvisioner({ children }: { children: React.ReactNode }) {
  const { data } = useGetCurrentUser({ query: { retry: false, queryKey: getGetCurrentUserQueryKey() } });
  return <>{children}</>;
}

function HomeRedirect() {
  return (
    <>
      <SignedIn>
        <Redirect to="/dashboard" />
      </SignedIn>
      <SignedOut>
        <div className="min-h-screen flex flex-col items-center justify-center bg-background p-6 text-center">
          <div className="w-16 h-16 bg-primary rounded-sm mb-6 shadow-[0_0_24px_-2px_hsl(var(--primary)/0.6)] flex items-center justify-center">
            <span className="text-primary-foreground font-black text-2xl font-num">MT</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-4">Magic Expense Tracker</h1>
          <p className="text-muted-foreground max-w-sm mb-8 leading-relaxed">
            ແອັບບັນທຶກຄ່າໃຊ້ຈ່າຍການເດີນທາງທີ່ໄວ້ໃຈໄດ້. ບັນທຶກທຸກລາຍຈ່າຍຢ່າງຊັດເຈນ ແລະ ງ່າຍດາຍ.
          </p>
          <a href={`${basePath}/sign-in`} className="bg-primary text-primary-foreground hover:bg-primary/90 px-8 py-3 rounded-full font-bold shadow-md transition-all active:scale-95">
            ເຂົ້າສູ່ລະບົບ (Sign In)
          </a>
          {import.meta.env.DEV && <TestUserPanel />}
        </div>
      </SignedOut>
    </>
  );
}

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 py-8 gap-0">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
      {import.meta.env.DEV && <TestUserPanel />}
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-muted/30 px-4 py-8">
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </div>
  );
}

function ProtectedRoutes() {
  return (
    <UserProvisioner>
      <AppLayout>
        <Switch>
          <Route path="/dashboard" component={Dashboard} />
          <Route path="/trips" component={TripsList} />
          <Route path="/trips/new" component={TripNew} />
          <Route path="/trips/:id" component={TripDetail} />
          <Route path="/trips/:id/summary" component={TripSummary} />
          <Route path="/settings" component={Settings} />
          <Route component={NotFound} />
        </Switch>
      </AppLayout>
    </UserProvisioner>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: "ຍິນດີຕ້ອນຮັບກັບມາ",
            subtitle: "ເຂົ້າສູ່ລະບົບເພື່ອຈັດການຄ່າໃຊ້ຈ່າຍ",
          },
        },
        signUp: {
          start: {
            title: "ສ້າງບັນຊີໃໝ່",
            subtitle: "ເລີ່ມຕົ້ນບັນທຶກຄ່າໃຊ້ຈ່າຍຂອງທ່ານ",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <Switch>
            <Route path="/" component={HomeRedirect} />
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route path="*">
              <SignedIn>
                <ProtectedRoutes />
              </SignedIn>
              <SignedOut>
                <Redirect to="/sign-in" />
              </SignedOut>
            </Route>
          </Switch>
          <Toaster />
          {import.meta.env.DEV && <TestStatusWidget />}
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
