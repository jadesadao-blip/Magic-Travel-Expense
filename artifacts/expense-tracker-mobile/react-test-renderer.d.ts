/**
 * Minimal ambient type declaration for react-test-renderer v19, which does not
 * ship its own TypeScript declarations. Only the surface area used by the test
 * suite is declared here.
 */
declare module "react-test-renderer" {
  import type { ReactNode } from "react";

  interface ReactTestInstance {
    readonly props: Record<string, unknown>;
    readonly type: string | React.ComponentType;
    readonly children: ReactTestInstance[];
    readonly parent: ReactTestInstance | null;
    findByProps(props: Record<string, unknown>): ReactTestInstance;
    findAllByProps(props: Record<string, unknown>): ReactTestInstance[];
    findByType(type: React.ComponentType): ReactTestInstance;
    findAllByType(type: React.ComponentType): ReactTestInstance[];
    findAll(predicate: (instance: ReactTestInstance) => boolean): ReactTestInstance[];
  }

  interface ReactTestRenderer {
    root: ReactTestInstance;
    unmount(): void;
    update(element: ReactNode): void;
    toJSON(): ReactTestRendererJSON | null;
  }

  interface ReactTestRendererJSON {
    type: string;
    props: Record<string, unknown>;
    children: ReactTestRendererJSON[] | null;
  }

  function create(element: ReactNode, options?: Record<string, unknown>): ReactTestRenderer;
  function act(callback: () => void | Promise<void>): void | Promise<void>;
}
