import React, { useEffect, useRef } from "react";
import { ClerkProvider, SignIn, SignUp, Show, ClerkLoading, ClerkLoaded, useClerk, useAuth } from "@clerk/react";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, QueryCache, MutationCache, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { toast } from "@/hooks/use-toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGetCurrentUser, getGetCurrentUserQueryKey, setAuthTokenGetter } from "@workspace/api-client-react";

import AppLayout from "@/components/layout/AppLayout";
import ExternalLayout from "@/components/layout/ExternalLayout";
import ErrorBoundary from "@/components/ErrorBoundary";
import { LanguageProvider, useI18n, type Locale } from "@/i18n";
import { getStoredLanguage } from "@/lib/storage";
import GlobalAddExpense from "@/components/GlobalAddExpense";
import ProfileSetupGate from "@/components/ProfileSetupGate";
import ExternalTripsList from "@/pages/external/list";
import ExternalTripNew from "@/pages/external/new";
import ExternalTripDetail from "@/pages/external/detail";
import Dashboard from "@/pages/dashboard";
import Settings from "@/pages/settings";
import Onboarding from "@/pages/onboarding";
import TripsList from "@/pages/trips/list";
import TripNew from "@/pages/trips/new";
import TripDetail from "@/pages/trips/detail";
import TripSummary from "@/pages/trips/summary";
import AdminCategories from "@/pages/admin/categories";
import AdminUsers from "@/pages/admin/users";
import AdminLevels from "@/pages/admin/levels";
import AdminAdvanceCash from "@/pages/admin/advanceCash";
import { TravelBackground } from "@/components/auth/TravelBackground";
import AdminAllowances from "@/pages/admin/allowances";
import AdminTemplates from "@/pages/admin/templates";
import AdminDeletedRecords from "@/pages/admin/deletedRecords";
import AdminCompanySettings from "@/pages/admin/companySettings";
import AdminAuditTrail from "@/pages/admin/auditTrail";
import AdminExternalPlans from "@/pages/admin/externalPlans";
import ApprovalsPage from "@/pages/approvals";
import AdvancesPage from "@/pages/advances";
import BatchExportPage from "@/pages/batch-export";
import FinanceExportPage from "@/pages/finance/export";
import PrivacyPolicy from "@/pages/privacy";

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

// Inline of @clerk/shared publishableKeyFromHost — resolves pk_live_ key from
// the production hostname so the app talks to the live Clerk instance, not dev.
// In dev, the fallback key is pk_test_ so it short-circuits and returns it as-is.
const _CLERK_DEV_SUFFIXES = [".lcl.dev", ".lclstage.dev", ".lclclerk.com"];
const _CLERK_DEV_FAPI_RE =
  /^(([a-z]+)-){2}([0-9]{1,2})\.clerk\.accounts([a-z.]*)(dev|com)$/i;
function _buildClerkPubKey(frontendApi: string): string {
  const prefix =
    _CLERK_DEV_FAPI_RE.test(frontendApi) ||
    (frontendApi.startsWith("clerk.") &&
      _CLERK_DEV_SUFFIXES.some((s) => frontendApi.endsWith(s)))
      ? "pk_test_"
      : "pk_live_";
  return `${prefix}${btoa(`${frontendApi}$`).replace(/=+$/, "")}`;
}
function _publishableKeyFromHost(host: string, fallbackKey?: string): string {
  if (fallbackKey && (fallbackKey.startsWith("pk_test_") || fallbackKey.startsWith("test_")))
    return fallbackKey;
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  if (!hostname) throw new Error("Clerk: host must not be empty.");
  return _buildClerkPubKey(`clerk.${hostname}`);
}

const clerkPubKey = _publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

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


