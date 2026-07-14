/**
 * @jest-environment jsdom
 *
 * Regression guard: EVERY mobile screen that uses a nested <Text> inside
 * <Text> must render on the web bundle (react-dom, not react-test-renderer)
 * with the global default-font patch installed.
 *
 * On react-native-web a nested Text renders as a raw DOM <span> whose style
 * is already flattened to a plain CSS object; an earlier version of the
 * defaultFont render patch wrapped that style in an ARRAY, which react-dom
 * rejects ("Failed to set an indexed property [0] on 'CSSStyleDeclaration'")
 * — crashing the whole screen into the ErrorBoundary. OnboardingGate already
 * has a dedicated guard (defaultFont.onboardingGate.test.tsx); this file
 * closes the gap for the remaining nested-Text screens:
 *
 *   app/(home)/batch-export.tsx
 *   app/(home)/external/[id].tsx
 *   app/(home)/external/new.tsx
 *   app/(home)/(tabs)/settings.tsx
 *   app/(home)/trip/new.tsx
 *   app/index.tsx
 *   components/ExternalExpenseSheet.tsx
 *   components/PendingApprovalGate.tsx
 *
 * Each test renders the REAL screen component through react-dom (the only
 * renderer where the CSSStyleDeclaration crash manifests) and asserts it
 * mounts without throwing and produces visible content.
 */

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("react-native", () => require("react-native-web"));

jest.mock("react-native-reanimated", () => {
  const React = require("react");
  const RN = require("react-native-web");
  return {
    __esModule: true,
    default: {
      View: RN.View,
      Text: RN.Text,
      Image: RN.Image,
      ScrollView: RN.ScrollView,
      createAnimatedComponent: (c: unknown) => c,
    },
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withTiming: (v: unknown) => v,
    withDelay: (_d: number, v: unknown) => v,
    withSpring: (v: unknown) => v,
    Easing: new Proxy({}, { get: () => () => 0 }),
    FadeIn: { duration: () => ({ delay: () => ({}) }) },
    FadeOut: { duration: () => ({ delay: () => ({}) }) },
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    AnimatedText: RN.Text,
  };
});

jest.mock("@expo/vector-icons", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    Feather: ({ name }: { name: string }) =>
      React.createElement(Text, null, `icon:${name}`),
  };
});

jest.mock("expo-web-browser", () => ({
  maybeCompleteAuthSession: jest.fn(),
}));

jest.mock("expo-auth-session", () => ({
  makeRedirectUri: jest.fn(() => "exp://redirect"),
}));

jest.mock("@clerk/expo", () => ({
  useSSO: () => ({ startSSOFlow: jest.fn() }),
  useAuth: () => ({
    isSignedIn: false,
    isLoaded: true,
    getToken: jest.fn().mockResolvedValue("tok"),
  }),
  useClerk: () => ({ signOut: jest.fn() }),
  useSignIn: () => ({
    isLoaded: true,
    signIn: { create: jest.fn(), password: jest.fn() },
    setActive: jest.fn(),
  }),
  useSignUp: () => ({
    isLoaded: true,
    signUp: { create: jest.fn() },
    setActive: jest.fn(),
  }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
  }),
  useLocalSearchParams: () => ({ id: "7" }),
  Redirect: () => null,
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    setQueryData: jest.fn(),
    getQueryData: jest.fn(),
    invalidateQueries: jest.fn().mockResolvedValue(undefined),
  }),
  useQuery: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: "Images" },
}));

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///doc/",
  cacheDirectory: "file:///cache/",
  writeAsStringAsync: jest.fn(),
  EncodingType: { Base64: "base64" },
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(false),
  shareAsync: jest.fn(),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: View,
  };
});

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
  showConfirm: jest.fn(),
  showMenu: jest.fn(),
}));

jest.mock("@/hooks/useColors", () => {
  const colors = jest.requireActual("@/constants/colors").default;
  return {
    useColors: () => ({
      ...colors.light,
      radius: colors.radius,
      radiusCard: colors.radiusCard,
      radiusInput: colors.radiusInput,
    }),
  };
});

jest.mock("@/i18n", () => {
  const { strings } = jest.requireActual("@/constants/strings");
  return {
    useI18n: () => ({ t: strings.lo, locale: "lo", setLocale: jest.fn() }),
    LanguageProvider: ({ children }: { children: unknown }) => children,
  };
});

// Heavy child components not themselves under test here (ReceiptViewerModal,
// share sheet, exchange card, pickers) are stubbed so each screen's own
// nested-Text markup is what actually renders.
jest.mock("@/components/ReceiptViewerModal", () => ({
  ReceiptViewerModal: () => null,
}));
jest.mock("@/components/ExternalShareSheet", () => ({
  ExternalShareSheet: () => null,
}));
jest.mock("@/components/ExternalExchangeCard", () => ({
  ExternalExchangeCard: () => null,
}));
jest.mock("@/components/DepartmentPicker", () => ({
  DepartmentPicker: () => null,
}));
jest.mock("@/components/UserAvatar", () => ({
  __esModule: true,
  default: () => null,
}));

// ── @workspace/api-client-react: generic Proxy mock ───────────────────────────
// Screens import many generated hooks; rather than enumerating each, any
// unknown `useXxx` returns a benign query/mutation shape and any
// `getXxxQueryKey` returns a stable key. Screens that need real data to reach
// their nested-Text markup get explicit overrides below.

