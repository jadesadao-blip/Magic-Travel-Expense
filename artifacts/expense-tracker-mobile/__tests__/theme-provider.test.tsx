/**
 * Behavioral tests for ThemeProvider + useColors.
 *
 * The token file is validated structurally in `theme.test.ts`; what this file
 * proves is the wiring — that an explicit Light/Dark choice in Settings
 * actually reaches the `styles(colors)` factories every screen is built from,
 * and that the OS setting is honored only while the mode is "system".
 */

import React from "react";
import { Text } from "react-native";
import { create, act } from "react-test-renderer";

import { palettes } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { ThemeProvider, useTheme, type ThemeMode } from "@/theme/ThemeProvider";

let mockSystemScheme: "light" | "dark" | null = "dark";
jest.mock("react-native/Libraries/Utilities/useColorScheme", () => ({
  __esModule: true,
  default: () => mockSystemScheme,
}));

/** Renders the active background token so assertions read as real output. */
function Probe() {
  const colors = useColors();
  return <Text testID="bg">{colors.background}</Text>;
}

function ModeSetter({ mode }: { mode: ThemeMode }) {
  const { setMode } = useTheme();
  React.useEffect(() => {
    setMode(mode);
  }, [mode, setMode]);
  return null;
}

function renderWithTheme(ui: React.ReactNode) {
  let tree: ReturnType<typeof create>;
  act(() => {
    tree = create(<ThemeProvider>{ui}</ThemeProvider>);
  });
  return tree!;
}

function backgroundOf(tree: ReturnType<typeof create>): string {
  // react-test-renderer types `props` as `any`-erased-to-unknown, so the token
  // string has to be narrowed explicitly.
  return tree.root.findByProps({ testID: "bg" }).props.children as string;
}

beforeEach(() => {
  mockSystemScheme = "dark";
});

describe("useColors without a provider", () => {
  it("falls back to the dark palette instead of crashing", () => {
    // Screens are mounted bare in dozens of existing unit tests; the context
    // default has to produce usable colors for those to keep working.
    let tree: ReturnType<typeof create>;
    act(() => {
      tree = create(<Probe />);
    });
    expect(backgroundOf(tree!)).toBe(palettes.dark.background);
  });
});

describe("ThemeProvider in system mode", () => {
  it("follows the OS when the OS reports light", () => {
    mockSystemScheme = "light";
    expect(backgroundOf(renderWithTheme(<Probe />))).toBe(palettes.light.background);
  });

  it("follows the OS when the OS reports dark", () => {
    mockSystemScheme = "dark";
    expect(backgroundOf(renderWithTheme(<Probe />))).toBe(palettes.dark.background);
  });

  it("falls back to dark when the OS reports nothing", () => {
    // useColorScheme() returns null before the native module reports in.
    // Flashing a light canvas on launch would be worse than committing to dark.
    mockSystemScheme = null;
    expect(backgroundOf(renderWithTheme(<Probe />))).toBe(palettes.dark.background);
  });
});

describe("ThemeProvider with an explicit mode", () => {
  it("overrides a dark OS setting when the user picks light", () => {
    mockSystemScheme = "dark";
    const tree = renderWithTheme(
      <>
        <ModeSetter mode="light" />
        <Probe />
      </>,
    );
    expect(backgroundOf(tree)).toBe(palettes.light.background);
  });

  it("overrides a light OS setting when the user picks dark", () => {
    mockSystemScheme = "light";
    const tree = renderWithTheme(
      <>
        <ModeSetter mode="dark" />
        <Probe />
      </>,
    );
    expect(backgroundOf(tree)).toBe(palettes.dark.background);
  });
});
