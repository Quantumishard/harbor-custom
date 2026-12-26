import { createElement, type CSSProperties } from "react";
import { convertCSSStyleToLightning } from "@plextv/react-lightning-plugin-css-transform";
import { FlexRoot } from "@plextv/react-lightning-plugin-flexbox";
import type { Node as SceneNode, Renderer } from "@solidtv/renderer";
import { labelTexture, textLayers, textMeasurements } from "./text-layer";
import { yogaStyle } from "./lightning-flexbox";
import { SceneHost, singleSceneLabel, type SceneProps, type SpriteStrip } from "./jsx-runtime";

export function translateStyle(style: CSSProperties) {
  const { width, height, top, left, opacity, backgroundColor, overflow, transform } = style;
  return (
    convertCSSStyleToLightning({
      width,
      height,
      top,
      left,
      opacity,
      backgroundColor,
      overflow,
      transform,
    } as Parameters<typeof convertCSSStyleToLightning>[0]) ?? {}
  );
}

// Most of a shelf is the same resolved div or section with different
// coordinates. Keep Plex's paint conversion with that resolved class.
// Numeric CSS pixels can be placed directly without parsing another style.
function sceneBoxes() {
  const paints = new WeakMap<CSSProperties, ReturnType<typeof translateStyle>>();
  return (base: CSSProperties, style: CSSProperties) => {
    const { top, left, width, height, transform, overflow, opacity, backgroundColor } = style;
    if (
      transform != null ||
      overflow !== base.overflow ||
      backgroundColor !== base.backgroundColor ||
      (top != null && typeof top !== "number") ||
      (left != null && typeof left !== "number") ||
      (width != null && typeof width !== "number") ||
      (height != null && typeof height !== "number")
    )
      return translateStyle(style);
    let paint = paints.get(base);
    if (!paint) {
      paint = translateStyle({ backgroundColor, overflow });
      paints.set(base, paint);
    }
    const box = { ...paint };
    if (typeof opacity === "number") box.alpha = opacity;
    if (top != null) box.y = box.top = top;
    if (left != null) box.x = box.left = left;
    if (width != null) box.w = width;
    if (height != null) box.h = height;
    return box;
  };
}

function px(value: string) {
  return value.endsWith("px") ? Number.parseFloat(value) : undefined;
}

// A scroll layer can be remounted on every tab change. Keep only the
// resolved properties, never the host, probe or live CSSStyleDeclaration.
function measurements() {
  return { styles: new Map<string, CSSProperties>(), text: textMeasurements() };
}
const scrollStyles = new Map<string, ReturnType<typeof measurements>>();

function styleCache(host: HTMLElement, scope?: string) {
  if (!scope) return measurements();
  const key = scope + "\n" + host.localName + " " + host.className;
  let cache = scrollStyles.get(key);
  if (!cache) {
    if (scrollStyles.size >= 12) scrollStyles.delete(scrollStyles.keys().next().value!);
    cache = measurements();
    scrollStyles.set(key, cache);
  }
  return cache;
}

// Resolve the cascade, media queries and theme variables once per distinct
// class list. There is no DOM counterpart for each item in a shelf.
type StyleResolver = ((tag: string, classes: string) => CSSProperties) & {
  rasterize?: ReturnType<typeof textLayers>;
};

export function sceneStyles(host: HTMLElement, scope?: string): StyleResolver {
  const { styles: cache, text } = styleCache(host, scope);
  function resolve(tag: string, classes: string) {
    const key = tag + " " + classes;
    const old = cache.get(key);
    if (old) return old;
    // Every catalog root has fixed div tracks and section shelves. Append
    // their probes before the first computed-style read so Blink can resolve
    // all three in one layout, even on a page with hundreds of controls.
    const probes = new Map<string, HTMLElement>();
    function add(name: string, className = "") {
      const id = name + " " + className;
      if (cache.has(id)) return;
      const probe = document.createElement(name);
      probe.className = className;
      probe.style.cssText =
        "position:absolute;visibility:hidden;pointer-events:none;transition:none;animation:none";
      probes.set(id, probe);
    }
    add(tag, classes);
    if (tag === "main") {
      add("div");
      add("section");
    }
    host.append(...probes.values());
    try {
      for (const [id, probe] of probes) cache.set(id, readStyle(probe));
      return cache.get(key)!;
    } finally {
      for (const probe of probes.values()) probe.remove();
    }
  }
  // Bind the current host only on the resolver. The shared cache keeps
  // plain measurements so a returning tab never retains the old page.
  resolve.rasterize = textLayers(host, text);
  return resolve;
}

