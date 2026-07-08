/**
 * Thin indirection around the native-only modules used to save + share a
 * fetched PDF on iOS/Android. Kept in its own module so:
 *   - the dynamic imports stay lazy (never loaded on web, which returns early)
 *   - unit tests can `jest.mock("@/utils/lazyNativeModules")` and exercise the
 *     native branch without hitting a real `import()` (unsupported under jest's
 *     CJS runtime)
 */

export function importFileSystem() {
  return import("expo-file-system/legacy");
}

export function importSharing() {
  return import("expo-sharing");
}
