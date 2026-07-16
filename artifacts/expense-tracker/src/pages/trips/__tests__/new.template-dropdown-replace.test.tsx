/**
 * Locks in the "template replaces seeded defaults" contract for the SECOND
 * template path: on a fresh create (no sessionStorage prefill) the default
 * seeding effect first fills one block per master category; picking a
 * template from the in-form dropdown then calls applyTemplate(), which must
 * fully REPLACE those seeded blocks (never merge with them or keep stale
 * seeded amounts) and switch the base currency to the template's.
 *
 * The whole `TripNew` page is rendered; data hooks are mocked and `fetch` is
 * stubbed so the suite runs entirely offline.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
import { strings } from "@/i18n";

const t = strings.lo;

// A USD template covering only ONE master category with two sub-item rows.
// If applyTemplate merged instead of replaced, the block count would stay at
// 3 (or grow) and/or the seeded blocks' names would survive.
const TEMPLATE = {
  id: "tpl-1",
  name: "ແມ່ແບບຕ່າງປະເທດ",
  baseCurrency: "USD",
  categories: [
    { categoryName: "ຄ່າອື່ນໆ", allocatedAmount: 123_456 },
    { categoryName: "ຄ່າອື່ນໆ", allocatedAmount: 7_890 },
  ],
};

function jsonRes(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  sessionStorage.clear();
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/users/list")) return jsonRes([]);
    if (url.includes("/api/users/levels")) return jsonRes([]);
    if (url.includes("/api/overseas-allowances")) return jsonRes([]);
    if (url.includes("/api/trip-templates")) return jsonRes([TEMPLATE]);
    return jsonRes([]);
  }) as typeof fetch;
});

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

const deleteBlockButtons = () =>
  screen.getAllByRole("button", { name: "ລຶບໝວດໝູ່" });

describe("TripNew template dropdown replaces the seeded default blocks", () => {
  it("picking a template AFTER default seeding fully replaces the 3 seeded blocks", async () => {
    renderForm();

    // 1. Fresh create: default seeding fills all 3 master-category blocks.
    await waitFor(() => expect(deleteBlockButtons()).toHaveLength(3));
    expect(screen.getByTestId("block-category-0")).toHaveTextContent("ຄ່າທີ່ພັກ");
    expect(screen.getByTestId("block-category-1")).toHaveTextContent("ອັດຕາກິນຂອງພະນັກງານ");
    expect(screen.getByTestId("block-category-2")).toHaveTextContent("ຄ່າອື່ນໆ");

    // 2. Pick the template via the in-form dropdown (Radix Select).
    const placeholder = await screen.findByText(t.tripNew.templatePlaceholder);
    const trigger = placeholder.closest("button")!;
    expect(trigger).not.toBeNull();
    await userEvent.click(trigger);
    const option = await screen.findByRole("option", {
      name: new RegExp(TEMPLATE.name),
    });
    await userEvent.click(option);

    // 3. Blocks are REPLACED: exactly one block, the template's category —
    //    the seeded accommodation/per-diem blocks are gone (not merged in).
    await waitFor(() => expect(deleteBlockButtons()).toHaveLength(1));
    expect(screen.getByTestId("block-category-0")).toHaveTextContent("ຄ່າອື່ນໆ");
    expect(screen.queryByText("ຄ່າທີ່ພັກ", { selector: "[data-testid^='block-category-'] *" })).toBeNull();

    // Template banner confirms applyTemplate ran.
    expect(
      screen.getByText(t.tripNew.usingTemplate(TEMPLATE.name)),
    ).toBeInTheDocument();

    // 4. Sub-item amounts are the template's own — no stale seeded amounts.
    const amounts = screen
      .getAllByTestId(/^subitem-amount-\d+$/)
      .map((i) => (i as HTMLInputElement).value)
      .sort();
    expect(amounts).toEqual(["123,456.00", "7,890.00"]);

    // 5. Base currency switched to the template's USD — each sub-item row's
    //    currency picker now shows USD (seeded rows were LAK).
    const currencyTriggers = screen
      .getAllByRole("combobox")
      .filter((el) => el.textContent?.trim() === "USD");
    expect(currencyTriggers.length).toBeGreaterThanOrEqual(2);

    // 6. Give any late effects extra ticks — nothing re-seeds afterwards.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(deleteBlockButtons()).toHaveLength(1);
    expect(
      screen
        .getAllByTestId(/^subitem-amount-\d+$/)
        .map((i) => (i as HTMLInputElement).value)
        .sort(),
    ).toEqual(["123,456.00", "7,890.00"]);
  });
});