function readStyle(probe: HTMLElement): CSSProperties {
  const s = getComputedStyle(probe);
  return {
    backgroundColor: s.backgroundColor,
    color: s.color,
    fontFamily: s.fontFamily,
    fontSize: px(s.fontSize),
    fontWeight: s.fontWeight,
    opacity: Number(s.opacity),
    overflow: s.overflow,
    display: s.display,
    flexDirection: s.flexDirection as CSSProperties["flexDirection"],
    alignItems: s.alignItems,
    alignSelf: s.alignSelf,
    direction: s.direction as CSSProperties["direction"],
    justifyContent: s.justifyContent,
    flexWrap: s.flexWrap as CSSProperties["flexWrap"],
    flexGrow: Number(s.flexGrow),
    flexShrink: Number(s.flexShrink),
    flexBasis: px(s.flexBasis),
    rowGap: px(s.rowGap),
    columnGap: px(s.columnGap),
    marginLeft: px(s.marginLeft),
    marginRight: px(s.marginRight),
    marginTop: px(s.marginTop),
    marginBottom: px(s.marginBottom),
    paddingLeft: px(s.paddingLeft),
    paddingRight: px(s.paddingRight),
    paddingTop: px(s.paddingTop),
    paddingBottom: px(s.paddingBottom),
    borderRadius: px(s.borderTopLeftRadius),
  };
}

export function flexStyles(style: CSSProperties) {
  const {
    flexGrow,
    flexShrink,
    flexBasis,
    flexWrap,
    flexDirection,
    alignItems,
    justifyContent,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
    paddingLeft,
    paddingRight,
    paddingTop,
    paddingBottom,
  } = style;
  return {
    flexGrow,
    flexShrink,
    flexBasis,
    flexDirection,
    flexWrap,
    alignItems: alignItems === "normal" ? "stretch" : alignItems,
    justifyContent: justifyContent === "normal" ? "flex-start" : justifyContent,
    rowGap: style.rowGap ?? style.gap,
    columnGap: style.columnGap ?? style.gap,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
    paddingLeft,
    paddingRight,
    paddingTop,
    paddingBottom,
  };
}

// A single intrinsic label in a fixed row needs no independent Yoga
// root. If a theme changes sizing or alignment, let Yoga handle it.
export function placeFlexLabel(
  row: CSSProperties,
  label: CSSProperties,
  width: number,
  height: number,
  w: number,
  h: number,
) {
  const {
    paddingLeft: left = 0,
    paddingRight: right = 0,
    paddingTop: top = 0,
    paddingBottom: bottom = 0,
  } = row;
  if (
    row.direction === "rtl" ||
    row.flexDirection !== "row" ||
    row.flexWrap !== "nowrap" ||
    row.alignItems !== "center" ||
    (row.justifyContent !== "space-between" &&
      row.justifyContent !== "flex-start" &&
      row.justifyContent !== "normal") ||
    typeof left !== "number" ||
    typeof right !== "number" ||
    typeof top !== "number" ||
    typeof bottom !== "number" ||
    label.display !== "block" ||
    label.flexGrow ||
    label.flexBasis != null ||
    label.transform ||
    (label.alignSelf && label.alignSelf !== "auto") ||
    label.marginLeft ||
    label.marginRight ||
    label.marginTop ||
    label.marginBottom ||
    w > width - left - right ||
    h > height - top - bottom
  )
    return;
  return { x: Math.round(left), y: Math.round((height + top - bottom - h) / 2) };
}

// A strip has no per-sprite flex, input or component state. React owns its
// lifecycle and Yoga positions the parent. Bind the identical fixed-size
// leaves directly, avoiding a Fiber and a Yoga allocation for each slot.
export function spriteStripRef(
  renderer: Pick<Renderer, "createNode">,
  nodes: Map<string, SceneNode>,
  strip: SpriteStrip,
  bindTrack?: (view: { node: SceneNode } | null) => void,
) {
  const slots: SceneNode[] = [];
  let layer: SceneNode | undefined;
  let ring: SceneNode | undefined;
  return (view: { node: SceneNode } | null) => {
    for (let i = 0; i < slots.length; i++) {
      const id = strip.prefix + i;
      const node = slots[i];
      if (nodes.get(id) === node) nodes.delete(id);
      if (node.id < 0) continue;
      if (node.texture) node.texture.preventCleanup = false;
      node.destroy();
    }
    slots.length = 0;
    if (ring && strip.ring) {
      if (nodes.get(strip.ring.id) === ring) nodes.delete(strip.ring.id);
      if (ring.id >= 0) ring.destroy();
      ring = undefined;
    }
    if (layer && layer.id >= 0) layer.destroy();
    layer = undefined;
    bindTrack?.(view);
    if (!view) return;
    // Keep the poster layer between the React rank numerals and the ring.
    // Neither fixed layer needs its own reconciliation or event listeners.
    if (strip.ring)
      layer = renderer.createNode({ parent: view.node, w: view.node.w, h: view.node.h, color: 0 });
    for (let i = 0; i < strip.count; i++) {
      const node = renderer.createNode({
        parent: layer ?? view.node,
        x: strip.offset + i * strip.step,
        w: strip.width,
        h: strip.height,
        color: 0xffffffff,
        alpha: 0,
      });
      slots.push(node);
      nodes.set(strip.prefix + i, node);
    }
    if (strip.ring) {
      const { id, margin, height } = strip.ring;
      ring = renderer.createNode({
        parent: view.node,
        y: -margin,
        w: strip.width + 2 * margin,
        h: height + 2 * margin,
        color: 0xffffffff,
        alpha: 0,
      });
      nodes.set(id, ring);
    }
  };
}

