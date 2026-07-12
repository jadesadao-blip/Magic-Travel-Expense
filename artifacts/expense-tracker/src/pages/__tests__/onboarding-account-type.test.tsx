/**
 * Unit tests for the onboarding account-type step (self-signup:
 * Employee vs Personal/External).
 *
 * Guards:
 *   (a) a fresh signed-up user first sees the two-option account-type choice,
 *   (b) the Employee path keeps the existing name + department form and sends
 *       the chosen department,
 *   (c) the External/Personal path shows a name-only form (no department
 *       select) and submits department = EXTERNAL_DEPT,
 *   (d) a PRESIDENT skips the choice entirely and gets the name-only form,
 *   (e) the back button returns to the account-type choice.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { strings, DEFAULT_LOCALE } from "../../i18n/strings";

const t = strings[DEFAULT_LOCALE].pages.onboarding;

const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";
const PLACEHOLDER_NAME = "ຜູ້ໃຊ້ໃໝ່";

const mockSetLocation = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/onboarding", mockSetLocation],
}));

let currentUser: Record<string, unknown> | undefined;
const mockMutateAsync = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: () => ({ data: currentUser, isLoading: false }),
  useUpdateCurrentUser: () => ({ mutateAsync: mockMutateAsync }),
  getGetCurrentUserQueryKey: () => ["/api/me"],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { children?: React.ReactNode }) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
}));

// Plain <select> stand-in for the shadcn Select so fireEvent.change works.
vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value?: string;
    onValueChange?: (v: string) => void;
    children: React.ReactNode;
  }) => (
    <select
      data-testid="department-select"
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      <option value="" />
      {children}
    </select>
  ),
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <option value={value}>{children}</option>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
}));

const { default: Onboarding } = await import("../onboarding");

beforeEach(() => {
  vi.clearAllMocks();
  currentUser = {
    id: 7,
    fullName: PLACEHOLDER_NAME,
    department: null,
    role: "EMPLOYEE",
    status: "PENDING",
  };
  mockMutateAsync.mockResolvedValue({
    id: 7,
    fullName: "Test",
    status: "PENDING",
  });
});

describe("Onboarding account-type step", () => {
  it("shows the Employee vs Personal choice first for a fresh employee-role user", () => {
    render(<Onboarding />);

    expect(screen.getByText(t.accountTypeTitle)).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-choose-employee")).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-choose-external")).toBeInTheDocument();
    // The profile form is not shown yet.
    expect(screen.queryByLabelText(new RegExp(t.fullNameLabel))).not.toBeInTheDocument();
  });

  it("Employee path keeps the name + department form and submits the chosen department", async () => {
    render(<Onboarding />);

    fireEvent.click(screen.getByTestId("onboarding-choose-employee"));

    const nameInput = document.getElementById("fullName") as HTMLInputElement;
    expect(nameInput).toBeInTheDocument();
    expect(screen.getByTestId("department-select")).toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: "Somchai Vong" } });
    fireEvent.change(screen.getByTestId("department-select"), {
      target: { value: "Finance" },
    });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.saveAndContinue) }));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        data: { fullName: "Somchai Vong", department: "Finance" },
      });
    });
  });

  it("External path shows a name-only form and submits department = EXTERNAL_DEPT", async () => {
    render(<Onboarding />);

    fireEvent.click(screen.getByTestId("onboarding-choose-external"));

    const nameInput = document.getElementById("fullName") as HTMLInputElement;
    expect(nameInput).toBeInTheDocument();
    // No department selection for personal/external users.
    expect(screen.queryByTestId("department-select")).not.toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: "Khamla" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.saveAndContinue) }));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        data: { fullName: "Khamla", department: EXTERNAL_DEPT },
      });
    });
  });

  it("PRESIDENT skips the account-type choice and gets the name-only form", async () => {
    currentUser = {
      id: 2,
      fullName: PLACEHOLDER_NAME,
      department: null,
      role: "PRESIDENT",
      status: "PENDING",
    };
    render(<Onboarding />);

    // No account-type step, straight to the profile form without department.
    expect(screen.queryByTestId("onboarding-choose-employee")).not.toBeInTheDocument();
    const nameInput = document.getElementById("fullName") as HTMLInputElement;
    expect(nameInput).toBeInTheDocument();
    expect(screen.queryByTestId("department-select")).not.toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: "Bounnhong" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.saveAndContinue) }));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        data: { fullName: "Bounnhong" },
      });
    });
  });

  it("back button returns to the account-type choice", () => {
    render(<Onboarding />);

    fireEvent.click(screen.getByTestId("onboarding-choose-external"));
    expect(document.getElementById("fullName")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("onboarding-back"));
    expect(screen.getByText(t.accountTypeTitle)).toBeInTheDocument();
  });
});
