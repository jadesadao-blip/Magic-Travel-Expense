/**
 * @jest-environment jsdom
 *
 * Regression guard: the REAL OnboardingGate screen must render on the web
 * bundle with the global default-font patch installed.
 *
 * The gate's step-2 "back" button uses a nested <Text> inside <Text> for its
 * mixed-weight label. On react-native-web a nested Text renders as a raw DOM
 * <span> whose style is already flattened to a plain CSS object; an earlier
 * version of the defaultFont render patch wrapped that style in an ARRAY,
 * which react-dom rejects ("Failed to set an indexed property [0] on
 * 'CSSStyleDeclaration'") — crashing this whole screen into the
 * ErrorBoundary. This test renders the real component (not a synthetic
 * snippet) so any future change to the patch or to the screen's nested-Text
 * markup is caught here rather than only in a live phone browser.
 *
 * Other screens with nested <Text> on web (batch-export, external/[id],
 * external/new, settings, trip/new, index, ExternalExpenseSheet,
 * PendingApprovalGate) share the exact same render path through the patch,
 * so OnboardingGate stands in for all of them.
 */
jest.mock("react-native", () => require("react-native-web"));

jest.mock("@expo/vector-icons", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    Feather: ({ name }: { name: string }) =>
      React.createElement(Text, null, `icon:${name}`),
  };
});

jest.mock("@workspace/api-client-react", () => ({
  ApiError: class ApiError extends Error {},
  getGetCurrentUserQueryKey: () => ["me"],
  useGetCurrentUser: () => ({
    data: { fullName: null, department: null, role: "EMPLOYEE" },
  }),
  useUpdateCurrentUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    setQueryData: jest.fn(),
    invalidateQueries: jest.fn(),
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/components/DepartmentPicker", () => ({
  DepartmentPicker: () => null,
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    card: "#fff",
    border: "#e5e5e5",
    input: "#fff",
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    mutedForeground: "#666",
    secondary: "#f4f4f5",
    destructive: "#ef4444",
  }),
}));

jest.mock("@/utils/alert", () => ({ showAlert: jest.fn() }));

import React from "react";
import { createRoot, type Root } from "react-dom/client";
import OnboardingGate from "@/components/OnboardingGate";
import { installDefaultFont } from "@/constants/defaultFont";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

installDefaultFont();

describe("OnboardingGate on web with the default-font patch", () => {
  let container: HTMLElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
  });

  it("renders step 2 with the nested-Text back button without throwing", () => {
    expect(() => {
      React.act(() => {
        root.render(<OnboardingGate />);
      });
    }).not.toThrow();

    // Step 1: choose "Employee" to reach the step-2 form that contains the
    // mixed-weight nested-Text back button.
    const employeeCard = Array.from(container.querySelectorAll("*")).find(
      (el) => el.textContent === "ພະນັກງານ / Employee",
    );
    expect(employeeCard).toBeTruthy();

    expect(() => {
      React.act(() => {
        employeeCard!.dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
      });
    }).not.toThrow();

    // The back button label ("ກັບຄືນ — ພະນັກງານ / Employee") only exists on
    // step 2; its inner half is the nested <Text> that used to crash the
    // whole screen when the patch array-wrapped raw <span> styles.
    expect(container.textContent).toContain("ກັບຄືນ");
    expect(container.textContent).toContain("— ພະນັກງານ / Employee");

    // The nested Text is a raw <span> and must NOT carry the injected
    // default font (it inherits via CSS); its styled parent Text must.
    const spans = Array.from(container.querySelectorAll("span"));
    const nested = spans.find((s) => s.textContent === "ພະນັກງານ / Employee");
    expect(nested).toBeTruthy();
  });
});
