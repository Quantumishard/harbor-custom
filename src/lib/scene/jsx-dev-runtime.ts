import type { ElementType } from "react";
import { jsx, jsxs } from "./jsx-runtime";
export { Fragment, type JSX } from "./jsx-runtime";

/** `isStatic` marks children written out in the markup, which need no keys. */
export const jsxDEV = (type: ElementType, props: unknown, key?: string, isStatic?: boolean) =>
  (isStatic ? jsxs : jsx)(type, props, key);
