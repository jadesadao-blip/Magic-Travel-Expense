/**
 * Global default font family for every `<Text>` / `<TextInput>`.
 *
 * React Native does NOT cascade `fontFamily` the way CSS does: a `<Text>` with
 * no `fontFamily` (or a `style` that sets other props but omits `fontFamily`)
 * renders in the platform's default font — which on web is a **serif** (Times).
 * Setting `Text.defaultProps.style` only helps components that pass *no* `style`
 * at all, so it misses the common `style={{ fontSize: 14 }}` case.
 *
 * Patching the component's `render` prepends our default family *behind* whatever
 * style the component passes, so any explicit `fontFamily` still wins while every
 * un-themed `Text` gets Noto Sans Lao (which also covers Latin) instead of serif.
 */
import React from "react";
import { Text as RNText, TextInput as RNTextInput } from "react-native";

const DEFAULT_FONT = "NotoSansLao_400Regular";

type Renderable = {
  render?: (...args: unknown[]) => React.ReactElement;
  __defaultFontApplied?: boolean;
};

function applyDefaultFont(Component: unknown): void {
  const c = Component as Renderable;
  if (!c || c.__defaultFontApplied) return;
  const originalRender = c.render;
  if (typeof originalRender !== "function") return;
  c.render = function patchedRender(...args: unknown[]): React.ReactElement {
    const element = originalRender.apply(this, args);
    // A nested <Text> (Text inside Text) renders as a raw DOM <span> on web:
    // its style has already been flattened to a plain CSS object, so wrapping
    // it in an array crashes react-dom ("Failed to set an indexed property
    // [0] on 'CSSStyleDeclaration'"). Raw DOM elements inherit font-family
    // from their styled parent via the normal CSS cascade, so leave them
    // untouched.
    if (typeof element.type === "string") return element;
    const props = element.props as { style?: unknown };
    return React.cloneElement(element, {
      style: [{ fontFamily: DEFAULT_FONT }, props.style],
    } as Partial<typeof element.props>);
  };
  c.__defaultFontApplied = true;
}

/** Applies the global default font. Safe to call once at module load. */
export function installDefaultFont(): void {
  applyDefaultFont(RNText);
  applyDefaultFont(RNTextInput);
}
