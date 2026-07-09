/**
 * Unit tests for the Department dropdown + Level interaction in the admin
 * user CREATE modal. Mirrors the EDIT-modal guards so a future change can't
 * silently corrupt newly created records:
 *   (a) picking a standard department sends the chosen value in the payload,
 *   (b) picking the "external person" department disables + clears the Level
 *       and sends employeeLevelId=null.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { strings, DEFAULT_LOCALE } from "../../i18n/strings";

const t = strings[DEFAULT_LOCALE].adminUsers;

const EXTERNAL_DEPT = t.externalDept; // "ບຸກຄົນພາຍນອກ"

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/users", vi.fn()],
}));

let usersData: unknown[] = [];
let levelsData: unknown[] = [];

const mockUseQuery = vi.fn((opts: { queryKey: unknown[] }) => {
  const key = opts.queryKey[0];
  if (key === "/api/admin/users") {
    return { data: usersData, isLoading: false, isError: false, refetch: vi.fn() };
  }
  if (key === "/api/employee-levels") {
    return { data: levelsData, isLoading: false, isError: false, refetch: vi.fn() };
  }
  return { data: undefined, isLoading: false, isError: false, refetch: vi.fn() };
});

const mockMutate = vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...(args as [{ queryKey: unknown[] }])),
  useMutation: () => ({ mutate: mockMutate, isPending: false, variables: undefined }),
  useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: vi.fn() }),
}));

const mockUseGetCurrentUser = vi.fn();
vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { children?: React.ReactNode }) => (
    <button onClick={onClick} disabled={disabled} {...props}>
      {children}
    </button>
  ),
}));

// Dialog respects the `open` prop so only the create modal renders when opened.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open?: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ open, children }: { open?: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  AlertDialogAction: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const { default: UsersPage } = await import("../admin/users");

function setupSuperAdmin() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Root", role: "SUPER_ADMIN" },
    isLoading: false,
  });
}

const allSelects = () =>
  Array.from(document.querySelectorAll("select")) as HTMLSelectElement[];

// The department <select> is the only one offering the external-person option;
// it lives only inside the create modal (which is the only open modal here).
const deptSelect = () =>
  allSelects().find((s) =>
    Array.from(s.options).some((o) => o.value === EXTERNAL_DEPT),
  )!;

// Scope to the create modal fields wrapper.
const modalScope = () => deptSelect().closest("div.space-y-3") as HTMLElement;

// The modal Level <select> is the one offering a numeric employee-level option.
const levelSelect = () =>
  (Array.from(modalScope().querySelectorAll("select")) as HTMLSelectElement[]).find((s) =>
    Array.from(s.options).some((o) => o.value === "5"),
  )!;

// The create dialog opens from a trigger button; once open a second button with
// the same label submits the form. The trigger appears first in the DOM.
function openCreateModal() {
  fireEvent.click(screen.getByText(t.createUser));
}

// Fill the required fields so the submit button is enabled.
function fillRequiredFields() {
  const emailInput = modalScope().querySelector('input[type="email"]') as HTMLInputElement;
  const passwordInput = modalScope().querySelector('input[type="password"]') as HTMLInputElement;
  const firstNameInput = modalScope().querySelector(
    `input[placeholder="${t.firstNamePlaceholder}"]`,
  ) as HTMLInputElement;
  fireEvent.change(emailInput, { target: { value: "new@example.com" } });
  fireEvent.change(passwordInput, { target: { value: "password123" } });
  fireEvent.change(firstNameInput, { target: { value: "New" } });
}

function clickCreate() {
  const submitBtn = screen
    .getAllByText(t.createUser)
    .map((el) => el.closest("button"))
    .filter((b): b is HTMLButtonElement => b !== null && !b.disabled)
    .pop()!;
  fireEvent.click(submitBtn);
}

describe("AdminUsers create modal — department & level", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupSuperAdmin();
    levelsData = [{ id: 5, levelName: "Level 5" }];
    usersData = [];
  });

  it("sends the chosen standard department in the create payload", () => {
    render(<UsersPage />);
    openCreateModal();
    fillRequiredFields();

    fireEvent.change(deptSelect(), { target: { value: "Finance" } });
    expect(deptSelect().value).toBe("Finance");

    fireEvent.change(levelSelect(), { target: { value: "5" } });
    expect(levelSelect().value).toBe("5");

    clickCreate();

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        department: "Finance",
        employeeLevelId: 5,
      }),
    );
  });

  it("disables the Level field and sends employeeLevelId=null for an external person", () => {
    render(<UsersPage />);
    openCreateModal();
    fillRequiredFields();

    // Level starts enabled; pick one to prove it gets cleared.
    expect(levelSelect().disabled).toBe(false);
    fireEvent.change(levelSelect(), { target: { value: "5" } });
    expect(levelSelect().value).toBe("5");

    fireEvent.change(deptSelect(), { target: { value: EXTERNAL_DEPT } });

    // Level is now disabled and cleared.
    expect(levelSelect().disabled).toBe(true);
    expect(levelSelect().value).toBe("");

    clickCreate();

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        department: EXTERNAL_DEPT,
        employeeLevelId: null,
      }),
    );
  });
});
