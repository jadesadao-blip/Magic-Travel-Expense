/**
 * Unit tests for the Department dropdown + Level interaction in the admin
 * user EDIT modal. Guards two behaviors that could silently corrupt records:
 *   (a) an off-list / legacy department value is shown and preserved on save,
 *   (b) picking the "external person" department disables + clears the Level.
 * Also confirms a standard department pick saves the chosen value.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { strings, DEFAULT_LOCALE } from "../../i18n/strings";

const t = strings[DEFAULT_LOCALE].adminUsers;
const c = strings[DEFAULT_LOCALE].common;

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

// Dialog respects the `open` prop so only the edit modal renders when opened.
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

interface UserOverrides {
  id?: number;
  department?: string | null;
  employeeLevelId?: number | null;
  levelName?: string | null;
}

function makeUser(overrides: UserOverrides = {}) {
  return {
    id: 2,
    clerkUserId: "clerk_2",
    employeeCode: "E002",
    fullName: "Test Person",
    firstName: "Test",
    lastName: "Person",
    nickName: null,
    gender: "MALE",
    email: "test@example.com",
    role: "EMPLOYEE",
    status: "ACTIVE",
    department: null,
    position: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    employeeLevelId: null,
    levelName: null,
    ...overrides,
  };
}

function setupSuperAdmin() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Root", role: "SUPER_ADMIN" },
    isLoading: false,
  });
}

const allSelects = () =>
  Array.from(document.querySelectorAll("select")) as HTMLSelectElement[];

// The department <select> is the only one offering the external-person option;
// it lives only inside the edit modal.
const deptSelect = () =>
  allSelects().find((s) =>
    Array.from(s.options).some((o) => o.value === EXTERNAL_DEPT),
  )!;

// Scope to the edit modal form wrapper so we don't pick up the inline per-row
// Level dropdown in the user list (which shares the same level options).
const modalScope = () => deptSelect().closest("div.space-y-3") as HTMLElement;

// The modal Level <select> is the one offering a numeric employee-level option.
const levelSelect = () =>
  (Array.from(modalScope().querySelectorAll("select")) as HTMLSelectElement[]).find((s) =>
    Array.from(s.options).some((o) => o.value === "5"),
  )!;

function openEditModal() {
  fireEvent.click(screen.getByTitle(t.editUserTitle));
}

function clickSave() {
  const saveBtn = screen
    .getAllByText(c.save)
    .map((el) => el.closest("button"))
    .find((b): b is HTMLButtonElement => b !== null && !b.disabled)!;
  fireEvent.click(saveBtn);
}

describe("AdminUsers edit modal — department & level", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupSuperAdmin();
    levelsData = [{ id: 5, levelName: "Level 5" }];
    usersData = [];
  });

  it("shows an off-list/legacy department value and preserves it on save", () => {
    usersData = [makeUser({ department: "Legacy Ops", employeeLevelId: 5, levelName: "Level 5" })];
    render(<UsersPage />);
    openEditModal();

    const dept = deptSelect();
    // The legacy value is displayed even though it's not a standard option.
    expect(dept.value).toBe("Legacy Ops");
    expect(
      Array.from(dept.options).some((o) => o.value === "Legacy Ops"),
    ).toBe(true);

    clickSave();

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith({
      userId: 2,
      body: expect.objectContaining({ department: "Legacy Ops" }),
    });
  });

  it("disables the Level field and clears the level when 'external person' is chosen", () => {
    usersData = [makeUser({ department: "Finance", employeeLevelId: 5, levelName: "Level 5" })];
    render(<UsersPage />);
    openEditModal();

    // Level starts enabled with the user's level selected.
    expect(levelSelect().disabled).toBe(false);
    expect(levelSelect().value).toBe("5");

    fireEvent.change(deptSelect(), { target: { value: EXTERNAL_DEPT } });

    // Level is now disabled and cleared.
    expect(levelSelect().disabled).toBe(true);
    expect(levelSelect().value).toBe("");

    clickSave();

    expect(mockMutate).toHaveBeenCalledWith({
      userId: 2,
      body: expect.objectContaining({
        department: EXTERNAL_DEPT,
        employeeLevelId: null,
      }),
    });
  });

  it("saves the chosen standard department from the list", () => {
    usersData = [makeUser({ department: null, employeeLevelId: 5, levelName: "Level 5" })];
    render(<UsersPage />);
    openEditModal();

    fireEvent.change(deptSelect(), { target: { value: "Finance" } });
    expect(deptSelect().value).toBe("Finance");

    clickSave();

    expect(mockMutate).toHaveBeenCalledWith({
      userId: 2,
      body: expect.objectContaining({
        department: "Finance",
        employeeLevelId: 5,
      }),
    });
  });
});
