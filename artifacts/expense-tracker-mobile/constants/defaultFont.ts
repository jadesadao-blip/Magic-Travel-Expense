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

/**
 * Walks a single-child wrapper chain (Provider → LocaleProvider → host) and
 * returns a clone of the chain with `fontFamily` merged into the host
 * element's plain-object style. Returns null when no host element is found
 * within the depth limit.
 */
function patchHostDescendant(
  element: React.ReactElement,
  depth: number,
): React.ReactElement | null {
  if (depth > 4) return null;
  if (typeof element.type === "string") {
    const style = (element.props as { style?: object }).style;
    if (
      style != null &&
      (typeof style !== "object" || Array.isArray(style))
    ) {
      // Never produce a non-plain-object style on a raw DOM element.
      return null;
    }
    return React.cloneElement(element, {
      style: { fontFamily: DEFAULT_FONT, ...(style ?? {}) },
    } as Partial<typeof element.props>);
  }
  const child = (element.props as { children?: unknown }).children;
  if (!React.isValidElement(child)) return null;
  const patchedChild = patchHostDescendant(child, depth + 1);
  if (!patchedChild) return null;
  return React.cloneElement(element, undefined, patchedChild);
}

function applyDefaultFont(Component: unknown): void {
  const c = Component as Renderable;
  if (!c || c.__defaultFontApplied) return;
  const originalRender = c.render;
  if (typeof originalRender !== "function") return;
  c.render = function patchedRender(...args: unknown[]): React.ReactElement {
    const element = originalRender.apply(this, args);
    // A nested <Text> (Text inside Text) renders as a raw DOM <span> on web:
    // its style has already been flattened to a plain CSS object, so wrapping
    // it in an ARRAY crashes react-dom ("Failed to set an indexed property
    // [0] on 'CSSStyleDeclaration'"). Raw DOM elements must therefore only
    // ever receive a plain-object style. Nested spans inherit font-family
    // from their styled parent via the normal CSS cascade, so leave them
    // untouched.
    if (typeof element.type === "string") return element;
    // Top-level <Text> on web returns wrapper components (a
    // TextAncestorContext.Provider, sometimes a LocaleProvider) around the raw
    // DOM <div>; a style prop cloned onto a wrapper is silently discarded, so
    // descend the single-child chain and patch the host element instead —
    // merged as a plain object (explicit fontFamily in the flattened style
    // still wins, and object styles can never trigger the
    // CSSStyleDeclaration crash).
    const patched = patchHostDescendant(element, 0);
    if (patched) return patched;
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
