/**
 * DEV-ONLY — never import this file outside of src/dev/
 *
 * One-click dev login. Clerk's bot/CAPTCHA protection silently blocks
 * programmatic password sign-in (`needs_client_trust`) and even real form
 * submissions inside the Replit preview iframe, so neither
 * `signIn.create({ identifier, password })` nor driving Clerk's <SignIn>
 * widget reliably completes the login.
 *
 * Instead we redeem a server-issued sign-in token ("ticket"): the DEV-only
 * `POST /api/dev/sign-in-ticket` endpoint mints one with Clerk's secret key,
 * and the Core 3 `signIn.ticket({ ticket })` + `signIn.finalize()` flow
 * completes the session in one click — no password, no CAPTCHA. Works from the
 * landing page and the sign-in page alike, since it never touches Clerk's UI form.
 */
import React, { useState } from "react";
import { useSignIn } from "@clerk/react";
import { useLocation } from "wouter";

const TEST_USERS = [
  {
    email: "magic.employee@example.com",
    password: "Test@Magic123!",
    role: "EMPLOYEE",
    label: "ພະນັກງານ",
    colorClass:
      "border-muted-foreground/50 text-muted-foreground hover:border-muted-foreground",
  },
  {
    email: "magic.manager@example.com",
    password: "Test@Magic123!",
    role: "PRESIDENT",
    label: "ປະທານ",
    colorClass: "border-warning/60 text-warning hover:border-warning",
  },
  {
    email: "magic.finance@example.com",
    password: "Test@Magic123!",
    role: "FINANCE",
    label: "ການເງິນ",
    colorClass: "border-success/60 text-success hover:border-success",
  },
  {
    email: "magic.admin@example.com",
    password: "Test@Magic123!",
    role: "ADMIN",
    label: "ແອດມິນ",
    colorClass: "border-primary/60 text-primary hover:border-primary",
  },
  {
    email: "magic.superadmin@example.com",
    password: "Test@Magic123!",
    role: "SUPER_ADMIN",
    label: "ຊູເປີ",
    colorClass: "border-primary text-primary hover:border-primary/80",
  },
  {
    email: "magic.external@example.com",
    password: "Test@Magic123!",
    role: "EXTERNAL",
    label: "ພາຍນອກ",
    colorClass: "border-blue-400/60 text-blue-400 hover:border-blue-400",
  },
] as const;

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

export default function TestUserPanel() {
  const [, setLocation] = useLocation();
  const { signIn } = useSignIn();
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [failed, setFailed] = useState<TestUser | null>(null);

  const login = async (user: TestUser) => {
    if (!signIn || activeRole) return;
    setActiveRole(user.role);
    setFailed(null);

    try {
      // Same-origin relative path: the shared proxy routes /api/* to the
      // api-server (this is how the generated API client reaches it too).
      const res = await fetch("/api/dev/sign-in-ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: user.role }),
      });
      if (!res.ok) {
        throw new Error(`ticket request failed: ${res.status}`);
      }
      const { ticket } = (await res.json()) as { ticket: string };

      // Core 3 (SignInFuture) ticket flow: ticket() performs the sign-in,
      // finalize() converts the completed sign-in into an active session.
      const { error: ticketError } = await signIn.ticket({ ticket });
      if (ticketError) {
        throw ticketError;
      }
      const { error: finalizeError } = await signIn.finalize();
      if (finalizeError) {
        throw finalizeError;
      }
      setLocation("/dashboard");
    } catch (err) {
      console.error("[dev] one-click login failed", err);
      setActiveRole(null);
      setFailed(user);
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
            onClick={() => login(u)}
            disabled={!signIn || activeRole !== null}
            title={u.email}
            className={`flex flex-col items-center gap-1 p-3 rounded border text-xs font-semibold transition-all active:scale-95 disabled:opacity-60 ${u.colorClass} ${activeRole === u.role ? "ring-1 ring-current opacity-80" : ""}`}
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
      {failed && (
        <div className="mt-3 p-3 rounded border border-border bg-muted/30 text-[11px] space-y-1.5">
          <p className="text-muted-foreground text-center mb-1">
            One-click login ບໍ່ສຳເລັດ — ໃຊ້ຂໍ້ມູນນີ້ login ດ້ວຍຕົນເອງ:
          </p>
          <CopyField label="Email" value={failed.email} />
          <CopyField label="Password" value={failed.password} />
        </div>
      )}
    </div>
  );
}
