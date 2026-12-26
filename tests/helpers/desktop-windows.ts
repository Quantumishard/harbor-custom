import { emit } from "@tauri-apps/api/event";

const pixels = (size: string) => {
  const [width, height] = size.split("x").map(Number);
  return { width, height };
};

/**
 * A desktop that does with the windows what the program does: src-tauri/src/pip.rs shrinks Harbor
 * itself, pip_window.rs gives the film a window of its own, fullscreen.rs fills the screen. A small
 * Harbor that filled the screen before still counts as full screen there.
 */
export function desktopWindows(own: string, small: string, screen = "1920x1080") {
  const monitor = { position: { x: 0, y: 0 }, size: pixels(screen) };
  let size = own;
  let beforeSmall: string | null = null;
  let beforeFull: string | null = null;
  let isFull = false;
  let floats = false;
  let unheard: string[] | null = null;
  const steps = async (count: number) => {
    for (let step = 0; step < count; step += 1) await new Promise((done) => setImmediate(done));
  };
  const says = (event: string) => (unheard ? unheard.push(event) : emit(event));
  const does: Record<string, (asked?: any) => Promise<unknown>> = {
    window_pip_enter: async () => {
      beforeSmall = size;
      await steps(3);
      size = small;
      await says("pip://entered");
    },
    window_pip_exit: async () => {
      if (!beforeSmall) return;
      const had = beforeSmall;
      beforeSmall = null;
      await steps(1);
      size = had;
      await says("pip://exited");
    },
    pip_window_enter: async () => {
      floats = true;
      await says("pip://detached-entered");
    },
    pip_window_exit: async () => {
      if (!floats) return;
      floats = false;
      await says("pip://detached-exited");
    },
    pip_window_restore: async () => does.pip_window_exit(),
    window_fullscreen_enter: async () => {
      if (isFull) return;
      isFull = true;
      beforeFull ??= size;
      size = screen;
    },
    window_fullscreen_exit: async () => {
      isFull = false;
      size = beforeFull ?? size;
      beforeFull = null;
    },
    "plugin:window|is_fullscreen": async () => isFull,
    "plugin:window|is_maximized": async () => false,
    "plugin:window|current_monitor": async () => ({ ...monitor, workArea: monitor }),
    "plugin:window|outer_position": async () =>
      size === screen ? monitor.position : { x: 9, y: 9 },
    "plugin:window|inner_size": async () => pixels(size),
    "plugin:window|set_size": async ({ value }) => {
      const { width, height } = JSON.parse(JSON.stringify(value)).Physical;
      size = `${width}x${height}`;
    },
  };
  return {
    does,
    size: () => size,
    floats: () => floats,
    hearsNothing: () => (unheard = []),
    hearsAgain: async () => {
      const events = unheard!;
      unheard = null;
      for (const event of events) await emit(event);
    },
  };
}
