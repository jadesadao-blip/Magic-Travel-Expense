/**
 * Extends app.json so the web base path can be set at build time.
 *
 * WHY THIS EXISTS
 * ───────────────
 * `app.json` hardcodes `experiments.baseUrl: "/mobile"`, which is where the
 * Replit deployment serves the app from. GitHub Pages serves a project site
 * from `/<repo-name>/` instead, and a local `expo export` preview wants `/`.
 * A wrong base path is silent and total: the HTML loads, every asset 404s, and
 * the page renders blank.
 *
 * So the base path comes from `EXPO_BASE_URL`, defaulting to the Replit value
 * so existing deploys are untouched.
 */

const appJson = require("./app.json");

module.exports = () => {
  const baseUrl = process.env.EXPO_BASE_URL ?? "/mobile";

  return {
    ...appJson.expo,
    experiments: {
      ...appJson.expo.experiments,
      // "" is how Expo expresses "served from the domain root". A bare "/"
      // produces doubled slashes in asset URLs.
      baseUrl: baseUrl === "/" ? "" : baseUrl.replace(/\/+$/, ""),
    },
  };
};
