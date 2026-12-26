import { isBigPictureActive, subscribeBigPicture } from "../big-picture";
import type { Node, Texture } from "@solidtv/renderer";
import type { ResidentCards } from "./texture-uploads";

export function scrollBufferHeight(viewport: number) {
  return Math.max(viewport, Math.min(2048, Math.ceil(viewport * 1.8)));
}

// Big Picture's full-width rails alternate between short and overlapping
// heroes. Resize the clipping parent only, keeping a common GL back buffer.
export function railBufferHeight(height: number, screenHeight: number, current = 0) {
  if (height < screenHeight * 0.4) return height;
  // Keep an existing grid buffer during a round trip through Home. Never
  // carry the much larger detail scrollport into an animated rail.
  const grid = current === gridBufferHeight(screenHeight) ? current : 0;
  return Math.max(height, grid, Math.ceil((screenHeight * 2) / 3));
}

function gridBufferHeight(screenHeight: number) {
  return Math.ceil(screenHeight * 0.8);
}

// Use a shared shader resolution for catalog viewports. The margins
// belong to the host element, so the renderer keeps a 1:1 pixel ratio.
export function sceneBuffer(
  width: number,
  height: number,
  screenWidth: number,
  screenHeight: number,
  catalog = false,
) {
  if (width < screenWidth * 0.8 || width > screenWidth || height < screenHeight * 0.4)
    return { width, height };
  // A full-screen catalog can hand the same context to the taller
  // detail scrollport. fitViewport only allocates the visible band.
  const logicalHeight = catalog ? scrollBufferHeight(screenHeight) : gridBufferHeight(screenHeight);
  return { width: screenWidth, height: Math.max(height, logicalHeight) };
}

// Same pixel budget as the wide toolbar, arranged for a taller panel.
export function panelBuffer(screenWidth: number, screenHeight: number) {
  return { width: Math.floor((screenWidth * 2) / 3), height: Math.floor((screenHeight * 3) / 8) };
}

// Short filters, tab strips and player bars can share a context even when
// the groups have different margins. A full panel must never displace it.
export function controlBuffer(
  width: number,
  height: number,
  screenWidth: number,
  screenHeight: number,
  picture = false,
) {
  // The Live and Sports choice rows share a context. In Big Picture the
  // larger labels and padding can take almost a quarter of the screen.
  const maxHeight = Math.ceil(screenHeight / (picture ? 4 : 5));
  if (width > screenWidth) return;
  if (height <= maxHeight) return { width: screenWidth, height: maxHeight };
  if (picture) {
    const panel = panelBuffer(screenWidth, screenHeight);
    if (width <= panel.width && height <= panel.height) return panel;
  }
}

// Large surfaces expire after a short detour. All idle surfaces are released
// when the app is hidden or the user switches layouts.
export class SceneCache<T extends { key: string; destroy(): void }> {
  private scene?: T;
  private unsubscribe?: () => void;
  private expiry?: ReturnType<typeof setTimeout>;
  private readonly page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;
  private readonly lifetime: "brief" | "foreground";

  constructor(
    page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">,
    lifetime: "brief" | "foreground" = "brief",
  ) {
    this.page = page;
    this.lifetime = lifetime;
  }

  private detach() {
    clearTimeout(this.expiry);
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.page.removeEventListener("visibilitychange", this.clear);
    const scene = this.scene;
    this.scene = undefined;
    return scene;
  }

  clear = () => {
    this.detach()?.destroy();
  };

  park(scene: T) {
    this.clear();
    if (this.page.hidden) {
      scene.destroy();
      return;
    }
    this.scene = scene;
    // Standard scrollports and Big Picture strips have different viewports.
    // Retaining both layouts during the first scroll can push the TV into swap.
    const picture = isBigPictureActive();
    this.unsubscribe = subscribeBigPicture(() => {
      if (isBigPictureActive() !== picture) this.clear();
    });
    this.page.addEventListener("visibilitychange", this.clear);
    if (this.lifetime === "brief") this.expiry = setTimeout(this.clear, 30_000);
  }