// ---------------------------------------------------------------------------
// Global session-expiry handling
//
// When the Clerk session runs out, every customFetch-based call starts failing
// with an ApiError 401. Instead of letting each page render its own generic
// red error, a single cache-level handler detects the first 401, shows one
// "session expired — sign in again" toast, and signs the user out so they land
// back on the sign-in form. The `_sessionExpiryNotified` flag ensures a burst
// of concurrent 401s (every mounted query failing at once) produces exactly
// one toast + one sign-out, and is reset once a user is signed in again.
// ---------------------------------------------------------------------------
let _onSessionExpired: (() => void) | null = null;
let _sessionExpiryNotified = false;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  _onSessionExpired = handler;
}

export function resetSessionExpiryNotice(): void {
  _sessionExpiryNotified = false;
}

function handleGlobalQueryError(error: unknown): void {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  if (status !== 401) return;
  if (_sessionExpiryNotified) return;
  _sessionExpiryNotified = true;
  _onSessionExpired?.();
}

// Exported for tests only — the session-expiry funnel is verified against the
// real cache-level onError wiring.
export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleGlobalQueryError }),
  mutationCache: new MutationCache({ onError: handleGlobalQueryError }),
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
      // Disable refetch on window focus — in Replit's iframe preview the focus
      // event fires very frequently, causing hundreds of requests per minute
      // whenever queries are in an error state (e.g. while Clerk refreshes tokens).
      refetchOnWindowFocus: false,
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
        if (userId === null) {
          qc.clear();
        } else {
          void qc.invalidateQueries();
        }
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

function ClerkAuthTokenIntegrator() {
  const { getToken } = useAuth();
  useEffect(() => {
    setAuthTokenGetter(() => getToken());
    return () => { setAuthTokenGetter(null); };
  }, [getToken]);
  return null;
}

function SessionExpiryHandler() {
  // Registers the single global reaction to an expired session: one toast with
  // clear "session expired" copy, then sign-out back to the sign-in form. All
  // 401s from any customFetch-based query/mutation funnel here via the
  // QueryCache/MutationCache onError handlers — no page needs its own copy.
  const { signOut } = useClerk();
  const { isSignedIn } = useAuth();
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    // A fresh sign-in re-arms the notice so a later expiry fires again.
    if (isSignedIn) resetSessionExpiryNotice();
  }, [isSignedIn]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      toast({
        title: tRef.current.common.sessionExpiredTitle,
        description: tRef.current.common.sessionExpiredDesc,
        variant: "destructive",
      });
      void signOut(() => setLocation("/sign-in"));
    });
    return () => setSessionExpiredHandler(null);
  }, [signOut, setLocation]);

  return null;
}

function UserProvisioner({ children }: { children: React.ReactNode }) {
  useGetCurrentUser({ query: { retry: false, queryKey: getGetCurrentUserQueryKey() } });
  return <>{children}</>;
}

/**
 * Adopts the signed-in user's server-side languagePreference exactly once, but
 * only when the visitor has not already made an explicit local choice (empty
 * localStorage). A local toggle always wins thereafter.
 */
function LanguagePreferenceSync() {
  const { setLang } = useI18n();
  const adoptedRef = useRef(false);
  const { data: user } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });

  useEffect(() => {
    if (adoptedRef.current) return;
    if (getStoredLanguage() !== null) return;
    const pref = user?.languagePreference;
    if (pref === "lo" || pref === "en") {
      adoptedRef.current = true;
      setLang(pref as Locale);
    }
  }, [user?.languagePreference, setLang]);

  return null;
}

const ONBOARDING_PLACEHOLDER = "ຜູ້ໃຊ້ໃໝ່";

export function needsOnboarding(user: {
  fullName: string;
  department?: string | null;
  role?: string | null;
}): boolean {
  const nameMissing = !user.fullName || user.fullName === ONBOARDING_PLACEHOLDER;
  // The President sits above all departments and is never asked to pick one,
  // so a missing department must not send them back into onboarding.
  if (user.role === "PRESIDENT") {
    return nameMissing;
  }
  return !user.department || nameMissing;
}

