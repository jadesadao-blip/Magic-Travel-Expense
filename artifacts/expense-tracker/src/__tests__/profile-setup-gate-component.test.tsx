/**
 * Component behavior tests for the name-entry gate (ProfileSetupGate).
 *
 * The routing precedence of the gate is covered in profile-setup-gate.test.tsx
 * (which stubs ProfileSetupGate to a marker). This file renders the REAL
 * component to lock down its own guarantees:
 *
 *   1. The Save button stays disabled until BOTH firstName and lastName are
 *      non-empty — whitespace-only input does not count.
 *   2. Clicking Save calls updateUser with the composed fullName and writes the
 *      returned user into the cached current-user query.
 *   3. The gate renders nothing (no overlay) when needsProfileUpdate is false.
 *
 * The overlay is a fixed, full-screen, non-dismissable surface: it has no close
 * affordance and only leaves the DOM once the backend clears needsProfileUpdate.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/* ── Fixed query key so we can inspect the cache after save ───────────────── */

const CURRENT_USER_KEY = ["current-user"] as const;

/* ── api-client-react: override the two hooks the gate consumes ───────────── */

const mockUseGetCurrentUser = vi.fn();
const mockMutateAsync = vi.fn();
let mockIsPending = false;

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useUpdateCurrentUser: () => ({
    mutateAsync: mockMutateAsync,
    isPending: mockIsPending,
  }),
  getGetCurrentUserQueryKey: () => CURRENT_USER_KEY,
}));

/* ── Toast + i18n leaves ─────────────────────────────────────────────────── */

const mockToast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: {
      common: { save: "Save", saving: "Saving", retry: "Retry" },
      pages: {
        profileSetup: {
          title: "Please enter your first and last name",
          subtitle: "We need your real name to display it in the system.",
          firstNameLabel: "First name",
          lastNameLabel: "Last name",
          saveSuccess: "Name saved successfully",
          saveFailed: "Failed to save",
          saveErrorHint:
            "We couldn't save your name. Your typed-in names are still here — please try again.",
        },
      },
    },
    lang: "en",
  }),
}));

import ProfileSetupGate from "@/components/ProfileSetupGate";

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function setUser(overrides: Record<string, unknown> | null) {
  mockUseGetCurrentUser.mockReturnValue({
    data:
      overrides === null
        ? undefined
        : {
            id: 1,
            fullName: "ຜູ້ໃຊ້ໃໝ່",
            needsProfileUpdate: true,
            ...overrides,
          },
  });
}

function renderGate() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <ProfileSetupGate />
    </QueryClientProvider>,
  );
  return { queryClient, ...utils };
}

function saveButton() {
  return screen.getByRole("button", { name: /save|retry/i });
}

/* ── Tests ───────────────────────────────────────────────────────────────── */

