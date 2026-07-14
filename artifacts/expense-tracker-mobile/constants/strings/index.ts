/**
 * Single source of truth for the mobile app's user-facing strings.
 *
 * Every screen reads its text from here through the `useI18n()` hook so the
 * Lao + English wording stays consistent and the active language can be
 * switched at runtime. Use the `bi` helper from `./format` for combined
 * `"<lao> (<en>)"` strings.
 */
export { bi } from "./format";

import { landingLo, landingEn } from "./landing";
import { homeLo, homeEn } from "./home";
import { settingsLo, settingsEn } from "./settings";
import { waitingLo, waitingEn } from "./waiting";
import { newTripLo, newTripEn } from "./newTrip";
import { tripDetailLo, tripDetailEn } from "./tripDetail";
import { summaryLo, summaryEn } from "./summary";
import { exchangeLogLo, exchangeLogEn } from "./exchangeLog";
import { externalLo, externalEn } from "./external";
import { batchExportLo, batchExportEn } from "./batchExport";
import { addExpenseLo, addExpenseEn } from "./addExpense";
import { navLo, navEn } from "./nav";
import { perDiemLo, perDiemEn } from "./perDiem";
import { ledgerLo, ledgerEn } from "./ledger";
import { onboardingLo, onboardingEn } from "./onboarding";
import { pendingLo, pendingEn } from "./pending";
import { notificationsLo, notificationsEn } from "./notifications";

/** Supported locales — Lao is the default. */
export type Locale = "lo" | "en";

/**
 * The locale the app falls back to when no explicit preference is stored.
 *
 * Consumed by both `LanguageProvider` (initial state + unprovided-context
 * fallback) and the e2e suite (`e2e/i18n.ts`), so switching the default updates
 * the runtime app and the Playwright selectors in lockstep.
 */
export const DEFAULT_LOCALE: Locale = "lo";

/** Master string tree keyed by locale, grouped by screen module. */
export const strings = {
  lo: {
    landing: landingLo,
    home: homeLo,
    settings: settingsLo,
    waiting: waitingLo,
    newTrip: newTripLo,
    tripDetail: tripDetailLo,
    summary: summaryLo,
    exchangeLog: exchangeLogLo,
    external: externalLo,
    batchExport: batchExportLo,
    addExpense: addExpenseLo,
    nav: navLo,
    perDiem: perDiemLo,
    ledger: ledgerLo,
    onboarding: onboardingLo,
    pending: pendingLo,
    notifications: notificationsLo,
  },
  en: {
    landing: landingEn,
    home: homeEn,
    settings: settingsEn,
    waiting: waitingEn,
    newTrip: newTripEn,
    tripDetail: tripDetailEn,
    summary: summaryEn,
    exchangeLog: exchangeLogEn,
    external: externalEn,
    batchExport: batchExportEn,
    addExpense: addExpenseEn,
    nav: navEn,
    perDiem: perDiemEn,
    ledger: ledgerEn,
    onboarding: onboardingEn,
    pending: pendingEn,
    notifications: notificationsEn,
  },
} as const;

/** Resolved string tree for a single locale. */
export type Strings = (typeof strings)["lo"];

// Backward-compatible per-module named exports (Lao defaults). These keep
// existing direct imports (and unit tests) working without a provider.
export { landing } from "./landing";
export { home } from "./home";
export { settings } from "./settings";
export { waiting } from "./waiting";
export { newTrip } from "./newTrip";
export { tripDetail } from "./tripDetail";
export { summary } from "./summary";
export { exchangeLog } from "./exchangeLog";
export { external } from "./external";
export { batchExport } from "./batchExport";
export { addExpense } from "./addExpense";
export { nav } from "./nav";
export { perDiem } from "./perDiem";
export { ledger } from "./ledger";
export { onboarding } from "./onboarding";
export { pending } from "./pending";
export { notifications } from "./notifications";