function PendingApprovalScreen() {
  const { data: user, refetch, isFetching } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  const { signOut } = useClerk();
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const p = t.app.pending;

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="flex flex-col items-center gap-4">
          <img src="/logo.png" alt="Magic Travel Expense Manager" className="h-20 w-20 rounded-2xl" />
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">{p.title}</h1>
            <p className="text-sm text-muted-foreground">
              {p.subtitle}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-amber-500/15 flex items-center justify-center shrink-0 mt-0.5">
              <span className="text-amber-500 text-sm font-bold">!</span>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold">{p.statusHeading}</p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {p.nameLabel} <span className="font-medium text-foreground">{user?.fullName}</span>
                <br />
                {p.deptLabel} <span className="font-medium text-foreground">{user?.department ?? "—"}</span>
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground border-t border-border pt-3">
            {p.instructions}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="w-full h-11 rounded-xl bg-primary text-primary-foreground font-bold text-base flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50"
          >
            {isFetching ? (
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : null}
            {p.checkStatus}
          </button>
          <button
            onClick={() => signOut(() => setLocation("/sign-in"))}
            className="w-full h-10 rounded-xl border border-border text-sm text-muted-foreground hover:bg-muted transition-colors"
          >
            {p.signOut}
          </button>
        </div>
      </div>
    </div>
  );
}

function FullScreenSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function LoadFailedScreen({ onRetry }: { onRetry: () => void }) {
  // Branded fallback: even when /api/me fails, the page must still look like
  // the system home — logo + app name — and offer a path back to the login
  // screen, never a bare error on a black background.
  const { t } = useI18n();
  const { signOut } = useClerk();
  const [, setLocation] = useLocation();
  return (
    <div
      data-testid="screen-load-failed"
      className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background px-6 text-center"
    >
      <div className="flex flex-col items-center gap-4">
        <div className="relative">
          <div className="absolute inset-0 rounded-3xl bg-primary/20 blur-2xl scale-125" />
          <img
            src="/logo.png"
            alt="Magic Travel Expense Manager"
            className="relative h-20 w-20 rounded-3xl shadow-2xl border border-primary/30"
          />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            AIDC · ລະບົບການເດີນທາງ
          </p>
          <h1 className="text-xl font-bold text-foreground">Magic Travel Expense Manager</h1>
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">{t.common.loadFailed}</p>
        <p className="text-sm text-muted-foreground">{t.common.genericLoadHint}</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        <button
          onClick={onRetry}
          data-testid="button-retry-load"
          className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 active:scale-95 transition-all"
        >
          {t.common.retry}
        </button>
        <button
          onClick={() => void signOut(() => setLocation("/sign-in"))}
          data-testid="button-go-to-login"
          className="inline-flex h-10 items-center justify-center rounded-xl border border-border px-5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
        >
          {t.common.goToLogin}
        </button>
      </div>
    </div>
  );
}

function isAuthError(error: unknown): boolean {
  const status = (error as { status?: number } | null | undefined)?.status;
  return status === 401 || status === 403;
}

// Transient failures (server restarting, network hiccup) get a couple of
// automatic retries before the failure screen shows; auth errors never retry
// so the re-auth redirect stays immediate.
function retryTransientOnly(failureCount: number, error: unknown): boolean {
  return !isAuthError(error) && failureCount < 2;
}

function ReauthScreen() {
  // A persistent auth failure (e.g. a desynced session token while Clerk still
  // reports signed-in) must not trap the user on a retry-only screen — sign out
  // and send them back to the sign-in form so they can re-authenticate.
  const { signOut } = useClerk();
  const [, setLocation] = useLocation();
  useEffect(() => {
    void signOut(() => setLocation("/sign-in"));
  }, [signOut, setLocation]);
  return <FullScreenSpinner />;
}

