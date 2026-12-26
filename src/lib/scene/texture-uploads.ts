import type { Node, Texture } from "@solidtv/renderer";

// A shelf usually paints dozens of identical sizes. Only borrow a backing
// store after the previous upload completed and no longer needs its pixels.
export class RasterPool {
  private readonly spare: HTMLCanvasElement[] = [];
  take(width: number, height: number) {
    for (let i = this.spare.length - 1; i >= 0; i--) {
      const canvas = this.spare[i];
      if (canvas.width === width && canvas.height === height) return this.spare.splice(i, 1)[0];
    }
  }
  recycle(canvas: HTMLCanvasElement) {
    if (canvas.width * canvas.height > 160_000) {
      canvas.width = 0;
      return;
    }
    if (this.spare.length >= 3) this.spare.shift()!.width = 0;
    this.spare.push(canvas);
  }
  clear() {
    for (const canvas of this.spare) canvas.width = 0;
    this.spare.length = 0;
  }
}

// The renderer retains the source function for reuploads. Keep its closure
// independent of the screen, image decode and React tree.
export function canvasSource(canvas: HTMLCanvasElement) {
  let source: HTMLCanvasElement | null = canvas;
  return {
    read: () => source as unknown as ImageData | null,
    discard(pool?: RasterPool) {
      if (source && pool) pool.recycle(source);
      else if (source) source.width = 0;
      source = null;
    },
  };
}

// Near cards can live solely in GL after upload. They must stay pinned
// until their slot is recycled. Leave larger windows reloadable so they
// can still be evicted by SolidTV under pressure.
export class ResidentCards {
  private readonly sizes = new WeakMap<Texture, number>();
  private readonly warm = new WeakMap<Texture, ReturnType<typeof canvasSource>>();
  private readonly pinned = new Set<Texture>();
  private bytes = 0;
  readonly budget: number;

  constructor(budget = 28 * 1024 * 1024) {
    this.budget = budget;
  }

  get available() {
    return this.budget - this.bytes;
  }

  adopt(
    texture: Texture,
    source: ReturnType<typeof canvasSource>,
    pool?: RasterPool,
    preferGpu = false,
  ) {
    const canvas = source.read();
    if (!canvas || texture.state !== "loaded") return;
    const bytes = canvas.width * canvas.height * 4;
    // A warm shelf can give the canvas back immediately if there's room
    // within the same pin budget. Otherwise it remains fully reloadable.
    if ((texture.preventCleanup || preferGpu) && this.claim(texture, bytes)) {
      this.warm.delete(texture);
      source.discard(pool);
    } else this.warm.set(texture, source);
  }

  // Distant, unpinned cards need a backing store while attached. Once a
  // shelf leaves the window only its still-resident GPU pixels are useful.
  // An evicted card must go through the regular artwork loader on return.
  retire(texture: Texture, pool?: RasterPool) {
    const bytes = this.release(texture);
    if (bytes) return bytes;
    const source = this.warm.get(texture);
    const canvas = source?.read();
    if (!source || !canvas || texture.state !== "loaded") return;
    this.warm.delete(texture);
    const size = canvas.width * canvas.height * 4;
    source.discard(pool);
    return size;
  }

  claim(texture: Texture, bytes: number) {
    if (this.bytes + bytes > this.budget || texture.state !== "loaded") return false;
    this.sizes.set(texture, bytes);
    return this.retain(texture);
  }

  retain(texture: Texture) {
    const bytes = this.sizes.get(texture);
    if (bytes === undefined || this.pinned.has(texture)) return true;
    if (texture.state !== "loaded" || this.bytes + bytes > this.budget) return false;
    this.bytes += bytes;
    this.pinned.add(texture);
    texture.preventCleanup = true;
    return true;
  }

  has(texture: Texture) {
    return this.pinned.has(texture);
  }

  release(texture: Texture) {
    if (this.pinned.delete(texture)) this.bytes -= this.sizes.get(texture)!;
    texture.preventCleanup = false;
    return this.sizes.get(texture);
  }
}

// Nodes report loads only when visible. Track the actual upload so offscreen
// slots can drop their callbacks too, including when a slot is recycled.
export class TextureUploads<T = never> {
  private readonly pending = new Map<Node, () => T | undefined>();

  // The detached slot can hand its in-flight preload to a replacement.
  cancel(node: Node) {
    return this.pending.get(node)?.();
  }

  has(node: Node) {
    return this.pending.has(node);
  }

  watch(node: Node, texture: Texture, done: (uploaded: boolean) => void) {
    this.track(node, texture, done, false);
  }

  // Binding a still-empty texture dirties the whole WebGL surface. SolidTV
  // can upload it independently, then bind the finished pixels in one frame.
  preload(node: Node, texture: Texture, done: (uploaded: boolean) => void, payload?: T) {
    if (texture.state === "loaded") {
      this.cancel(node);
      done(true);
      return;
    }
    this.track(node, texture, done, true, payload);
    if (texture.state !== "loading") texture.load();
  }

  private track(
    node: Node,
    texture: Texture,
    done: (uploaded: boolean) => void,
    preload: boolean,
    payload?: T,
  ) {
    this.cancel(node);
    const expected = preload ? node.texture : texture;
    if (preload) texture.preventCleanup = true;
    const detach = () => {
      texture.off("loaded", loaded);
      texture.off("failed", failed);
      if (preload) texture.preventCleanup = false;
      this.pending.delete(node);
      return payload;
    };
    const finish = (ok: boolean) => {
      // An emitter already dispatching may still call a removed listener.
      if (this.pending.get(node) !== detach) return;
      detach();
      if (node.texture === expected) done(ok);
    };
    const loaded = () => finish(true);
    const failed = () => finish(false);
    this.pending.set(node, detach);
    texture.on("loaded", loaded);
    texture.on("failed", failed);
  }

  clear() {
    for (const detach of this.pending.values()) detach();
  }
}
