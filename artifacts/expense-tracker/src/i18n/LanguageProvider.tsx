import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { getStoredLanguage, setStoredLanguage } from "@/lib/storage";
import { strings, DEFAULT_LOCALE, type Locale, type Strings } from "./strings";

interface I18nContextValue {
  /** Active locale ("lo" default, "en"). */
  lang: Locale;
  /** Resolved string tree for the active locale. */
  t: Strings;
  /** Switch to an explicit locale (persisted to localStorage). */
  setLang: (lang: Locale) => void;
  /** Flip between lo <-> en. */
  toggle: () => void;
}

/**
 * Default value resolves to the Lao tree so any component rendered WITHOUT a
 * provider (e.g. unit tests that mount a page in isolation) still gets valid
 * Lao copy instead of crashing. `setLang`/`toggle` are no-ops in that case.
 */
const I18nContext = createContext<I18nContextValue>({
  lang: DEFAULT_LOCALE,
  t: strings[DEFAULT_LOCALE],
  setLang: () => {},
  toggle: () => {},
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Locale>(() => getStoredLanguage() ?? DEFAULT_LOCALE);

  const setLang = useCallback((next: Locale) => {
    setLangState(next);
    setStoredLanguage(next);
  }, []);

  const toggle = useCallback(() => {
    setLangState((prev) => {
      const next: Locale = prev === "lo" ? "en" : "lo";
      setStoredLanguage(next);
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
