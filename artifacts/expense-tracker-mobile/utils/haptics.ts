import { Platform } from "react-native";

/**
 * Cross-platform haptic feedback.
 *
 * `expo-haptics` is a native-only module — importing it eagerly pulls native
 * bindings into the web bundle, so it is required lazily behind a Platform
 * check, matching the pattern in `utils/lazyNativeModules.ts`. On web every
 * function here is a no-op.
 *
 * Every call is fire-and-forget and swallows errors: a device with haptics
 * disabled, or an emulator without a vibrator, must never break the action the
 * feedback was attached to.
 */

type HapticsModule = typeof import("expo-haptics");

let cached: HapticsModule | null = null;

function haptics(): HapticsModule | null {
  if (Platform.OS === "web") return null;
  if (!cached) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      cached = require("expo-haptics") as HapticsModule;
    } catch {
      return null;
    }
  }
  return cached;
}

function run(fn: (h: HapticsModule) => Promise<void>) {
  const h = haptics();
  if (!h) return;
  try {
    fn(h).catch(() => {});
  } catch {
    // Ignore — haptics are decorative.
  }
}

/** A tap landed: chip toggled, tab switched, row selected. The lightest cue. */
export function tapFeedback() {
  run((h) => h.impactAsync(h.ImpactFeedbackStyle.Light));
}

/** A meaningful state change: sheet opened, item added to a list. */
export function selectionFeedback() {
  run((h) => h.selectionAsync());
}

/** A destructive or high-stakes action is about to happen. */
export function warningFeedback() {
  run((h) => h.notificationAsync(h.NotificationFeedbackType.Warning));
}

/** Something the user wanted worked: expense saved, trip approved. */
export function successFeedback() {
  run((h) => h.notificationAsync(h.NotificationFeedbackType.Success));
}

/** Something failed: validation rejected, request errored. */
export function errorFeedback() {
  run((h) => h.notificationAsync(h.NotificationFeedbackType.Error));
}
