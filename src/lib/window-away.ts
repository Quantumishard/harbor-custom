/**
 * Whether the main window is minimised or in the tray. The web view does not know: it believes it
 * is seen all the time, so `document.hidden` stays false and trailers played on for nobody.
 */

const SETTLE_MS = 250;
// A window without the focus can go to the tray without any event that says so.
const RECHECK_MS = 5000;

const listeners = new Set<() => void>();
let away = false;
let watching = false;

function setAway(next: boolean): void {
  if (next === away) return;
  away = next;
  for (const listener of Array.from(listeners)) listener();
}

async function watch(): Promise<void> {
  const [{ listen }, { getCurrentWindow }] = await Promise.all([
    import("@tauri-apps/api/event"),
    import("@tauri-apps/api/window"),
  ]);
  const win = getCurrentWindow();
  if (win.label !== "main") return;

  let focused = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let round = 0;

  const check = async () => {
    const mine = ++round;
    const [minimized, visible] = await Promise.all([win.isMinimized(), win.isVisible()]);
    if (mine === round) setAway(minimized || !visible);
  };
  const checkIn = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      check()
        .catch(() => {})
        .finally(() => {
          if (!focused && timer === undefined) checkIn(RECHECK_MS);
        });
    }, ms);
  };

  await listen<{ focused: boolean; minimized: boolean }>("harbor://window-activity", (event) => {
    focused = event.payload.focused;
    round++;
    if (focused) {
      clearTimeout(timer);
      timer = undefined;
      setAway(false);
      return;
    }
    if (event.payload.minimized) setAway(true);
    checkIn(SETTLE_MS);
  });
  await win.onResized(() => checkIn(SETTLE_MS));
}

export function isWindowAway(): boolean {
  return away;
}

export function onWindowAwayChange(listener: () => void): () => void {
  listeners.add(listener);
  if (!watching && typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    watching = true;
    watch().catch(() => {
      watching = false;
    });
  }
  return () => {
    listeners.delete(listener);
  };
}
