import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

if (!URL.createObjectURL) {
  URL.createObjectURL = vi.fn(() => "blob:mock");
}

// jsdom does not implement EventSource (SSE). Stub it so components that open
// SSE connections during tests don't throw ReferenceError.
if (typeof globalThis.EventSource === "undefined") {
  class MockEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    CONNECTING = 0;
    OPEN = 1;
    CLOSED = 2;
    readyState = 0;
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
    close = vi.fn();
    constructor(url: string, init?: EventSourceInit) { void url; void init; }
  }
  globalThis.EventSource = MockEventSource as unknown as typeof EventSource;
}
if (!URL.revokeObjectURL) {
  URL.revokeObjectURL = vi.fn();
}

// jsdom lacks the pointer-capture and scroll APIs that Radix UI primitives
// (e.g. Select) rely on. Polyfill them so those components can be exercised.
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
}
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = vi.fn();
}
if (!Element.prototype.releasePointerCapture) {
  Element.prototype.releasePointerCapture = vi.fn();
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}
