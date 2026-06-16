/**
 * Integration tests for the auto-calc recompute effect in the trip-creation
 * page (`new.tsx`). The pure helpers (`autoAssignRooms`,
 * `computeRoomSubItemAmount`, `getAutoSubItems`, `computeTripDays/Nights`) are
 * unit-tested elsewhere; this suite exercises the React effect that WIRES them
 * together — recomputing the accommodation rooms and per-diem rows whenever the
 * participant set or the trip dates change.
 *
 * What is covered:
 *  - Adding a participant grows the accommodation rooms and per-diem rows and
 *    bumps their amounts; removing it shrinks them back.
 *  - Adding an L8 president opens a private room AND flips the 70% reduction on
 *    the other (non-president) per-diem rows; removing the president reverts it.
 *  - Changing the trip dates recomputes room (nights) and per-diem (days)
 *    amounts.
 *  - Re-running the effect with an unchanged participant set keeps room ids
 *    deterministic (no churn) while still refreshing the amount.
 *  - A manually-entered amount survives a recompute when the helper has no rate
 *    to overwrite it with (room with a zero-rate occupant, external-guest
 *    per-diem row).
 *
 * The whole `TripNew` page is rendered; all data hooks are mocked and `fetch`
 * is stubbed so the suite runs entirely offline.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before the component is imported.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useLocation: () => ["/trips/new", vi.fn()],
}));

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useCreateTrip: () => ({ mutate: vi.fn(), isPending: false }),
    useUpdateTrip: () => ({ mutate: vi.fn(), isPending: false }),
    useListMasterCategories: () => ({
      data: [{ name: "ຄ່າທີ່ພັກ" }, { name: "ອັດຕາກິນຂອງພະນັກງານ" }, { name: "ຄ່າອື່ນໆ" }],
      isLoading: false,
    }),
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import TripNew from "../new";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const EMPLOYEES = [
  // L3 sharer with a real per-diem + accommodation rate.
  { id: 1, fullName: "Somchai", employeeCode: "E1", role: "EMPLOYEE", perDiemRate: 100_000, accommodationRate: 200_000, levelNumber: 3, gender: "MALE" },
  // L8 president → private room + triggers the 70% rule for others.
  { id: 3, fullName: "Director", employeeCode: "E3", role: "EMPLOYEE", perDiemRate: 300_000, accommodationRate: 500_000, levelNumber: 8, gender: "MALE" },
  // L3 sharer with NO rate → manual room amount must survive a recompute.
  { id: 4, fullName: "NoRate", employeeCode: "E4", role: "EMPLOYEE", perDiemRate: 0, accommodationRate: 0, levelNumber: 3, gender: "MALE" },
];

const LEVELS = [
  { levelNumber: 3, levelName: "L3", perDiemRate: 100_000, accommodationRate: 200_000 },
  { levelNumber: 8, levelName: "L8", perDiemRate: 300_000, accommodationRate: 500_000 },
];

function jsonRes(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

beforeEach(() => {
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/users/list")) return jsonRes(EMPLOYEES);
    if (url.includes("/api/users/levels")) return jsonRes(LEVELS);
    if (url.includes("/api/overseas-allowances")) return jsonRes([]);
    if (url.includes("/api/trip-templates")) return jsonRes([]);
    return jsonRes([]);
  }) as typeof fetch;
});

// ---------------------------------------------------------------------------
// Render + interaction helpers
// ---------------------------------------------------------------------------

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripNew />
    </QueryClientProvider>,
  );
}

/** Set both trip dates so nights/days are deterministic. */
async function setDates(startDdMmYyyy: string, endDdMmYyyy: string) {
  const [startInput, endInput] = screen.getAllByPlaceholderText("dd/mm/yyyy");
  await userEvent.clear(startInput);
  await userEvent.type(startInput, startDdMmYyyy);
  await userEvent.clear(endInput);
  await userEvent.type(endInput, endDdMmYyyy);
}

/** Add a new participant row and pick the given employee by id. */
async function addEmployee(idx: number, employeeId: number, name: string) {
  await userEvent.click(screen.getByTestId("participant-add"));
  const select = await screen.findByTestId(`participant-select-${idx}`);
  await waitFor(() =>
    expect(within(select).getByRole("option", { name: new RegExp(name) })).toBeInTheDocument(),
  );
  await userEvent.selectOptions(select, String(employeeId));
}

/** Click "ເພີ່ມໝວດໝູ່" — adds the first still-available category block. */
async function addNextBlock() {
  await userEvent.click(screen.getByRole("button", { name: "ເພີ່ມໝວດໝູ່" }));
}

/** Change block `idx`'s category via its category selector (Radix Select). */
async function changeBlockCategory(idx: number, categoryName: string) {
  await userEvent.click(screen.getByTestId(`block-category-${idx}`));
  await userEvent.click(await screen.findByRole("option", { name: categoryName }));
}

