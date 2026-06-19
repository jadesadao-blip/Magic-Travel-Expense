/**
 * Wraps an async handler with an in-flight guard that prevents concurrent
 * invocations. The returned function returns immediately (no-op) if a
 * previous call is still pending, ensuring the underlying handler is never
 * called more than once at a time.
 *
 * Used by AddExpenseSheet (and similar sheets) to prevent duplicate expense
 * submissions when the user taps Save more than once before the first request
 * completes.
 *
 * @example
 * // Inside a React component — create with useMemo so the guard persists
 * // across re-renders without losing the inFlight state:
 * const bodyRef = useRef<() => Promise<void>>(async () => {});
 * const handleSubmit = useMemo(
 *   () => withInFlightGuard(() => bodyRef.current()),
 *   []
 * );
 * // Update bodyRef every render so the handler sees fresh state:
 * bodyRef.current = async () => { ... };
 */
export function withInFlightGuard(handler: () => Promise<void>): () => Promise<void> {
  let inFlight = false;
  return async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await handler();
    } finally {
      inFlight = false;
    }
  };
}
