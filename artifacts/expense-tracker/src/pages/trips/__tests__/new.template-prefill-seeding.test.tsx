/**
 * Locks in the "template unchanged" contract: when the trip-create form is
 * prefilled from a template (sessionStorage prefill with budget categories),
 * the default category seeding effect must NOT run — it must not add the
 * missing master categories nor override the template-provided blocks.
 *
 * The whole `TripNew` page is rendered; data hooks are mocked and `fetch` is
 * stubbed so the suite runs entirely offline.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
    if (url.includes("/api/trip-templates")) return jsonRes([]);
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

describe("TripNew template prefill vs default category seeding", () => {
  it("does NOT seed defaults when a template prefill supplies categories — template blocks stay untouched", async () => {
    // A template that covers only ONE of the three master categories, with a
    // template-specific amount. If default seeding ran anyway it would either
    // bump the block count to 3 or reset the amounts.
    sessionStorage.setItem(
      "trip_prefill",
      JSON.stringify({
        source: "template",
        templateName: "ແມ່ແບບປະຈຳເດືອນ",
        suggestedName: "Trip from template",
        baseCurrency: "USD",
        categories: [
          { categoryName: "ຄ່າອື່ນໆ", subItem: "taxi", allocatedAmount: 123_456, currency: "LAK" },
          { categoryName: "ຄ່າອື່ນໆ", subItem: "printing", allocatedAmount: 7_890, currency: "LAK" },
        ],
      }),
    );

    renderForm();

    // Exactly ONE block — the template's own category. The other two master
    // categories must NOT be force-added by the default seeding effect.
    await waitFor(() => expect(deleteBlockButtons()).toHaveLength(1));
    expect(screen.getByTestId("block-category-0")).toHaveTextContent("ຄ່າອື່ນໆ");

    // Template banner confirms the prefill path (not a fresh create).
    expect(
      screen.getByText(t.tripNew.usingTemplate("ແມ່ແບບປະຈຳເດືອນ")),
    ).toBeInTheDocument();

    // The template's sub-item rows survive with their own amounts.
    const amounts = screen
      .getAllByTestId(/^subitem-amount-\d+$/)
      .map((i) => (i as HTMLInputElement).value)
      .sort();
    expect(amounts).toEqual(["123456", "7890"]);
    expect(screen.getByDisplayValue("taxi")).toBeInTheDocument();
    expect(screen.getByDisplayValue("printing")).toBeInTheDocument();

    // Give the (skipped) seeding effect extra ticks, then re-assert nothing
    // was added or overridden after the fact.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(deleteBlockButtons()).toHaveLength(1);
    expect(
      screen.getAllByTestId(/^subitem-amount-\d+$/).map((i) => (i as HTMLInputElement).value).sort(),
    ).toEqual(["123456", "7890"]);
  });

  it("still seeds all master categories on a fresh create (no prefill) — control case", async () => {
    renderForm();
    await waitFor(() => expect(deleteBlockButtons()).toHaveLength(3));
    expect(screen.getByTestId("block-category-0")).toHaveTextContent("ຄ່າທີ່ພັກ");
    expect(screen.getByTestId("block-category-1")).toHaveTextContent("ອັດຕາກິນຂອງພະນັກງານ");
    expect(screen.getByTestId("block-category-2")).toHaveTextContent("ຄ່າອື່ນໆ");
  });
});
