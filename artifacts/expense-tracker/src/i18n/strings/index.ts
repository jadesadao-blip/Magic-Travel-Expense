/**
 * Bilingual UI string catalog (Lao default + English).
 *
 * Each feature module exports a `*Lo` object (the source of truth that also
 * derives the type) and a `*En` object annotated with that type so the two
 * locales can never drift out of shape. `strings[locale]` returns the resolved
 * tree consumed via the `useI18n()` hook.
 *
 * Catalog is split into granular per-area modules so unrelated screens can be
 * edited independently without churn in one giant file.
 */
import { commonLo, commonEn } from "./common";
import { statusLo, statusEn } from "./status";
import { navLo, navEn } from "./nav";
import { appLo, appEn } from "./app";
import { dashboardLo, dashboardEn } from "./dashboard";
import { settingsLo, settingsEn } from "./settings";
import { tripsListLo, tripsListEn } from "./tripsList";
import { tripNewLo, tripNewEn } from "./tripNew";
import { tripDetailLo, tripDetailEn } from "./tripDetail";
import { tripSummaryLo, tripSummaryEn } from "./tripSummary";
import { tripsSharedLo, tripsSharedEn } from "./tripsShared";
import { modalsLo, modalsEn } from "./modals";
import { cardsLo, cardsEn } from "./cards";
import { pagesLo, pagesEn } from "./pages";
import { adminLo, adminEn } from "./admin";
import { tripBudgetLo, tripBudgetEn } from "./tripBudget";
import { tripParticipantLo, tripParticipantEn } from "./tripParticipant";
import { modalExpenseLo, modalExpenseEn } from "./modalExpense";
import { modalEditLo, modalEditEn } from "./modalEdit";
import { modalCreateTripLo, modalCreateTripEn } from "./modalCreateTrip";
import { modalImportLo, modalImportEn } from "./modalImport";
import { modalMiscLo, modalMiscEn } from "./modalMisc";
import { adminCategoriesLo, adminCategoriesEn } from "./adminCategories";
import { adminUsersLo, adminUsersEn } from "./adminUsers";
import { adminLevelsLo, adminLevelsEn } from "./adminLevels";
import { adminAdvanceCashLo, adminAdvanceCashEn } from "./adminAdvanceCash";
import { adminAllowancesLo, adminAllowancesEn } from "./adminAllowances";
import { adminTemplatesLo, adminTemplatesEn } from "./adminTemplates";
import { adminDeletedLo, adminDeletedEn } from "./adminDeleted";
import { adminMiscLo, adminMiscEn } from "./adminMisc";
import { cardExchangeLogLo, cardExchangeLogEn } from "./cardExchangeLog";
import { cardPrintableReportLo, cardPrintableReportEn } from "./cardPrintableReport";
import { cardAdvanceDisbLo, cardAdvanceDisbEn } from "./cardAdvanceDisb";
import { cardPerDiemLo, cardPerDiemEn } from "./cardPerDiem";
import { pageBatchExportLo, pageBatchExportEn } from "./pageBatchExport";
import { pageFinanceExportLo, pageFinanceExportEn } from "./pageFinanceExport";
import { libLedgerLo, libLedgerEn } from "./libLedger";
import { libParticipantLo, libParticipantEn } from "./libParticipant";
import { libUtilsLo, libUtilsEn } from "./libUtils";
import { libExcelLo, libExcelEn } from "./libExcel";
import { externalLo, externalEn } from "./external";

export const strings = {
  lo: {
    common: commonLo,
    status: statusLo,
    nav: navLo,
    app: appLo,
    dashboard: dashboardLo,
    settings: settingsLo,
    tripsList: tripsListLo,
    tripNew: tripNewLo,
    tripDetail: tripDetailLo,
    tripSummary: tripSummaryLo,
    tripsShared: tripsSharedLo,
    modals: modalsLo,
    cards: cardsLo,
    pages: pagesLo,
    admin: adminLo,
    tripBudget: tripBudgetLo,
    tripParticipant: tripParticipantLo,
    modalExpense: modalExpenseLo,
    modalEdit: modalEditLo,
    modalCreateTrip: modalCreateTripLo,
    modalImport: modalImportLo,
    modalMisc: modalMiscLo,
    adminCategories: adminCategoriesLo,
    adminUsers: adminUsersLo,
    adminLevels: adminLevelsLo,
    adminAdvanceCash: adminAdvanceCashLo,
    adminAllowances: adminAllowancesLo,
    adminTemplates: adminTemplatesLo,
    adminDeleted: adminDeletedLo,
    adminMisc: adminMiscLo,
    cardExchangeLog: cardExchangeLogLo,
    cardPrintableReport: cardPrintableReportLo,
    cardAdvanceDisb: cardAdvanceDisbLo,
    cardPerDiem: cardPerDiemLo,
    pageBatchExport: pageBatchExportLo,
    pageFinanceExport: pageFinanceExportLo,
    libLedger: libLedgerLo,
    libParticipant: libParticipantLo,
    libUtils: libUtilsLo,
    libExcel: libExcelLo,
    external: externalLo,
  },
  en: {
    common: commonEn,
    status: statusEn,
    nav: navEn,
    app: appEn,
    dashboard: dashboardEn,
    settings: settingsEn,
    tripsList: tripsListEn,
    tripNew: tripNewEn,
    tripDetail: tripDetailEn,
    tripSummary: tripSummaryEn,
    tripsShared: tripsSharedEn,
    modals: modalsEn,
    cards: cardsEn,
    pages: pagesEn,
    admin: adminEn,
    tripBudget: tripBudgetEn,
    tripParticipant: tripParticipantEn,
    modalExpense: modalExpenseEn,
    modalEdit: modalEditEn,
    modalCreateTrip: modalCreateTripEn,
    modalImport: modalImportEn,
    modalMisc: modalMiscEn,
    adminCategories: adminCategoriesEn,
    adminUsers: adminUsersEn,
    adminLevels: adminLevelsEn,
    adminAdvanceCash: adminAdvanceCashEn,
    adminAllowances: adminAllowancesEn,
    adminTemplates: adminTemplatesEn,
    adminDeleted: adminDeletedEn,
    adminMisc: adminMiscEn,
    cardExchangeLog: cardExchangeLogEn,
    cardPrintableReport: cardPrintableReportEn,
    cardAdvanceDisb: cardAdvanceDisbEn,
    cardPerDiem: cardPerDiemEn,
    pageBatchExport: pageBatchExportEn,
    pageFinanceExport: pageFinanceExportEn,
    libLedger: libLedgerEn,
    libParticipant: libParticipantEn,
    libUtils: libUtilsEn,
    libExcel: libExcelEn,
    external: externalEn,
  },
};

export type Locale = keyof typeof strings;
export type Strings = (typeof strings)["lo"];

/**
 * The locale used when the user has not explicitly chosen one. This is the
 * single source of truth shared by the runtime LanguageProvider and the e2e
 * suite, so a future change of default locale updates both in lockstep and
 * never silently breaks the Playwright tests.
 */
export const DEFAULT_LOCALE: Locale = "lo";
