/**
 * Whether the design-prototype routes (`/proto`, `/prototype`) are reachable.
 *
 * Enabled in local development, and in any build that opts in explicitly with
 * `EXPO_PUBLIC_ENABLE_PROTOTYPE=1` — which is how the shareable GitHub Pages
 * bundle is produced.
 *
 * A plain `__DEV__` check is not enough: a static export is a production build,
 * so `__DEV__` is false and the routes would redirect to the app root. Since
 * the Pages entry point redirects the root *to* `/proto`, that would have been
 * an infinite redirect loop rather than an obvious failure.
 *
 * A normal production app build sets neither, so the prototype stays out of it.
 */
export const PROTOTYPE_ENABLED =
  __DEV__ || process.env.EXPO_PUBLIC_ENABLE_PROTOTYPE === "1";
