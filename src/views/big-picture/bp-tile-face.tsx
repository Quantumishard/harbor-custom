import type { SceneItem } from "../home/scene-model";
import { artClass } from "./bp-art-img";

export function tileClass(ranked: boolean, fluid?: boolean) {
  return `group overflow-hidden rounded-[var(--bp-r-xs)] bg-[var(--bp-panel)] ${
    ranked ? "absolute end-0 top-0" : "relative"
  } ${ranked ? "w-[60%]" : fluid ? "w-full" : "shrink-0"}`;
}

export function tileImageClass(loaded: boolean) {
  return `object-cover transition-opacity duration-[var(--bp-dur-slow)] ${loaded ? "opacity-100" : "opacity-0"}`;
}

// One CSS plan per shape. The renderer supplies each poster's decoded
// pixels and composites its live marks into the same clipped texture.
function face(shape: "wide" | "poster") {
  return (
    <button type="button" data-bp-tile={shape} className={tileClass(false, true)}>
      <img alt="" className={artClass(tileImageClass(true))} />
      <span data-scene-media className="absolute inset-0" />
    </button>
  );
}

const poster = face("poster");
const wide = face("wide");
export const posterFace: NonNullable<SceneItem["template"]> = () => poster;
export const wideFace: NonNullable<SceneItem["template"]> = () => wide;