const roomRows = () => screen.queryAllByTestId(/^room-row-\d+$/);
const subitemRows = () => screen.queryAllByTestId(/^subitem-row-\d+$/);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripNew recompute effect — rooms & per-diem follow the participant set", () => {
  it("creates a room + per-diem row for a participant, with nights/days-based amounts", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026"); // 2 nights, 3 days

    await addEmployee(0, 1, "Somchai");
    await addNextBlock(); // ຄ່າທີ່ພັກ (accommodation)
    await addNextBlock(); // ອັດຕາກິນຂອງພະນັກງານ (per-diem)

    await waitFor(() => expect(roomRows()).toHaveLength(1));
    expect(subitemRows()).toHaveLength(1);

    // Room = 2 nights × 200,000 ; per-diem = 3 days × 100,000.
    expect(screen.getByTestId("room-amount-0")).toHaveValue("400,000.00");
    expect(screen.getByTestId("subitem-amount-0")).toHaveValue("300,000.00");
  });

  it("adds a private room + per-diem row when an L8 president joins and reduces others to 70%", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026"); // 2 nights, 3 days

    await addEmployee(0, 1, "Somchai");
    await addNextBlock();
    await addNextBlock();
    await waitFor(() => expect(roomRows()).toHaveLength(1));

    // Add the president — set changes → effect re-runs autoAssignRooms + per-diem.
    await addEmployee(1, 3, "Director");

    await waitFor(() => expect(roomRows()).toHaveLength(2));
    expect(subitemRows()).toHaveLength(2);

    const amounts = screen
      .getAllByTestId(/^subitem-amount-\d+$/)
      .map((i) => (i as HTMLInputElement).value)
      .sort();
    // President keeps full 3 × 300,000 = 900,000 ; Somchai drops to 70%:
    // 3 × 100,000 × 0.7 = 210,000.
    expect(amounts).toEqual(["210,000.00", "900,000.00"]);
  });

  it("shrinks rooms + per-diem rows and removes the 70% reduction when the president leaves", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026");

    await addEmployee(0, 1, "Somchai");
    await addNextBlock();
    await addNextBlock();
    await addEmployee(1, 3, "Director");
    await waitFor(() => expect(roomRows()).toHaveLength(2));

    // Remove the last-added participant (the president).
    await userEvent.click(screen.getByTestId("participant-remove"));

    await waitFor(() => expect(roomRows()).toHaveLength(1));
    expect(subitemRows()).toHaveLength(1);
    // No president anymore → Somchai back to the full rate.
    expect(screen.getByTestId("subitem-amount-0")).toHaveValue("300,000.00");
  });
});

describe("TripNew recompute effect — amounts follow the trip dates", () => {
  it("recomputes room (nights) and per-diem (days) amounts when the end date moves", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026"); // 2 nights, 3 days

    await addEmployee(0, 1, "Somchai");
    await addNextBlock();
    await addNextBlock();
    await waitFor(() =>
      expect(screen.getByTestId("room-amount-0")).toHaveValue("400,000.00"),
    );

    // Extend the trip: 10/06 → 14/06 = 4 nights, 5 days.
    const [, endInput] = screen.getAllByPlaceholderText("dd/mm/yyyy");
    await userEvent.clear(endInput);
    await userEvent.type(endInput, "14/06/2026");

    await waitFor(() =>
      expect(screen.getByTestId("room-amount-0")).toHaveValue("800,000.00"),
    );
    expect(screen.getByTestId("subitem-amount-0")).toHaveValue("500,000.00");
  });
});

