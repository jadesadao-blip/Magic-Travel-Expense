import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  strings,
  DEFAULT_LOCALE,
  type Locale,
  type Strings,
} from "@/constants/strings";

/** AsyncStorage key for the persisted language preference. */
const STORAGE_KEY = "mte_language";

interface I18nContextValue {
  /** Active locale ("lo" default, "en"). */
  lang: Locale;
  /** Resolved string tree for the active locale. */
  t: Strings;
  /** Switch to an explicit locale (persisted on device). */
  setLang: (lang: Locale) => void;
  /** Flip between lo <-> en. */
  toggle: () => void;
}

/**
 * Default value resolves to the Lao tree so any component rendered WITHOUT a
 * provider (e.g. unit tests that mount a screen in isolation) still gets valid
 * Lao copy instead of crashing. `setLang`/`toggle` are no-ops in that case.
 */
const I18nContext = createContext<I18nContextValue>({
  lang: DEFAULT_LOCALE,
  t: strings[DEFAULT_LOCALE],
  setLang: () => {},
  toggle: () => {},
});

function persist(lang: Locale) {
  // Fire-and-forget; a failed write just means the preference isn't restored
  // next launch, which is non-fatal.
  AsyncStorage.setItem(STORAGE_KEY, lang).catch(() => {});
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Default to the default locale; the stored preference (if any) is loaded
  // asynchronously below and applied once it resolves.
  const [lang, setLangState] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (active && (stored === "lo" || stored === "en")) {
          setLangState(stored);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setLang = useCallback((next: Locale) => {
    setLangState(next);
    persist(next);
  }, []);

  const toggle = useCallback(() => {
    setLangState((prev) => {
      const next: Locale = prev === "lo" ? "en" : "lo";
      persist(next);
      return next;
    });
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ lang, t: strings[lang], setLang, toggle }),
    [lang, setLang, toggle],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
