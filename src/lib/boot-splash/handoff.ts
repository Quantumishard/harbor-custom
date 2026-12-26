import type { BootSplashHandle } from "./handle";

export type HandOffDeps = {
  handle: BootSplashHandle | null;
  /** Saves the colors Home is painted in for the next start's splash (`rememberHomeColors`). */
  rememberColors: () => void;
  revealRoot: () => void;
  dismissBootSplash: () => void;
  /** `splash.removed`, which today's fade marks when the splash is gone. */
  markRemoved: () => void;
  /** Ends the startup trace, as today's fade does; here once the dock has recorded its outcome. */
  finishTrace: () => void;
  mark: (name: string) => void;
};

/**
 * Hands the screen from the splash to Home. A splash that has started docks and reveals Home
 * itself, and a sail-in still running first plays what is left of it in a short fold. A splash
 * that never started takes today's path: reveal now, fade the splash in 280 ms.
 */
export function handOffSplash(deps: HandOffDeps): void {
  const { handle } = deps;
  try {
    deps.rememberColors();
  } catch {
    // The next start keeps the colors it has.
  }
  if (handle && (handle.state === "arriving" || handle.state === "resting")) {
    deps.mark("splash.reveal-called");
    if (handle.state === "arriving") {
      try {
        handle.hurry();
      } catch {
        // The sail-in plays at its own pace; Home still docks after it.
      }
    }
    handle.dock({
      revealHome: () => {
        deps.revealRoot();
        deps.mark("splash.fade-start");
      },
      backdropGone: deps.markRemoved,
      dockEnded: deps.finishTrace,
    });
    return;
  }
  deps.revealRoot();
  deps.dismissBootSplash();
}
