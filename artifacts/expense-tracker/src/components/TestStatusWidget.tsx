import React, { useEffect, useRef, useState } from "react";
import { X, RefreshCw, ChevronDown, ChevronUp, FlaskConical } from "lucide-react";

type TestState = "idle" | "running" | "passing" | "failing" | "error";

interface RunSnapshot {
  state: TestState;
  passed: number;
  failed: number;
  runOutput: string;
}

const INITIAL: RunSnapshot = {
  state: "idle",
  passed: 0,
  failed: 0,
  runOutput: "",
};

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function TestStatusWidget() {
  const [snapshot, setSnapshot] = useState<RunSnapshot>(INITIAL);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const outputRef = useRef<HTMLPreElement>(null);
  const esRef = useRef<EventSource | null>(null);

  // Keep a persistent SSE connection — the server watcher outlives it.
  useEffect(() => {
    const connect = () => {
      const es = new EventSource(`${BASE}/api/test-results/stream`);
      esRef.current = es;

      es.addEventListener("update", (e: MessageEvent) => {
        const data = JSON.parse(e.data) as RunSnapshot;
        setSnapshot(data);
        // Auto-scroll to bottom while output grows
        requestAnimationFrame(() => {
          if (outputRef.current) {
            outputRef.current.scrollTop = outputRef.current.scrollHeight;
          }
        });
      });

      es.onerror = () => {
        // Browser will auto-reconnect EventSource; just reflect the gap
        setSnapshot((prev) => ({
          ...prev,
          state: prev.state === "idle" ? "idle" : prev.state,
        }));
      };

      return es;
    };

    const es = connect();
    return () => {
      es.close();
      esRef.current = null;
    };
  }, []);

  const triggerRerun = () => {
    fetch(`${BASE}/api/test-results/rerun`, { method: "POST" }).catch(() => {});
  };

  if (dismissed) return null;

  const { state, passed, failed, runOutput } = snapshot;

  const cfg: Record<TestState, { border: string; dot: string; label: string }> =
    {
      idle: {
        border: "border-zinc-700",
        dot: "bg-zinc-500",
        label: "Tests",
      },
      running: {
        border: "border-zinc-700",
        dot: "bg-yellow-400 animate-pulse",
        label: "Running…",
      },
      passing: {
        border: "border-green-700",
        dot: "bg-green-400",
        label: `${passed} passed`,
      },
      failing: {
        border: "border-red-700",
        dot: "bg-red-400",
        label: `${failed} failed${passed ? ` / ${passed} passed` : ""}`,
      },
      error: {
        border: "border-red-700",
        dot: "bg-red-500",
        label: "Error",
      },
    };

  const { border, dot, label } = cfg[state];

  return (
    <div
      data-testid="test-status-widget"
      className="fixed bottom-20 md:bottom-8 left-4 md:left-8 z-50 flex flex-col items-start font-mono text-xs select-none"
      style={{ maxWidth: expanded ? "min(480px, calc(100vw - 2rem))" : undefined }}
    >
      {/* ── Expanded output panel ───────────────────────────────────────── */}
      {expanded && (
        <div className="w-full mb-1 rounded-lg border border-zinc-700 bg-zinc-950 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800">
            <span className="font-semibold text-zinc-300 flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5" />
              Test Output
            </span>
            <button
              onClick={triggerRerun}
              disabled={state === "running"}
              title="Re-run tests"
              className="flex items-center gap-1 px-2 py-0.5 rounded text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3 h-3 ${state === "running" ? "animate-spin" : ""}`}
              />
              Re-run
            </button>
          </div>
          <pre
            ref={outputRef}
            className="p-3 text-[11px] leading-relaxed text-zinc-300 overflow-auto whitespace-pre-wrap break-words"
            style={{ maxHeight: "40dvh" }}
          >
            {runOutput || (state === "running" ? "Waiting for output…" : "No output yet.")}
          </pre>
        </div>
      )}

      {/* ── Badge pill ──────────────────────────────────────────────────── */}
      <div
        className={`flex items-center rounded-full border shadow-lg bg-zinc-900 overflow-hidden ${border}`}
      >
        {/* Left section: toggle expand */}
        <button
          onClick={() => setExpanded((v) => !v)}
          data-testid="test-status-badge"
          className="flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 hover:bg-white/5 transition-colors"
          title={expanded ? "Collapse test output" : "Expand test output"}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
          <span className="text-zinc-300 pr-0.5">{label}</span>
          {expanded ? (
            <ChevronDown className="w-3 h-3 text-zinc-500" />
          ) : (
            <ChevronUp className="w-3 h-3 text-zinc-500" />
          )}
        </button>

        {/* Re-run button */}
        <button
          onClick={triggerRerun}
          disabled={state === "running"}
          title="Re-run tests"
          className="px-2 py-1.5 border-l border-zinc-700 text-zinc-500 hover:text-zinc-300 hover:bg-white/5 transition-colors disabled:opacity-30"
        >
          <RefreshCw
            className={`w-3 h-3 ${state === "running" ? "animate-spin" : ""}`}
          />
        </button>

        {/* Dismiss */}
        <button
          onClick={() => setDismissed(true)}
          title="Dismiss"
          className="px-2 py-1.5 border-l border-zinc-700 text-zinc-500 hover:text-zinc-300 hover:bg-white/5 transition-colors rounded-r-full"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
