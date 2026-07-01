const { getDefaultConfig } = require("expo/metro-config");
const { FileStore } = require("metro-cache");
const fs = require("fs");
const path = require("path");

const config = getDefaultConfig(__dirname);

config.cacheStores = [
  new FileStore({
    root: path.join(__dirname, ".metro-cache"),
  }),
];

// Prepend a small web-only shim to the very top of every emitted bundle so it
// runs before the main module (expo-router/entry) evaluates and before Expo
// Router reads the current URL. The shim strips the `/mobile` base path from the
// pathname. Expo Router's stripBaseUrl is a no-op in development, so app.json's
// experiments.baseUrl is ignored by the dev server and loading the app at
// `/mobile` otherwise renders "Unmatched Route". See scripts/web-base-path-fix.js.
//
// We inject via the serializer (not serializer.getPolyfills) because Expo's web
// serializer does not honor a wrapped getPolyfills — the polyfill never lands in
// the web bundle. Prepending to the serialized output is honored on every
// platform; the shim is a self-contained IIFE that no-ops on native (no
// `window`) and in production (`__DEV__ === false`).
const basePathShim =
  fs.readFileSync(
    path.join(__dirname, "scripts", "web-base-path-fix.js"),
    "utf8",
  ) + "\n";

const origSerializer = config.serializer.customSerializer;
// Only wrap when Expo actually provides a serializer; if a future Expo/Metro
// stops setting one, leave Metro's default in place rather than breaking the
// build by returning undefined.
if (typeof origSerializer === "function") {
  config.serializer.customSerializer = async (
    entryPoint,
    preModules,
    graph,
    options,
  ) => {
    const result = await origSerializer(entryPoint, preModules, graph, options);
    // Dev-only: production web exports honor experiments.baseUrl via Expo
    // Router's own stripBaseUrl. Gate at build time on options.dev so the shim
    // is never in production bundles, independent of runtime __DEV__ ordering.
    if (!options || options.dev !== true) {
      return result;
    }
    if (typeof result === "string") {
      return basePathShim + result;
    }
    if (result && typeof result.code === "string") {
      return { ...result, code: basePathShim + result.code };
    }
    return result;
  };
}

module.exports = config;
