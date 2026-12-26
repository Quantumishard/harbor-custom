import { takingTurns } from "@/lib/in-turn";

type WayBack = "window_pip_exit" | "pip_window_exit";

// Harbor has one window, and giving it back must not overtake shrinking it.
const inTurn = takingTurns();
/** How many steps are asked for and not done yet. */
let steps = 0;
/** What gives the window back, from the moment a small one is asked for. */
let wayBack: WayBack | null = null;
const listeners = new Set<() => void>();

function setWayBack(next: WayBack | null): void {
  if (wayBack === next) return;
  wayBack = next;
  for (const tell of listeners) tell();
}

async function step(job: () => Promise<void>): Promise<void> {
  steps += 1;
  try {
    await inTurn(job);
  } finally {
    steps -= 1;
  }
}

async function ask(command: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke(command);
}

/** Whether a film plays small: in Harbor's window, or in one of its own. */
export function playsSmall(): boolean {
  return wayBack !== null;
}

/** Whether Harbor itself is small. It stays so from one episode to the next, which has a new player. */
export function isHarborSmall(): boolean {
  return wayBack === "window_pip_exit";
}

/** Whether a film is in a window of its own by now, with no step left that could change that. */
export function hasOwnWindow(): boolean {
  return wayBack === "pip_window_exit" && steps === 0;
}

export function subscribeSmallWindow(tell: () => void): () => void {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
}

export async function playSmall(inItsOwnWindow: boolean): Promise<void> {
  setWayBack(inItsOwnWindow ? "pip_window_exit" : "window_pip_exit");
  try {
    await step(async () => {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      await ask(inItsOwnWindow ? "pip_window_enter" : "window_pip_enter");
    });
  } catch (error) {
    if (steps === 0) setWayBack(null);
    throw error;
  }
}

export async function giveWindowBack(): Promise<void> {
  const command = wayBack;
  setWayBack(null);
  if (command) await step(() => ask(command));
}

/** The film's own window was closed there, or by a step after which another one has been asked for. */
export function ownWindowIsGone(): void {
  if (steps === 0) setWayBack(null);
}
