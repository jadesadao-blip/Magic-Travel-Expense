import React, { useEffect, useRef } from "react";
import { ClerkProvider, SignIn, SignUp, SignedIn, SignedOut, useClerk } from "@clerk/clerk-react";
import { shadcn } from "@clerk/themes";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";

import AppLayout from "@/components/layout/AppLayout";
import GlobalAddExpense from "@/components/GlobalAddExpense";
import Dashboard from "@/pages/dashboard";
import Settings from "@/pages/settings";
import Onboarding from "@/pages/onboarding";
import TripsList from "@/pages/trips/list";
import TripNew from "@/pages/trips/new";
import TripDetail from "@/pages/trips/detail";
import TripSummary from "@/pages/trips/summary";
import NotFound from "@/pages/not-found";
import AdminCategories from "@/pages/admin/categories";
import AdminUsers from "@/pages/admin/users";
import AdminLevels from "@/pages/admin/levels";
import AdminAdvanceCash from "@/pages/admin/advanceCash";
import ApprovalsPage from "@/pages/approvals";

// ---------------------------------------------------------------------------
// Dev-only components
//
// These are loaded via dynamic import so Vite/Rollup can dead-code-eliminate
// the entire branch (including the import path strings) when building for
// production.  Neither the component code nor the TEST_USERS credentials will
// appear in the production bundle.
//
// All dev helpers live under src/dev/ — import from @dev/* only here, and
// always wrap in `import.meta.env.DEV` so the boundary stays explicit.
// ---------------------------------------------------------------------------
const DevTestUserPanel: React.ComponentType | null = import.meta.env.DEV
  ? React.lazy(() => import("@dev/TestUserPanel"))
  : null;

const DevTestStatusWidget: React.ComponentType | null = import.meta.env.DEV
  ? React.lazy(() => import("@dev/TestStatusWidget"))
  : null;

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
    colorTextOnPrimaryBackground: "#000000",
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


const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Never retry 4xx errors — they won't self-resolve and cause infinite
      // loading spinners while TanStack Query keeps the query in "pending" state.
      retry: (failureCount, error) => {
        const status =
          error != null &&
          typeof error === "object" &&
          "status" in error &&
          typeof (error as { status: unknown }).status === "number"
            ? (error as { status: number }).status
            : null;
        if (status !== null && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
    },
  },
});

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

function UserProvisioner({ children }: { children: React.ReactNode }) {
  useGetCurrentUser({ query: { retry: false, queryKey: getGetCurrentUserQueryKey() } });
  return <>{children}</>;
}

function OnboardingGuard({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user && !user.department) {
    return <Redirect to="/onboarding" />;
  }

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
          {DevTestUserPanel && (
            <React.Suspense fallback={null}>
              <DevTestUserPanel />
            </React.Suspense>
          )}
        </div>
      </SignedOut>
    </>
  );
}

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 py-8 gap-0">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
      {DevTestUserPanel && (
        <React.Suspense fallback={null}>
          <DevTestUserPanel />
        </React.Suspense>
      )}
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
      <Switch>
        <Route path="/onboarding" component={Onboarding} />
        <Route>
          <OnboardingGuard>
            <AppLayout>
              <Switch>
                <Route path="/dashboard" component={Dashboard} />
                <Route path="/trips" component={TripsList} />
                <Route path="/trips/new" component={TripNew} />
                <Route path="/trips/:id" component={TripDetail} />
                <Route path="/trips/:id/summary" component={TripSummary} />
                <Route path="/settings" component={Settings} />
                <Route path="/approvals" component={ApprovalsPage} />
                <Route path="/admin/categories" component={AdminCategories} />
                <Route path="/admin/users" component={AdminUsers} />
                <Route path="/admin/levels" component={AdminLevels} />
                <Route path="/admin/advance-cash" component={AdminAdvanceCash} />
                <Route component={NotFound} />
              </Switch>
            </AppLayout>
            <GlobalAddExpense />
          </OnboardingGuard>
        </Route>
      </Switch>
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
          {DevTestStatusWidget && (
            <SignedIn>
              <React.Suspense fallback={null}>
                <DevTestStatusWidget />
              </React.Suspense>
            </SignedIn>
          )}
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