  // A short-lived panel can use the parked catalog's context. A mismatch
  // must leave its textures and expiry timer intact for the return trip.
  borrow(key: string, fits: (scene: T) => boolean) {
    if (this.scene?.key === key && fits(this.scene)) return this.detach();
  }

  take(key: string, replace?: (scene: T) => void) {
    const scene = this.detach();
    if (scene?.key === key) return scene;
    if (scene && replace) replace(scene);
    else scene?.destroy();
    return undefined;
  }
}

// Owned by exactly one GL context. Move the pin from the outgoing catalog
// to the next one without keeping a second set of full-size CPU bitmaps.
export class SceneArtwork {
  private readonly cards = new Map<string, { texture: Texture; bytes: number }>();
  private bytes = 0;
  readonly budget: number;

  // Home, Movies, Shows and Anime together use about 15 MiB for
  // their visible 1080p cells. Do not reserve any storage up front.
  constructor(budget = 18 * 1024 * 1024) {
    this.budget = budget;
  }

  private remove(key: string, transfer = false) {
    const card = this.cards.get(key);
    if (!card) return;
    this.cards.delete(key);
    this.bytes -= card.bytes;
    if (!transfer) card.texture.preventCleanup = false;
  }

  get usedBytes() {
    return this.bytes;
  }

  trim(limit: number) {
    while (this.bytes > limit && this.cards.size) this.remove(this.cards.keys().next().value!);
  }

  discard(key: string) {
    this.remove(key);
  }

  clear = () => {
    for (const key of this.cards.keys()) this.remove(key);
  };

  has(key: string) {
    return this.cards.get(key)?.texture.state === "loaded";
  }

  take(key: string, owner?: ResidentCards, makeRoom?: (bytes: number) => void) {
    const card = this.cards.get(key);
    if (!card) return;
    if (card.texture.state !== "loaded") {
      this.remove(key);
      return;
    }
    if (owner) {
      if (owner.available < card.bytes) makeRoom?.(card.bytes);
      if (!owner.claim(card.texture, card.bytes)) return;
    } else card.texture.preventCleanup = true;
    this.remove(key, true);
    return card.texture;
  }

  park(key: string, slot: Pick<Node, "texture">, bytes: number, pin = true) {
    const texture = slot.texture;
    if (!texture || !bytes || bytes > this.budget || texture.state !== "loaded") return;
    this.remove(key);
    this.trim(this.budget - bytes);
    // React's sprite strip releases every pin still attached at unmount.
    // Transfer ownership before it tears down the outgoing row.
    slot.texture = null;
    // Reversing a scroll can borrow discarded cards only while the
    // renderer still has space. Cross-tab transfers keep their pin.
    texture.preventCleanup = pin;
    this.cards.set(key, { texture, bytes });
    this.bytes += bytes;
  }
}

// SolidTV can reclaim unpinned textures at the next tab switch. Reserve
// part of the 64 MiB handoff budget for the rest of the initial batch so
// a warm tab does not immediately decode it all again.
export class CatalogArtwork {
  private readonly front = new SceneArtwork(24 * 1024 * 1024);
  private readonly opening = new SceneArtwork(14 * 1024 * 1024);
  private readonly ahead = new SceneArtwork(26 * 1024 * 1024);

  clear = () => {
    this.front.clear();
    this.opening.clear();
    this.ahead.clear();
  };

  has(key: string) {
    return this.front.has(key) || this.opening.has(key) || this.ahead.has(key);
  }

  take(key: string, owner: ResidentCards) {
    return (
      this.front.take(key, owner) ?? this.opening.take(key, owner) ?? this.ahead.take(key, owner)
    );
  }

  // Projected controls already pin their current texture until discard.
  takeControl(key: string) {
    return this.front.take(key);
  }

  park(key: string, slot: Pick<Node, "texture">, bytes: number, visible: boolean, opening = false) {
    if (visible) {
      this.ahead.discard(key);
      this.opening.discard(key);
      this.front.park(key, slot, bytes);
      return;
    }
    if (opening) {
      this.ahead.discard(key);
      this.opening.park(key, slot, bytes);
    } else this.ahead.park(key, slot, bytes, false);
    this.ahead.trim(this.ahead.budget - this.opening.usedBytes);
  }
}