function OnboardingGuard({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading, isError, error, refetch } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: retryTransientOnly },
  });

  if (isLoading) {
    return <FullScreenSpinner />;
  }

  // A failed /api/me load must never leave the user stuck on a permanent
  // spinner. An auth failure (401/403) forces re-authentication; any other
  // failure surfaces a retry action.
  if (isError) {
    return isAuthError(error) ? (
      <ReauthScreen />
    ) : (
      <LoadFailedScreen onRetry={() => refetch()} />
    );
  }

  // Users auto-provisioned without a real name must enter it first. This
  // takes precedence over the onboarding redirect so the prompt always shows.
  if (user && user.needsProfileUpdate) {
    return <ProfileSetupGate />;
  }

  if (user && needsOnboarding(user)) {
    return <Redirect to="/onboarding" />;
  }

  if (user && user.status === "PENDING") {
    return <PendingApprovalScreen />;
  }

  return <>{children}</>;
}

function SignedInHomeRedirect() {
  // Route signed-in users by role: external users must land on their own trips
  // list (/external), never the employee dashboard. Wait for /api/me to resolve
  // so the destination is chosen from isExternal, and fall back to a retry
  // screen (not an endless spinner) if the load fails.
  const { data: user, isLoading, isError, error, refetch } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: retryTransientOnly },
  });

  if (isLoading) {
    return <FullScreenSpinner />;
  }
  if (isError) {
    return isAuthError(error) ? (
      <ReauthScreen />
    ) : (
      <LoadFailedScreen onRetry={() => refetch()} />
    );
  }
  return <Redirect to={user?.isExternal ? "/external" : "/dashboard"} />;
}

function HomeRedirect() {
  // The main page IS the login page: signed-out visitors land straight on the
  // branded sign-in screen (logo + Clerk login form) with no splash step in
  // between. The Clerk <SignIn> uses path-based routing pinned to /sign-in, so
  // we redirect there rather than mounting the form at "/". Signed-in visitors
  // are routed by role via SignedInHomeRedirect (external → /external).
  return (
    <>
      <Show when="signed-in">
        <SignedInHomeRedirect />
      </Show>
      <Show when="signed-out">
        <Redirect to="/sign-in" />
      </Show>
    </>
  );
}