describe("TripNew recompute effect — stability (no churn, manual amounts kept)", () => {
  it("keeps the room id deterministic across an effect re-run while refreshing the amount", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026"); // 2 nights

    await addEmployee(0, 1, "Somchai");
    await addNextBlock();
    await waitFor(() => expect(roomRows()).toHaveLength(1));

    const idBefore = screen.getByTestId("room-row-0").getAttribute("data-room-id");
    expect(screen.getByTestId("room-amount-0")).toHaveValue("400,000.00");

    // Date change → same participant set → effect recomputes the amount but the
    // deterministic room id must NOT churn.
    const [, endInput] = screen.getAllByPlaceholderText("dd/mm/yyyy");
    await userEvent.clear(endInput);
    await userEvent.type(endInput, "13/06/2026"); // 3 nights

    await waitFor(() =>
      expect(screen.getByTestId("room-amount-0")).toHaveValue("600,000.00"),
    );
    expect(screen.getByTestId("room-row-0").getAttribute("data-room-id")).toBe(idBefore);
  });

  it("preserves a manual room amount when the occupant has no auto rate", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026");

    await addEmployee(0, 4, "NoRate"); // accommodationRate 0
    await addNextBlock();
    await waitFor(() => expect(roomRows()).toHaveLength(1));

    // No rate → auto amount is blank; enter one by hand.
    const roomAmount = screen.getByTestId("room-amount-0");
    await userEvent.clear(roomAmount);
    await userEvent.type(roomAmount, "500000");
    await userEvent.tab();
    expect(roomAmount).toHaveValue("500,000.00");

    // Recompute (date change) must NOT clobber the manual amount.
    const [, endInput] = screen.getAllByPlaceholderText("dd/mm/yyyy");
    await userEvent.clear(endInput);
    await userEvent.type(endInput, "15/06/2026");

    // Give the effect a tick to run, then confirm the manual amount survived.
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId("room-amount-0")).toHaveValue("500,000.00");
  });

  it("preserves a manual per-diem amount for an external guest across a recompute", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026");

    // Add an external guest participant.
    await userEvent.click(screen.getByTestId("participant-add"));
    const select = await screen.findByTestId("participant-select-0");
    await userEvent.selectOptions(select, "__external__");
    const guestName = screen.getByPlaceholderText("ພິມຊື່ແຂກ / ທີ່ປຶກສາ…");
    await userEvent.type(guestName, "Consultant");
    await userEvent.tab();

    // Per-diem block: guest row is editable (autoCalc:false), blank by default.
    await addNextBlock(); // accommodation
    await addNextBlock(); // per-diem
    await waitFor(() => expect(subitemRows()).toHaveLength(1));

    const amount = screen.getByTestId("subitem-amount-0");
    await userEvent.clear(amount);
    await userEvent.type(amount, "250000");
    await userEvent.tab();
    expect(amount).toHaveValue("250,000.00");

    // Recompute via date change → external guest amount preserved.
    const [, endInput] = screen.getAllByPlaceholderText("dd/mm/yyyy");
    await userEvent.clear(endInput);
    await userEvent.type(endInput, "16/06/2026");

    await waitFor(() =>
      expect(screen.getByTestId("subitem-amount-0")).toHaveValue("250,000.00"),
    );
  });
});

describe("TripNew updateBlock — switching a category clears stale sub-items", () => {
  it("clears accommodation rooms and populates per-diem rows when switching to per-diem", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026"); // 2 nights, 3 days

    await addEmployee(0, 1, "Somchai");
    await addNextBlock(); // ຄ່າທີ່ພັກ (accommodation) — first available

    // Accommodation block auto-assigns a room; no per-diem rows yet.
    await waitFor(() => expect(roomRows()).toHaveLength(1));
    expect(subitemRows()).toHaveLength(0);
    expect(screen.getByTestId("room-amount-0")).toHaveValue("400,000.00");

    // Switch this block to the per-diem category.
    await changeBlockCategory(0, "ອັດຕາກິນຂອງພະນັກງານ");

    // Rooms (stale sub-items) must be gone and a fresh per-diem row appears.
    await waitFor(() => expect(subitemRows()).toHaveLength(1));
    expect(roomRows()).toHaveLength(0);
    // 3 days × 100,000 — a freshly computed amount, not the 400,000 room value.
    expect(screen.getByTestId("subitem-amount-0")).toHaveValue("300,000.00");
  });

  it("clears per-diem rows and re-assigns rooms when switching back to accommodation", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026"); // 2 nights, 3 days

    await addEmployee(0, 1, "Somchai");
    await addNextBlock(); // accommodation
    // Move it to per-diem first so accommodation becomes free again.
    await changeBlockCategory(0, "ອັດຕາກິນຂອງພະນັກງານ");
    await waitFor(() => expect(subitemRows()).toHaveLength(1));
    expect(screen.getByTestId("subitem-amount-0")).toHaveValue("300,000.00");

    // Now switch back to accommodation.
    await changeBlockCategory(0, "ຄ່າທີ່ພັກ");

    // Per-diem rows (stale sub-items) gone; a fresh auto-assigned room appears.
    await waitFor(() => expect(roomRows()).toHaveLength(1));
    expect(subitemRows()).toHaveLength(0);
    // 2 nights × 200,000 — recomputed for accommodation, not the 300,000 per-diem.
    expect(screen.getByTestId("room-amount-0")).toHaveValue("400,000.00");
  });

  it("resets to a single blank row when switching to a generic category", async () => {
    renderForm();
    await setDates("10/06/2026", "12/06/2026");

    await addEmployee(0, 1, "Somchai");
    await addNextBlock(); // accommodation
    // Go to per-diem so there are populated sub-items to clear.
    await changeBlockCategory(0, "ອັດຕາກິນຂອງພະນັກງານ");
    await waitFor(() => expect(subitemRows()).toHaveLength(1));
    expect(screen.getByTestId("subitem-amount-0")).toHaveValue("300,000.00");

    // Switch to a generic (non-auto) category.
    await changeBlockCategory(0, "ຄ່າອື່ນໆ");

    // Exactly one blank row — the carried-over per-diem amount is cleared.
    await waitFor(() =>
      expect(screen.getByTestId("subitem-amount-0")).toHaveValue(""),
    );
    expect(subitemRows()).toHaveLength(1);
    expect(roomRows()).toHaveLength(0);
  });
});
