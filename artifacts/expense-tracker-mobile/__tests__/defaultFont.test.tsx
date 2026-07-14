/**
 * @jest-environment jsdom
 *
 * Regression guard for the global default-font patch on the WEB preview.
 *
 * A nested <Text> inside another <Text> renders as a raw DOM <span> on web
 * whose style has already been flattened to a plain CSS object. If the patch
 * clones that raw host element with an array style, react-dom throws
 * ("Failed to set an indexed property [0] on 'CSSStyleDeclaration'") and the
 * WHOLE screen crashes into the ErrorBoundary. The patch must skip raw DOM
 * host elements (typeof element.type === "string").
 */
jest.mock("react-native", () => require("react-native-web"));

import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { Text } from "react-native";
import { installDefaultFont } from "@/constants/defaultFont";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

installDefaultFont();

function renderIntoDom(element: React.ReactElement): {
  container: HTMLElement;
  root: Root;
} {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(element);
  });
  return { container, root };
}

describe("installDefaultFont (web)", () => {
  it("renders a nested <Text> inside <Text> without throwing", () => {
    let rendered: ReturnType<typeof renderIntoDom> | undefined;
    expect(() => {
      rendered = renderIntoDom(
        <Text>
          outer <Text style={{ fontWeight: "700" }}>nested</Text>
        </Text>,
      );
    }).not.toThrow();
    expect(rendered!.container.textContent).toContain("nested");
    React.act(() => rendered!.root.unmount());
    rendered!.container.remove();
  });

  it("applies the default Lao font family to a top-level <Text>", () => {
    const { container, root } = renderIntoDom(
      <Text style={{ fontSize: 14 }}>ສະບາຍດີ</Text>,
    );
    const el = container.firstElementChild as HTMLElement;
    expect(el).not.toBeNull();
    expect(el.style.fontFamily).toContain("NotoSansLao_400Regular");
    // Other style props passed by the caller must still be applied.
    expect(el.style.fontSize).toBe("14px");
    React.act(() => root.unmount());
    container.remove();
  });

  it("lets an explicit fontFamily on the component win over the default", () => {
    const { container, root } = renderIntoDom(
      <Text style={{ fontFamily: "Inter_600SemiBold" }}>custom</Text>,
    );
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.fontFamily).toContain("Inter_600SemiBold");
    React.act(() => root.unmount());
    container.remove();
  });
});
