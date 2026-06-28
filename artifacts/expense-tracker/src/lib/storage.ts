const STORAGE_PREFIX = `${import.meta.env.BASE_URL}api/storage`.replace(/\/{2,}/g, "/");
export function storageUrl(fileUrl: string) { return `${STORAGE_PREFIX}${fileUrl}`; }

// ---------------------------------------------------------------------------
// Language preference persistence
//
// The active UI locale is mirrored to localStorage so a returning visitor sees
// their last-chosen language immediately on load, before the authenticated
// user record (which also carries a server-side `languagePreference`) arrives.
// ---------------------------------------------------------------------------
const LANGUAGE_KEY = "mte_language";
export type StoredLanguage = "lo" | "en";

export function getStoredLanguage(): StoredLanguage | null {
  try {
    const v = localStorage.getItem(LANGUAGE_KEY);
    return v === "lo" || v === "en" ? v : null;
  } catch {
    return null;
  }
}

export function setStoredLanguage(lang: StoredLanguage): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, lang);
  } catch {
    /* localStorage may be unavailable (private mode); ignore */
  }
}
