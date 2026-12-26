import { Renderer } from "@solidtv/renderer";
import { isPageMoving } from "./scroll-activity";
import type { LightningViewElement } from "@plextv/react-lightning";

// Plex picks constructor tokens before creating RendererMain. SolidTV 2
// has WebGL and SDF built in. Don't silently accept incompatible plugins.
export const CanvasCoreRenderer = Symbol("canvas");
export const CanvasTextRenderer = Symbol("canvasText");
export const SdfTextRenderer = Symbol("sdf");
export const WebGlCoreRenderer = Symbol("webgl");

type Options = NonNullable<ConstructorParameters<typeof Renderer>[0]> & {
  renderEngine: symbol;
  fontEngines: symbol[];
  shaders?: unknown[];
  textures?: unknown;
  plugins?: unknown[];
  debug?: boolean;
  isPrimaryRenderer?: boolean;
};

// Separate surfaces (e.g. the search filters and poster rail) share the
// browser GPU queue. An idle surface can block a different one's frame.
let lastSceneFrame = -Infinity;
let lastTransition = -Infinity;
let lastProbeEnd = -Infinity;

// During a tab handoff the old context is idle before the new one can
// produce a frame. A synchronous GL read in that gap blocks both surfaces.
export function noteSceneTransition() {
  lastTransition = performance.now();
}

export class RendererMain extends Renderer {
  constructor(options: Options, target: HTMLElement) {
    const {
      renderEngine,
      fontEngines,
      shaders,
      textures,
      plugins: _plugins,
      debug: _debug,
      isPrimaryRenderer: _primary,
      ...settings
    } = options;
    if (
      renderEngine !== WebGlCoreRenderer ||
      fontEngines.length !== 1 ||
      fontEngines[0] !== SdfTextRenderer ||
      shaders?.length ||
      textures
    ) {
      throw new Error("Unsupported React Lightning engine configuration");
    }
    // SolidTV counts quads per draw chunk. The default reserves 16,383
    // per context even for a ten-button strip. Overflow is batched.
    super({ ...settings, quadBufferSize: 512 }, target);
    this.on("frameTick", this.noteFrame);
  }

  // Harbor rasterizes CSS text into textures and registers no custom
  // shaders. SolidTV's speculative SDF compile stalls each new LG surface.
  // A future native glyph or shader still compiles on first use.
  warmNext() {
    return false;
  }

  // SolidTV compiles the logical resolution into its vertex shaders. Keep
  // that coordinate system and crop the physical back buffer at the bottom
  // and right. The WebGL origin is bottom-left, our CSS origin is top-left.
  fitViewport(width: number, height: number) {
    const { canvas, settings } = this;
    if (canvas.width === width && canvas.height === height) return;
    const gl = settings.forceWebGL2 ? canvas.getContext("webgl2") : canvas.getContext("webgl");
    if (!gl) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    this.view.canvasH = height;
    gl.viewport(0, height - settings.appHeight, settings.appWidth, settings.appHeight);
    this.requestRender();
  }

  catalogActive = false;
  private maintenanceTimer: number | undefined;

  private readonly noteFrame = () => {
    lastSceneFrame = performance.now();
    this.cancelMaintenance();
  };

  private cancelMaintenance() {
    if (this.maintenanceTimer === undefined) return;
    window.clearTimeout(this.maintenanceTimer);
    this.maintenanceTimer = undefined;
  }

  // SolidTV checks GL errors synchronously on entering idle. On LG a brief
  // gap between remote presses can start a probe that blocks the next frame.
  // Let the next idle event retry if rendering resumes during the grace period.
  protected override maintain() {
    this.cancelMaintenance();
    const deadline = performance.now() + 2250;
    // A compositor scroll can move a completed canvas for seconds without
    // a frameTick. GL error reads still synchronize with that GPU work.
    // A busy frame can let the input timer expire between detents.
    // Give only the synchronous GL probe an extra settling interval.
    let lastMotion = -Infinity;
    const scrolling = (settle = false) => {
      const now = performance.now();
      // A D-pad move glides the canvas without moving a DOM scrollport.
      // The same memory and starvation bounds apply to both input paths.
      if (isPageMoving() || now - lastTransition < 500) lastMotion = now;
      else if (!settle || now - lastMotion >= 750) return false;
      if (now >= deadline + 12000) return false;
      const { memUsed, criticalThreshold } = this.memoryInfo();
      return !criticalThreshold || memUsed < criticalThreshold;
    };
    const sweep = () => {
      if (scrolling()) {
        this.maintenanceTimer = window.setTimeout(sweep, 300);
        return;
      }
      this.maintenanceTimer = undefined;
      // Catalogs reuse lookahead art within the ordinary LRU target.
      // Inactive contexts and smaller panels still drop all idle textures.
      this.cleanup(!this.catalogActive);
    };
    const probe = () => {
      const now = performance.now();
      // Allow the other surface to finish its glide or image burst, but
      // keep checking memory even under continuous animation.
      // A catalog and both toolbars can enter idle together. A GL read
      // can wait for the compositor, so leave a gap after it returns.
      const quietAt = Math.max(
        lastProbeEnd + 150,
        lastTransition + 1000,
        Math.min(deadline, lastSceneFrame + 500),
      );
      if (now < quietAt && now < deadline + 12000) {
        const { memUsed, criticalThreshold } = this.memoryInfo();
        if (!criticalThreshold || memUsed < criticalThreshold) {
          this.maintenanceTimer = window.setTimeout(probe, Math.max(150, quietAt - now));
          return;
        }
      }
      if (scrolling(true)) {
        this.maintenanceTimer = window.setTimeout(probe, 150);
        return;
      }
      // SolidTV protects new textures for two seconds. Its threshold is
      // per renderer, so a small toolbar can accumulate hundreds of retired
      // faces without ever reaching it. Sweep once past that grace period.
      // A new frame cancels this timer, just like the initial GL probe.
      this.maintenanceTimer = window.setTimeout(sweep, 1500);
      super.maintain();
      lastProbeEnd = performance.now();
    };
    this.maintenanceTimer = window.setTimeout(probe, 750);
  }

  override destroy() {
    this.cancelMaintenance();
    this.off("frameTick", this.noteFrame);
    super.destroy();
  }

  get renderer() {
    return this;
  }
  private registry?: typeof LightningViewElement.allElements;

  unmount(root: { unmount(): void }, registry: typeof LightningViewElement.allElements) {
    this.registry = registry;
    root.unmount();
  }

  reset() {
    this.destroy();
    // Plex runs reset during React's deletion commit. Give passive unmounts
    // the first chance to release the wrappers. The native root may already
    // be gone while its wrapper still retains all of this renderer's textures.
    const registry = this.registry;
    this.registry = undefined;
    if (!registry) return;
    const nativeRoot: unknown = this.root;
    window.setTimeout(() => {
      const globals = window as Window & { rootElement?: { node?: unknown } };
      if (globals.rootElement?.node === nativeRoot) delete globals.rootElement;
      for (const id in registry) {
        const view = registry[id];
        if (view.node === nativeRoot) view.destroy();
      }
    }, 0);
  }
}
