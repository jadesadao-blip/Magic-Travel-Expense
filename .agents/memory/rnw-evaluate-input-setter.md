---
name: RNW controlled input setter pattern for e2e
description: How to reliably set React controlled input values in React Native Web from Playwright e2e tests.
---

## Rule
Use `page.evaluate` with the native prototype setter + `input` event to reliably trigger `onChangeText` in RNW controlled inputs. `fill()` and `pressSequentially()` fail when the component containing the input re-mounts on every parent state change (e.g. an inline `FormFields` function component inside a parent).

## Inputs vs Textareas
RNW renders `<TextInput>` as `<input>` by default, but as `<textarea>` when `multiline={true}`. Using `HTMLInputElement.prototype.value` setter on a textarea causes "Illegal invocation". Always detect the element type and use the matching prototype:

```ts
await page.evaluate((value) => {
  const el = document.querySelector('[placeholder="..."]') as HTMLTextAreaElement | HTMLInputElement | null;
  if (!el) throw new Error("input not found");
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, "myValue");
```

**Why:** React synthetic events use pooling; Playwright's `fill()` bypasses the synthetic event system when the DOM element has been replaced between keystrokes due to component remounting. The native setter + bubbling `input` event is what React's change-detection hooks into.

**How to apply:** Any e2e test filling RNW TextInput fields, especially inside components that re-render frequently (sheet/modal forms).