describe("ProfileSetupGate component behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsPending = false;
  });

  it("renders nothing when needsProfileUpdate is false", () => {
    setUser({ needsProfileUpdate: false });
    const { container } = renderGate();
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when there is no current user", () => {
    setUser(null);
    const { container } = renderGate();
    expect(container).toBeEmptyDOMElement();
  });

  it("is non-dismissable: renders no close/cancel/skip control, only Save", () => {
    setUser({ needsProfileUpdate: true });
    renderGate();

    // The overlay must offer no way out other than saving a real name.
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent(/save/i);

    expect(screen.queryByRole("button", { name: /close|cancel|skip|dismiss|later|x/i })).toBeNull();
  });

  it("keeps Save disabled until both first and last name are filled (whitespace does not count)", () => {
    setUser({ needsProfileUpdate: true });
    renderGate();

    const firstInput = screen.getByPlaceholderText("First name");
    const lastInput = screen.getByPlaceholderText("Last name");

    // Both empty → disabled.
    expect(saveButton()).toBeDisabled();

    // Only first name → still disabled.
    fireEvent.change(firstInput, { target: { value: "Somchai" } });
    expect(saveButton()).toBeDisabled();

    // Only last name → still disabled.
    fireEvent.change(firstInput, { target: { value: "" } });
    fireEvent.change(lastInput, { target: { value: "Vongsa" } });
    expect(saveButton()).toBeDisabled();

    // Both filled with whitespace only → still disabled.
    fireEvent.change(firstInput, { target: { value: "   " } });
    fireEvent.change(lastInput, { target: { value: "   " } });
    expect(saveButton()).toBeDisabled();

    // Both filled with real text → enabled.
    fireEvent.change(firstInput, { target: { value: "Somchai" } });
    fireEvent.change(lastInput, { target: { value: "Vongsa" } });
    expect(saveButton()).toBeEnabled();
  });

  it("saves the composed fullName and updates the cached current user", async () => {
    setUser({ needsProfileUpdate: true });
    const updatedUser = {
      id: 1,
      fullName: "Somchai Vongsa",
      needsProfileUpdate: false,
    };
    mockMutateAsync.mockResolvedValueOnce(updatedUser);

    const { queryClient } = renderGate();

    // Surrounding whitespace is trimmed into a single-space fullName.
    fireEvent.change(screen.getByPlaceholderText("First name"), {
      target: { value: "  Somchai  " },
    });
    fireEvent.change(screen.getByPlaceholderText("Last name"), {
      target: { value: "  Vongsa  " },
    });

    fireEvent.click(saveButton());

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        data: { fullName: "Somchai Vongsa" },
      });
    });

    // The returned user is written into the current-user cache.
    await waitFor(() => {
      expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(updatedUser);
    });

    expect(mockToast).toHaveBeenCalledWith({
      title: "Name saved successfully",
    });
  });

  it("surfaces a destructive toast and keeps the user trapped when the save fails", async () => {
    setUser({ needsProfileUpdate: true });
    mockMutateAsync.mockRejectedValueOnce(new Error("Network unreachable"));

    const { queryClient } = renderGate();

    fireEvent.change(screen.getByPlaceholderText("First name"), {
      target: { value: "Somchai" },
    });
    fireEvent.change(screen.getByPlaceholderText("Last name"), {
      target: { value: "Vongsa" },
    });

    fireEvent.click(saveButton());

    // The failure is announced with a destructive toast carrying the error text.
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({
        variant: "destructive",
        title: "Failed to save",
        description: "Network unreachable",
      });
    });

    // The success toast must never fire on a rejected save.
    expect(mockToast).not.toHaveBeenCalledWith({
      title: "Name saved successfully",
    });

    // The cached current user is left untouched — no stale/optimistic write.
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toBeUndefined();

    // A persistent inline error state is shown (not just the transient toast).
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't save your name/i);
    expect(alert).toHaveTextContent("Network unreachable");

    // The overlay stays put: the user is not let through on failure, and the
    // action now clearly invites a retry while keeping the typed-in names.
    expect(saveButton()).toBeInTheDocument();
    expect(saveButton()).toHaveTextContent(/retry/i);
    expect(screen.getByPlaceholderText("First name")).toHaveValue("Somchai");
    expect(screen.getByPlaceholderText("Last name")).toHaveValue("Vongsa");
  });

  it("recovers on retry: a second attempt after a failure succeeds without losing typed-in names", async () => {
    setUser({ needsProfileUpdate: true });
    const updatedUser = {
      id: 1,
      fullName: "Somchai Vongsa",
      needsProfileUpdate: false,
    };
    // First attempt rejects, second attempt resolves.
    mockMutateAsync
      .mockRejectedValueOnce(new Error("Network unreachable"))
      .mockResolvedValueOnce(updatedUser);

    const { queryClient } = renderGate();

    fireEvent.change(screen.getByPlaceholderText("First name"), {
      target: { value: "Somchai" },
    });
    fireEvent.change(screen.getByPlaceholderText("Last name"), {
      target: { value: "Vongsa" },
    });

    // First save fails → inline error appears and button flips to Retry.
    fireEvent.click(saveButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't save your name/i);
    await waitFor(() => expect(saveButton()).toHaveTextContent(/retry/i));

    // The typed-in names survive the failure — no re-entry needed.
    expect(screen.getByPlaceholderText("First name")).toHaveValue("Somchai");
    expect(screen.getByPlaceholderText("Last name")).toHaveValue("Vongsa");

    // Retry: the second attempt succeeds.
    fireEvent.click(saveButton());

    await waitFor(() => {
      expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(updatedUser);
    });

    // The composed fullName was sent on both attempts.
    expect(mockMutateAsync).toHaveBeenCalledTimes(2);
    expect(mockMutateAsync).toHaveBeenLastCalledWith({
      data: { fullName: "Somchai Vongsa" },
    });

    // The success toast fires and the inline error is cleared.
    expect(mockToast).toHaveBeenLastCalledWith({
      title: "Name saved successfully",
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it("does not call updateUser when Save is somehow triggered with an empty field", async () => {
    setUser({ needsProfileUpdate: true });
    renderGate();

    // Only first name filled; handleSave guards on canSave.
    fireEvent.change(screen.getByPlaceholderText("First name"), {
      target: { value: "Somchai" },
    });

    // Button is disabled, but the handler is guarded too — assert no call.
    expect(saveButton()).toBeDisabled();
    fireEvent.click(saveButton());
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });
});