const mockCurrentUser = {
  id: 1,
  clerkId: "u_1",
  email: "test@example.com",
  fullName: "ທ້າວ ທົດສອບ Test",
  firstName: "Test",
  lastName: "User",
  nickName: "T",
  gender: "MALE",
  phone: "020",
  department: "IT",
  role: "ADMIN",
  status: "ACTIVE",
  employeeLevelId: 11,
  isExternal: false,
  avatarUrl: null,
};

const mockExternalTrip = {
  trip: {
    id: 7,
    tripName: "Phuket Retreat",
    destination: "Phuket",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    baseCurrency: "THB",
    totalCash: 3_000_000,
    cashAmounts: null,
    hasCreditCard: false,
    exchangeRates: [{ currency: "THB", rate: 600 }],
    effectiveRates: [{ currency: "THB", rate: 600 }],
    cashBalances: [],
    exchanges: [],
  },
  activities: [
    { id: 101, tripId: 7, name: "Hotel", plannedAmount: 3_000_000, actualLak: 2_500_000 },
  ],
  expenses: [
    {
      id: 201,
      tripId: 7,
      activityId: 101,
      activityName: "Hotel",
      category: "Lodging",
      expenseDate: "2026-04-02",
      amountPaid: 5000,
      currency: "THB",
      exchangeRate: 600,
      amountLak: 3_000_000,
      paymentMethod: "CASH",
      remark: null,
      attachments: [],
    },
  ],
  summary: {
    plannedTotal: 3_000_000,
    actualTotal: 3_300_000,
    byActivity: [],
    byCategory: [],
    currencyTotals: [],
  },
};

jest.mock("@workspace/api-client-react", () => {
  const genericQuery = () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: jest.fn().mockResolvedValue({}),
    mutate: jest.fn(),
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  });
  const overrides: Record<string, unknown> = {
    __esModule: true,
    ApiError: class MockApiError extends Error {},
    customFetch: jest.fn().mockResolvedValue({}),
    BASE_CURRENCIES: ["LAK", "USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD"],
    EXCHANGE_RATE_CURRENCIES: ["USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD"],
    BUDGET_CURRENCIES: ["LAK", "USD", "CNY", "VND"],
    useGetCurrentUser: () => ({
      ...genericQuery(),
      data: mockCurrentUser,
    }),
    useGetExternalTrip: () => ({
      ...genericQuery(),
      data: mockExternalTrip,
    }),
    useListTemplates: () => ({ ...genericQuery(), data: [] }),
  };
  return new Proxy(overrides, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop.startsWith("use")) return genericQuery;
      if (prop.startsWith("get")) return (...args: unknown[]) => [prop, ...args];
      return jest.fn();
    },
  });
});

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { installDefaultFont } from "@/constants/defaultFont";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

installDefaultFont();

// Screens are required lazily inside each test so a module-load failure in
// one screen fails only that screen's test, not the whole file.
function renderScreen(load: () => React.ComponentType<any>, props: Record<string, unknown> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const Component = load();
  React.act(() => {
    root.render(React.createElement(Component, props));
  });
  return {
    container,
    cleanup: () => {
      React.act(() => root.unmount());
      container.remove();
    },
  };
}

describe("nested-Text screens render on web with the default-font patch", () => {
  it("batch-export screen", () => {
    const { container, cleanup } = renderScreen(
      () => require("../app/(home)/batch-export").default,
    );
    expect(container.textContent).toBeTruthy();
    cleanup();
  });

  it("external trip detail screen (external/[id])", () => {
    const { container, cleanup } = renderScreen(
      () => require("../app/(home)/external/[id]").default,
    );
    // The trip fixture is loaded, so the real content (not a spinner) renders.
    expect(container.textContent).toContain("Phuket Retreat");
    cleanup();
  });

  it("external trip create screen (external/new)", () => {
    const { container, cleanup } = renderScreen(
      () => require("../app/(home)/external/new").default,
    );
    expect(container.textContent).toBeTruthy();
    cleanup();
  });

  it("settings screen", () => {
    const { container, cleanup } = renderScreen(
      () => require("../app/(home)/(tabs)/settings").default,
    );
    // Current user is mocked, so the profile card (nested-Text rows) renders.
    expect(container.textContent).toContain("Test");
    cleanup();
  });

  it("trip create screen (trip/new)", () => {
    const { container, cleanup } = renderScreen(
      () => require("../app/(home)/trip/new").default,
    );
    expect(container.textContent).toBeTruthy();
    cleanup();
  });

  it("landing / sign-in screen (index)", () => {
    const { container, cleanup } = renderScreen(
      () => require("../app/index").default,
    );
    expect(container.textContent).toBeTruthy();
    cleanup();
  });

  it("ExternalExpenseSheet (open, new expense)", () => {
    const { cleanup } = renderScreen(
      () => require("../components/ExternalExpenseSheet").ExternalExpenseSheet,
      {
        visible: true,
        tripId: 7,
        tripStartDate: "2026-04-01",
        tripEndDate: "2026-04-05",
        baseCurrency: "THB",
        exchangeRates: [{ currency: "THB", rate: 600 }],
        expense: null,
        onClose: jest.fn(),
      },
    );
    // The sheet renders inside an RNW <Modal>, which portals into
    // document.body rather than the render container.
    expect(document.body.textContent).toBeTruthy();
    cleanup();
  });

  it("PendingApprovalGate", () => {
    const { container, cleanup } = renderScreen(
      () => require("../components/PendingApprovalGate").default,
    );
    expect(container.textContent).toBeTruthy();
    cleanup();
  });
});
