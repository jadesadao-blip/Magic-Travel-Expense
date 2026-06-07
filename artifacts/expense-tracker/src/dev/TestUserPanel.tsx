/**
 * DEV-ONLY — never import this file outside of src/dev/
 *
 * One-click dev login. Programmatic Clerk sign-in (`useSignIn`) is blocked
 * inside the Replit preview iframe (Clerk's `needs_client_trust`), so instead
 * we drive Clerk's own <SignIn> widget: fill its inputs and click its own
 * submit buttons. This goes through Clerk's supported client-trust flow.
 */
import React, { useEffect, useRef, useState } from "react";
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

type TestUser = (typeof TEST_USERS)[number];

const DEV_HINT_KEY = "dev-login-hint";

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
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [hint, setHint] = useState<TestUser | null>(null);
  const timersRef = useRef<number[]>([]);
  const observersRef = useRef<MutationObserver[]>([]);

  // Clean up any pending timers / DOM watchers if the panel unmounts mid-flow.
  useEffect(() => {
    const timers = timersRef.current;
    const observers = observersRef.current;
    return () => {
      timers.forEach((id) => clearTimeout(id));
      observers.forEach((o) => o.disconnect());
      timers.length = 0;
      observers.length = 0;
    };
  }, []);

  const autoFill = React.useCallback((user: TestUser) => {
    setActiveRole(user.role);
    setHint(user);

    const schedule = (fn: () => void, ms: number) => {
      timersRef.current.push(window.setTimeout(fn, ms));
    };

    // Resolve a matching element now, or watch the DOM until it appears
    // (Clerk's form may not be mounted yet, or fields may be disclosed later).
    const waitFor = (
      selector: string,
      cb: (el: HTMLInputElement) => void,
      timeout = 8000,
    ) => {
      const existing = document.querySelector<HTMLInputElement>(selector);
      if (existing) {
        cb(existing);
        return;
      }
      const obs = new MutationObserver(() => {
        const el = document.querySelector<HTMLInputElement>(selector);
        if (el) {
          obs.disconnect();
          cb(el);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      observersRef.current.push(obs);
      schedule(() => obs.disconnect(), timeout);
    };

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
      const btn =
        document.querySelector<HTMLButtonElement>(
          "button[data-localization-key='formButtonPrimary']",
        ) ||
        document.querySelector<HTMLButtonElement>("button.cl-formButtonPrimary") ||
        document.querySelector<HTMLButtonElement>("form button[type='submit']") ||
        Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
          /continue|ສືບຕໍ່|ເຂົ້າສູ່ລະບົບ|sign\s*in/i.test(b.textContent || ""),
        );
      if (btn && !btn.disabled) {
        btn.click();
        return;
      }
      // Fallback: submit the form directly so Clerk's onSubmit handler fires.
      document.querySelector<HTMLFormElement>("form")?.requestSubmit();
    }

    function done() {
      schedule(() => setActiveRole(null), 1500);
    }

    function fillPasswordAndSubmit(password: HTMLInputElement) {
      fill(password, user.password);
      schedule(clickSubmit, 250);
      done();
    }

    // 1) Wait for the combined form to mount, then fill the identifier.
    waitFor("input[name='identifier'], input[type='email']", (identifier) => {
      fill(identifier, user.email);

      const password = document.querySelector<HTMLInputElement>(
        "input[type='password']",
      );
      if (password) {
        // Combined form: password already in the DOM — fill it and submit.
        fillPasswordAndSubmit(password);
        return;
      }

      // Two-step form: submit the identifier, then wait for the password step.
      waitFor("input[type='password']", fillPasswordAndSubmit);
      schedule(clickSubmit, 250);
    });
  }, []);

  // When arriving on /sign-in from the landing page, run auto-fill on mount.
  useEffect(() => {
    const stored = sessionStorage.getItem(DEV_HINT_KEY);
    if (!stored) return;
    sessionStorage.removeItem(DEV_HINT_KEY);
    const user = TEST_USERS.find((u) => u.role === stored) ?? null;
    if (user) autoFill(user);
  }, [autoFill]);

  const selectRole = (user: TestUser) => {
    if (window.location.pathname.includes("/sign-in")) {
      autoFill(user);
    } else {
      // No Clerk form on the landing page — go to /sign-in, then auto-fill.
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