// Headers just outside the viewport should already have glyphs on the
// first frame of a glide. The texture belongs to the mounted label.
function preloadLabel(view: { node: SceneNode } | null) {
  if (view) view.node.textureOptions = { preload: true };
}

function fixedStyle<T>(style: T) {
  return style;
}

export function lightningHost(
  host: HTMLElement,
  width: number,
  nodes: Map<string, SceneNode>,
  renderer: Renderer,
  resolve = sceneStyles(host),
  rasterize = resolve.rasterize ?? textLayers(host),
) {
  let measure: CanvasRenderingContext2D | undefined;
  const box = sceneBoxes();
  const strips = new Map<string, { key: string; ref: ReturnType<typeof spriteStripRef> }>();
  const refs = new Map<string, (view: { node: SceneNode } | null) => void>();
  const ref = (id: string) => {
    if (!refs.has(id))
      refs.set(id, (view) => {
        if (view) nodes.set(id, view.node);
        else nodes.delete(id);
      });
    return refs.get(id);
  };
  function textNode(label: ReturnType<typeof labelTexture>, style: object, binding = preloadLabel) {
    return createElement("lng-view", {
      ref: binding,
      style,
      texture: { type: "ImageTexture", props: label.props },
    });
  }
  const flexChild = (props: SceneProps): React.ReactNode => render(props, true);
  function render(props: SceneProps, inFlex = false) {
    const position = inFlex ? yogaStyle : fixedStyle;
    const { tag, children, className = "", style: overrides } = props;
    if (props.textLayer) {
      const layer = props.textLayer;
      const textureProps = rasterize(className, overrides ?? {}, layer);
      return createElement("lng-view", {
        style: position({ x: layer.left, w: layer.width, h: layer.height, color: 0xffffffff }),
        texture: { type: "ImageTexture", props: textureProps },
      });
    }
    const base = resolve(tag, className);
    const style = { ...base, ...overrides };
    if (style.display === "none") return null;
    const id = props["data-node"];
    const binding = id ? ref(id) : undefined;
    const flex = style.display === "flex" || style.display === "inline-flex";
    const translated =
      inFlex || flex ? { ...box(base, style), ...flexStyles(style) } : box(base, style);
    const strip = props["data-scene-strip"];
    if (strip) {
      const key = JSON.stringify(strip);
      let entry = strips.get(strip.prefix);
      if (entry?.key !== key) {
        entry = { key, ref: spriteStripRef(renderer, nodes, strip, binding) };
        strips.set(strip.prefix, entry);
      }
      return createElement("lng-view", { ref: entry.ref, style: position(translated) }, children);
    }
    if (typeof children === "string" || typeof children === "number") {
      measure ??= document.createElement("canvas").getContext("2d")!;
      const label = labelTexture(String(children), style, width, measure);
      return textNode(
        label,
        position({ ...translated, w: label.w, h: label.h, color: 0xffffffff }),
        binding,
      );
    }
    if (flex && !inFlex) {
      const layout = translated as NonNullable<React.ComponentProps<typeof FlexRoot>["style"]>;
      const w = layout.w ?? width;
      const h = layout.h ?? 44;
      const child = singleSceneLabel(children);
      if (child && typeof w === "number" && typeof h === "number") {
        const ink = resolve(child.tag, child.className ?? "");
        measure ??= document.createElement("canvas").getContext("2d")!;
        const label = labelTexture(String(child.children), ink, width, measure);
        const offset = placeFlexLabel(style, ink, w, h, label.w, label.h);
        if (offset)
          return createElement(
            "lng-view",
            {
              ref: binding,
              style: { ...box(base, style), w, h },
            },
            textNode(label, {
              ...box(ink, ink),
              ...offset,
              w: label.w,
              h: label.h,
              color: 0xffffffff,
            }),
          );
      }
      return createElement(FlexRoot, {
        style: yogaStyle({ ...layout, w, h }),
        children: createElement(SceneHost.Provider, { value: flexChild }, children),
      });
    }
    return createElement("lng-view", { ref: binding, style: position(translated) }, children);
  }
  return render;
}
