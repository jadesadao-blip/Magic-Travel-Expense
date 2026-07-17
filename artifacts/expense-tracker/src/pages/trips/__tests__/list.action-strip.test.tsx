/**
 * Tests for the inline approve / reject / clear action strip in TripsList.
 *
 * Covers:
 *  - Visibility: action strip rendered for the correct roles + statuses, hidden otherwise
 *  - Reject dialog: confirm button disabled when note is empty; fires transition on confirm
 *  - Clear dialog: payment method required (inline error), fires transition on confirm
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before component import (vi.mock hoisting)
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
  useLocation: () => ["/trips", vi.fn()],
}));

const mockMutate = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getListTripsQueryKey: () => ["trips"],
  useListExternalTrips: () => ({ data: undefined }),
  useTransitionTripStatus: () => ({
    mutate: mockMutate,
    isPending: false,
  }),
}));

const mockUseGetCurrentUser = vi.fn();
const mockUseTrips = vi.fn();

vi.mock("@/hooks/useTrips", () => ({
  useTrips: (...args: unknown[]) => mockUseTrips(...args),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/constants/destinations", () => ({
  DESTINATION_LIST: [],
  localizeDestination: (destination: string) => destination,
  getFlagImageUrl: (code: string) => `/flags/${code}.png`,
}));

// ── UI primitive mocks ──────────────────────────────────────────────────────
// Button: pass through so disabled, onClick, and text content are testable
vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    variant,
    size,
    className,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    variant?: string;
    size?: string;
    className?: string;
  }) => (
    <button onClick={onClick} disabled={disabled} data-variant={variant} data-size={size} className={className}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
}));

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ui/textarea", () => ({
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));

// Dialog: conditionally renders children only when open=true (mirrors real Radix behavior)
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div>{children}</div> : null,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogAction: ({ children, onClick, disabled }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean }) => (
    <button onClick={onClick} disabled={disabled}>{children}</button>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <div onClick={onClick}>{children}</div>
  ),
  DropdownMenuSeparator: () => null,
}));

// Select mock: renders a native <select> so tests can change the value via fireEvent
vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (v: string) => void;
  }) => (
    <select
      value={value ?? ""}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <option value="">{placeholder}</option>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <option value={value}>{children}</option>
  ),
}));

// ---------------------------------------------------------------------------
// Import subject under test (after all mocks are registered)
// ---------------------------------------------------------------------------

import TripsList from "../list";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTrip(
  overrides: {
    id?: number;
    status?: string;
    tripName?: string;
  } = {},
) {
  return {
    id: overrides.id ?? 1,
    tripName: overrides.tripName ?? "Test Trip",
    startDate: "2026-01-15",
    endDate: "2026-01-20",
    status: overrides.status ?? "ACTIVE",
    destination: "ວຽງຈັນ",
    totalSpent: 0,
    totalBudget: 100_000,
    topCategory: null,
    hasOverBudget: false,
    noBillCount: 0,
    projectCode: null,
    ownerName: null,
    myRole: "OWNER",
  };
}

function setTrips(trips: ReturnType<typeof makeTrip>[]) {
  mockUseTrips.mockReturnValue({
    data: {
      data: trips,
      pagination: { total: trips.length, page: 1, limit: 20, totalPages: 1 },
      filters: {},
    },
    isLoading: false,
  });
}

function setUser(role: string) {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, role },
  });
}

function renderList() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripsList />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests: Action strip visibility
// ---------------------------------------------------------------------------

describe("TripsList — inline action strip visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMutate.mockClear();
  });

  // SUBMITTED trip — manager roles should see Approve + Reject
  it("shows Approve and Reject buttons for PRESIDENT on a SUBMITTED trip", () => {
    setUser("PRESIDENT");
    setTrips([makeTrip({ status: "SUBMITTED" })]);
    renderList();
    expect(screen.getByRole("button", { name: "ອະນຸມັດ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ຕີກັບ" })).toBeInTheDocument();
  });

  it("shows Approve and Reject buttons for ADMIN on a SUBMITTED trip", () => {
    setUser("ADMIN");
    setTrips([makeTrip({ status: "SUBMITTED" })]);
    renderList();
    expect(screen.getByRole("button", { name: "ອະນຸມັດ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ຕີກັບ" })).toBeInTheDocument();
  });

  it("shows Approve and Reject buttons for SUPER_ADMIN on a SUBMITTED trip", () => {
    setUser("SUPER_ADMIN");
    setTrips([makeTrip({ status: "SUBMITTED" })]);
    renderList();
    expect(screen.getByRole("button", { name: "ອະນຸມັດ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ຕີກັບ" })).toBeInTheDocument();
  });

  it("hides action strip for EMPLOYEE on a SUBMITTED trip", () => {
    setUser("EMPLOYEE");
    setTrips([makeTrip({ status: "SUBMITTED" })]);
    renderList();
    expect(screen.queryByRole("button", { name: "ອະນຸມັດ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ຕີກັບ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ສະສາງ" })).not.toBeInTheDocument();
  });

  it("hides action strip for FINANCE on a SUBMITTED trip (finance cannot approve)", () => {
    setUser("FINANCE");
    setTrips([makeTrip({ status: "SUBMITTED" })]);
    renderList();
    expect(screen.queryByRole("button", { name: "ອະນຸມັດ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ຕີກັບ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ສະສາງ" })).not.toBeInTheDocument();
  });

  // APPROVED trip — finance roles should see Clear button
  it("shows Clear button for FINANCE on an APPROVED trip", () => {
    setUser("FINANCE");
    setTrips([makeTrip({ status: "APPROVED" })]);
    renderList();
    expect(screen.getByRole("button", { name: "ສະສາງ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ອະນຸມັດ" })).not.toBeInTheDocument();
  });

  it("shows Clear button for ADMIN on an APPROVED trip (ADMIN is both manager and finance)", () => {
    setUser("ADMIN");
    setTrips([makeTrip({ status: "APPROVED" })]);
    renderList();
    expect(screen.getByRole("button", { name: "ສະສາງ" })).toBeInTheDocument();
  });

  it("hides action strip for EMPLOYEE on an APPROVED trip", () => {
    setUser("EMPLOYEE");
    setTrips([makeTrip({ status: "APPROVED" })]);
    renderList();
    expect(screen.queryByRole("button", { name: "ສະສາງ" })).not.toBeInTheDocument();
  });

  it("hides action strip for PRESIDENT on an APPROVED trip (president cannot clear)", () => {
    setUser("PRESIDENT");
    setTrips([makeTrip({ status: "APPROVED" })]);
    renderList();
    expect(screen.queryByRole("button", { name: "ສະສາງ" })).not.toBeInTheDocument();
  });

  // Status mismatch — no strip when status doesn't match
  it("hides action strip for PRESIDENT on an ACTIVE trip", () => {
    setUser("PRESIDENT");
    setTrips([makeTrip({ status: "ACTIVE" })]);
    renderList();
    expect(screen.queryByRole("button", { name: "ອະນຸມັດ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ຕີກັບ" })).not.toBeInTheDocument();
  });

  it("hides action strip for FINANCE on a CLEARED trip", () => {
    setUser("FINANCE");
    setTrips([makeTrip({ status: "CLEARED" })]);
    renderList();
    expect(screen.queryByRole("button", { name: "ສະສາງ" })).not.toBeInTheDocument();
  });

  // Approve button fires transition directly (no dialog)
  it("clicking Approve fires transition with APPROVED status", () => {
    setUser("PRESIDENT");
    setTrips([makeTrip({ id: 5, status: "SUBMITTED" })]);
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "ອະນຸມັດ" }));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({ tripId: 5, data: expect.objectContaining({ status: "APPROVED" }) }),
      expect.anything(),
    );
  });
});

// ---------------------------------------------------------------------------
// Tests: Reject dialog
// ---------------------------------------------------------------------------

describe("TripsList — reject dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMutate.mockClear();
    setUser("PRESIDENT");
    setTrips([makeTrip({ id: 7, status: "SUBMITTED" })]);
  });

  function openRejectDialog() {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "ຕີກັບ" }));
  }

  it("opens the reject dialog when the Reject button is clicked", () => {
    openRejectDialog();
    expect(screen.getByTestId("dialog")).toBeInTheDocument();
    expect(screen.getByText(/ຕີກັບ \/ ຍົກເລີກການອະນຸມັດ/)).toBeInTheDocument();
  });

  it("confirm button is disabled when rejection note is empty", () => {
    openRejectDialog();
    const confirmBtn = screen.getByRole("button", { name: /ຢືນຢັນຕີກັບ/ });
    expect(confirmBtn).toBeDisabled();
  });

  it("confirm button becomes enabled once the note has text", () => {
    openRejectDialog();
    const textarea = screen.getByPlaceholderText(/ໃບບິນບໍ່ຄົບ/);
    fireEvent.change(textarea, { target: { value: "ໃບບິນບໍ່ຄົບ" } });
    const confirmBtn = screen.getByRole("button", { name: /ຢືນຢັນຕີກັບ/ });
    expect(confirmBtn).not.toBeDisabled();
  });

  it("confirm button stays disabled when note is only whitespace", () => {
    openRejectDialog();
    const textarea = screen.getByPlaceholderText(/ໃບບິນບໍ່ຄົບ/);
    fireEvent.change(textarea, { target: { value: "   " } });
    const confirmBtn = screen.getByRole("button", { name: /ຢືນຢັນຕີກັບ/ });
    expect(confirmBtn).toBeDisabled();
  });

  it("clicking confirm fires transition with REJECTED status and the rejection note", async () => {
    openRejectDialog();
    const textarea = screen.getByPlaceholderText(/ໃບບິນບໍ່ຄົບ/);
    fireEvent.change(textarea, { target: { value: "ຕ້ອງແກ້ໄຂ" } });
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນຕີກັບ/ }));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 7,
        data: expect.objectContaining({ status: "REJECTED", reason: "ຕ້ອງແກ້ໄຂ" }),
      }),
      expect.anything(),
    );
  });
});

// ---------------------------------------------------------------------------
// Tests: Clear dialog
// ---------------------------------------------------------------------------

describe("TripsList — clear dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMutate.mockClear();
    setUser("FINANCE");
    setTrips([makeTrip({ id: 9, status: "APPROVED" })]);
  });

  function openClearDialog() {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "ສະສາງ" }));
  }

  it("opens the clear dialog when the Clear button is clicked", () => {
    openClearDialog();
    expect(screen.getByTestId("dialog")).toBeInTheDocument();
    expect(screen.getByText(/ສະສາງການເດີນທາງ/)).toBeInTheDocument();
  });

  it("shows an error when confirming without selecting a payment method", () => {
    openClearDialog();
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນສະສາງ/ }));
    expect(screen.getByText(/ກະລຸນາເລືອກວິທີການຈ່າຍເງິນ/)).toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("fires transition with CLEARED + CASH when CASH is selected", () => {
    openClearDialog();
    const select = within(screen.getByTestId("dialog")).getByRole("combobox");
    fireEvent.change(select, { target: { value: "CASH" } });
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນສະສາງ/ }));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 9,
        data: expect.objectContaining({ status: "CLEARED", paymentMethod: "CASH" }),
      }),
      expect.anything(),
    );
  });

  it("fires transition with CLEARED + BANK_TRANSFER when bank ref is provided", () => {
    openClearDialog();
    const select = within(screen.getByTestId("dialog")).getByRole("combobox");
    fireEvent.change(select, { target: { value: "BANK_TRANSFER" } });
    const refInput = screen.getByPlaceholderText(/TXN123456/);
    fireEvent.change(refInput, { target: { value: "TXN-999" } });
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນສະສາງ/ }));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 9,
        data: expect.objectContaining({
          status: "CLEARED",
          paymentMethod: "BANK_TRANSFER",
          bankReference: "TXN-999",
        }),
      }),
      expect.anything(),
    );
  });

  it("shows error for BANK_TRANSFER when bank reference is empty", () => {
    openClearDialog();
    const select = within(screen.getByTestId("dialog")).getByRole("combobox");
    fireEvent.change(select, { target: { value: "BANK_TRANSFER" } });
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນສະສາງ/ }));
    expect(screen.getByText(/ກະລຸນາໃສ່ເລກອ້າງອີງທະນາຄານ/)).toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("fires transition with CLEARED + SALARY_DEDUCTION when note is provided", () => {
    openClearDialog();
    const select = within(screen.getByTestId("dialog")).getByRole("combobox");
    fireEvent.change(select, { target: { value: "SALARY_DEDUCTION" } });
    const noteArea = screen.getByPlaceholderText(/ຫັກເດືອນ/);
    fireEvent.change(noteArea, { target: { value: "ຫັກເດືອນ 06/2026" } });
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນສະສາງ/ }));
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 9,
        data: expect.objectContaining({
          status: "CLEARED",
          paymentMethod: "SALARY_DEDUCTION",
          paymentNote: "ຫັກເດືອນ 06/2026",
        }),
      }),
      expect.anything(),
    );
  });

  it("shows error for SALARY_DEDUCTION when note is empty", () => {
    openClearDialog();
    const select = within(screen.getByTestId("dialog")).getByRole("combobox");
    fireEvent.change(select, { target: { value: "SALARY_DEDUCTION" } });
    fireEvent.click(screen.getByRole("button", { name: /ຢືນຢັນສະສາງ/ }));
    expect(screen.getByText(/ກະລຸນາໃສ່ໝາຍເຫດການຫັກເງິນເດືອນ/)).toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();
  });
});
