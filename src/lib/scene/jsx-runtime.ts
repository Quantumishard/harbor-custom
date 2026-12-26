import {
  createContext,
  isValidElement,
  useContext,
  type CSSProperties,
  type ReactNode,
} from "react";
import { jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
export { Fragment, type JSX } from "react/jsx-runtime";

export type TextLayer = {
  maxWidth: number;
  runs: { value: string; offsetEm?: number; color?: string }[];
  mask: [number, string][];
};

export type SpriteStrip = {
  prefix: string;
  ring?: { id: string; margin: number; height: number };
  count: number;
  step: number;
  offset: number;
  width: number;
  height: number;
};
export type SceneProps = {
  "data-scene-strip"?: SpriteStrip;
  textLayer?: TextLayer & { left: number; width: number; height: number };
  tag: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  "data-node"?: string;
};
export const SceneHost = createContext<((props: SceneProps) => ReactNode) | null>(null);

function Element({ tag, ...props }: SceneProps) {
  const render = useContext(SceneHost);
  return render ? render({ tag, ...props }) : reactJsx(tag as React.ElementType, props);
}

// Only unwrap our own stateless intrinsic. A component that happens to
// accept a tag or children still needs to run its hooks and render.
export function singleSceneLabel(children: ReactNode) {
  let child = children;
  if (Array.isArray(child)) {
    let only: ReactNode;
    for (const value of child) {
      if (value == null || typeof value === "boolean") continue;
      if (only !== undefined) return;
      only = value;
    }
    child = only;
  }
  if (!isValidElement<SceneProps>(child) || child.type !== Element) return;
  const props = child.props;
  if (typeof props.children === "string" && !props.style && !props["data-node"] && !props.textLayer)
    return props;
}

// Opt in at the file boundary. Components and hooks are left to React.
// Native builds keep the original intrinsic elements and refs.
function adapt(make: typeof reactJsx): typeof reactJsx {
  return (type, props, key) =>
    typeof type === "string"
      ? make(Element, { ...(props as object), tag: type }, key)
      : make(type, props, key);
}
const enabled = import.meta.env.HARBOR_TV;
export const jsx = enabled ? adapt(reactJsx) : reactJsx;
export const jsxs = enabled ? adapt(reactJsxs) : reactJsxs;
