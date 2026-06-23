---
name: react-native-keyboard-controller Expo Go incompatibility
description: react-native-keyboard-controller crashes at module init time in Expo Go; must not be imported in root layout or any eagerly-loaded module.
---

## Rule
Never use `react-native-keyboard-controller` in a module that is eagerly required by the root layout (e.g. `_layout.tsx`). The package requires a native TurboModule `"KeyboardController"` that is **not bundled in Expo Go**. Using it causes a hard module-init crash with "You are not using Expo Go" — before the JS error reporter is set up, so Metro shows *zero* device errors.

## Why
`bindings.native.js` does:
```js
const RCTKeyboardController = TurboModuleRegistry.get("KeyboardController"); // null in Expo Go
const KeyboardControllerNative = RCTKeyboardController ?? new Proxy({}, { get() { throw Error(LINKING_ERROR) } });
const eventEmitter = new NativeEventEmitter(KeyboardControllerNative);
// ^ dev-mode NativeEventEmitter checks typeof nativeModule.addListener → Proxy.get fires → THROW
```
This throw at module evaluation time crashes the entire JS bundle load → "Something went wrong" in Expo Go.

## How to apply
- Remove `<KeyboardProvider>` and its import from `_layout.tsx`.
- Replace `KeyboardAwareScrollViewCompat.tsx` with a plain `ScrollView` wrapper (no keyboard-controller import).
- If keyboard-aware behaviour is needed in a screen, gate it: `Platform.OS !== 'web' && nativeModuleIsAvailable` using `TurboModuleRegistry.get("KeyboardController") != null`.
