/**
 * The running splash, shared between the boot module (`src/boot-splash.ts`), which starts it
 * when the window is on screen, and `main.tsx`, which docks it when Home is ready.
 */
export type DockHooks = {
  revealHome: () => void;
  backdropGone: () => void;
  /** The splash is gone and its outcome is recorded (`splash.dock`). */
  dockEnded: () => void;
};

export interface BootSplashHandle {
  /** Plays the sail-in from `atMs` (the window's show time on the performance clock). */
  start(atMs?: number): void;
  /** Folds what is left of the sail-in into a moment (a key, a click). */
  skip(): void;
  /** Home is ready: plays what is left of the sail-in in `READY_FOLD_MS` (timeline.ts). */
  hurry(): void;
  /** Hands over to Home: after the sail-in, the logo docks into the chrome's own. */
  dock(hooks: DockHooks): void;
  readonly state: "waiting" | "arriving" | "resting" | "docking" | "done";
}

let current: BootSplashHandle | null = null;

export function setBootSplash(handle: BootSplashHandle | null): void {
  current = handle;
}

export function getBootSplash(): BootSplashHandle | null {
  return current;
}