function SignInPage() {
  const { t } = useI18n();
  return (
    <div className="relative min-h-screen flex flex-col bg-background">
      {/* Branding header */}
      <div className="relative z-10 flex items-center gap-3 px-6 py-4 border-b border-border/40">
        <img src="/logo.png" alt="AIDC" className="h-8 w-8 rounded-lg" />
        <span className="text-sm font-semibold text-foreground tracking-wide">AIDC</span>
      </div>

      {/* Logo + Clerk sign-in form */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-10 gap-6">
        {/* Logo glow */}
        <div className="relative">
          <div className="absolute inset-0 rounded-3xl bg-primary/20 blur-2xl scale-125" />
          <img
            src="/logo.png"
            alt="Magic Travel Expense Manager"
            className="relative h-20 w-20 rounded-3xl shadow-2xl border border-primary/30"
          />
        </div>

        <div className="text-center space-y-1">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            AIDC · ລະບົບການເດີນທາງ
          </p>
          <h1 className="text-xl font-bold text-foreground">
            Magic Travel Expense Manager
          </h1>
          <p className="text-xs text-muted-foreground">{t.app.landing.tagline}</p>
        </div>

        <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />

        {DevTestUserPanel && (
          <React.Suspense fallback={null}>
            <DevTestUserPanel />
          </React.Suspense>
        )}
      </div>

      {/* Footer */}
      <div className="relative z-10 px-6 py-4 text-center border-t border-border/40">
        <p className="text-[10px] text-muted-foreground/60">
          © {new Date().getFullYear()} AIDC · Agricultural & Infrastructure Development Company
        </p>
      </div>
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center bg-muted/30 px-4 py-8">
      <div className="relative z-10">
        <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
      </div>
    </div>
  );
}

function ExternalRoutes() {
  const [location] = useLocation();
  return (
    <ExternalLayout>
      <ErrorBoundary resetKey={location}>
        <Switch>
          <Route path="/external" component={ExternalTripsList} />
          <Route path="/external/trips/new" component={ExternalTripNew} />
          <Route path="/external/trips/:id" component={ExternalTripDetail} />
          <Route>
            <Redirect to="/external" />
          </Route>
        </Switch>
      </ErrorBoundary>
    </ExternalLayout>
  );
}

function ExternalAwareApp() {
  const { data: user } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  if (user?.isExternal) {
    return <ExternalRoutes />;
  }
  return <EmployeeRoutes />;
}

function EmployeeRoutes() {
  const [location] = useLocation();
  return (
    <>
      <AppLayout>
              <ErrorBoundary resetKey={location}>
              <Switch>
                <Route path="/dashboard" component={Dashboard} />
                <Route path="/trips" component={TripsList} />
                <Route path="/trips/new" component={TripNew} />
                <Route path="/trips/:id" component={TripDetail} />
                <Route path="/trips/:id/summary" component={TripSummary} />
                {/* Employees can be invited onto an external (activities-based)
                    plan; they reach it through the external detail view, not the
                    per-diem trip flow. */}
                <Route path="/external/trips/:id" component={ExternalTripDetail} />
                <Route path="/settings" component={Settings} />
                <Route path="/approvals" component={ApprovalsPage} />
                <Route path="/advances" component={AdvancesPage} />
                <Route path="/admin/external-plans" component={AdminExternalPlans} />
                <Route path="/batch-export" component={BatchExportPage} />
                <Route path="/finance/export" component={FinanceExportPage} />
                <Route path="/admin/categories" component={AdminCategories} />
                <Route path="/admin/users" component={AdminUsers} />
                <Route path="/admin/levels" component={AdminLevels} />
                <Route path="/admin/advance-cash" component={AdminAdvanceCash} />
                <Route path="/admin/allowances" component={AdminAllowances} />
                <Route path="/admin/templates" component={AdminTemplates} />
                <Route path="/admin/deleted" component={AdminDeletedRecords} />
                <Route path="/admin/company-settings" component={AdminCompanySettings} />
                <Route path="/admin/audit-trail" component={AdminAuditTrail} />
                {/* Any unmatched internal path resolves to the dashboard so an
                    authenticated user is never dropped on a dead 404 link
                    (mirrors ExternalRoutes redirecting to /external). */}
                <Route>
                  <Redirect to="/dashboard" />
                </Route>
              </Switch>
              </ErrorBoundary>
            </AppLayout>
            <GlobalAddExpense />
    </>
  );
}

function ProtectedRoutes() {
  return (
    <UserProvisioner>
      <Switch>
        <Route path="/onboarding" component={Onboarding} />
        <Route>
          <OnboardingGuard>
            <ExternalAwareApp />
          </OnboardingGuard>
        </Route>
      </Switch>
    </UserProvisioner>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const c = t.app.clerk;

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
            title: c.signInTitle,
            subtitle: c.signInSubtitle,
          },
        },
        signUp: {
          start: {
            title: c.signUpTitle,
            subtitle: c.signUpSubtitle,
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <ClerkAuthTokenIntegrator />
        <SessionExpiryHandler />
        <LanguagePreferenceSync />
        <TooltipProvider>
          <Switch>
            <Route path="/" component={HomeRedirect} />
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route path="/privacy" component={PrivacyPolicy} />
            <Route path="*">
              <ClerkLoading>
                <div className="flex min-h-screen items-center justify-center bg-background">
                  <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              </ClerkLoading>
              <ClerkLoaded>
                <Show when="signed-in">
                  <ProtectedRoutes />
                </Show>
                <Show when="signed-out">
                  <Redirect to="/sign-in" />
                </Show>
              </ClerkLoaded>
            </Route>
          </Switch>
          <Toaster />
          {DevTestStatusWidget && (
            <Show when="signed-in">
              <React.Suspense fallback={null}>
                <DevTestStatusWidget />
              </React.Suspense>
            </Show>
          )}
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <LanguageProvider>
        <TravelBackground />
        <ClerkProviderWithRoutes />
      </LanguageProvider>
    </WouterRouter>
  );
}

export default App;
