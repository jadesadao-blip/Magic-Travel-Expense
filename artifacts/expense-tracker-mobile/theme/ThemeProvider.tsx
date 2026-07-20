import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";

import { palettes, type ColorScheme } from "@/constants/theme";

/** AsyncStorage key for the persisted theme preference. */
const STORAGE_KEY = "mte_theme";

/**
 * What the user picked. `"system"` defers to the OS appearance setting and is
 * the default, so the app matches whatever the rest of the phone is doing.
 */
export type ThemeMode = "system" | "light" | "dark";

const MODES: readonly ThemeMode[] = ["system", "light", "dark"];

function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

interface ThemeContextValue {
  /** The user's stored preference, which may be `"system"`. */
  mode: ThemeMode;
  /** The scheme actually being rendered, after resolving `"system"`. */
  scheme: ColorScheme;
  /** Pick an explicit mode (persisted on device). */
  setMode: (mode: ThemeMode) => void;
}

/**
 * Default resolves to the dark scheme so a component mounted WITHOUT a provider
 * (unit tests mounting a screen in isolation) still renders valid colors rather
 * than crashing — the same escape hatch `LanguageProvider` uses. Dark is the
 * right fallback because it's what the app shipped as before this existed.
 */
const ThemeContext = createContext<ThemeContextValue>({
  mode: "system",
  scheme: "dark",
  setMode: () => {},
});

function persist(mode: ThemeMode) {
  // Fire-and-forget; a failed write just means the preference isn't restored
  // next launch, which is non-fatal.
  AsyncStorage.setItem(STORAGE_KEY, mode).catch(() => {});
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("system");
  const systemScheme = useColorScheme();

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (active && isThemeMode(stored)) setModeState(stored);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    persist(next);
  }, []);

  // `useColorScheme()` returns null before the native module reports in (and
  // always, on some web targets). Fall back to dark rather than flashing a
  // light canvas on launch.
  const scheme: ColorScheme =
    mode === "system" ? (systemScheme === "light" ? "light" : "dark") : mode;

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, scheme, setMode }),
    [mode, scheme, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

/** The resolved palette for the active scheme. */
export function usePalette() {
  return palettes[useTheme().scheme];
}
