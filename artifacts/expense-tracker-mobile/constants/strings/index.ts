/**
 * Single source of truth for the mobile app's user-facing strings.
 *
 * Every screen reads its text from here so the bilingual Lao + English wording
 * stays consistent and translations can be changed in one place. Use the `bi`
 * helper from `./format` for combined `"<lao> (<en>)"` strings.
 */
export { bi } from "./format";

export { landing } from "./landing";
export { home } from "./home";
export { settings } from "./settings";
export { waiting } from "./waiting";
export { newTrip } from "./newTrip";
export { tripDetail } from "./tripDetail";
export { summary } from "./summary";
export { exchangeLog } from "./exchangeLog";
export { external } from "./external";
