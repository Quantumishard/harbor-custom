/** Hotkey-only player actions that the optional bar buttons call; absent where the action is unavailable. */
import type { GifState } from "@/views/player/hooks/use-gif-recorder";

export type PlayerExtras = {
  jump?: { to: (sec: number) => void; durationSec: number };
  androidTools?: { streamUrl: string | null; onConsole?: () => void };
  stats?: { on: boolean; toggle: () => void };
  loop?: {
    a: number | null;
    b: number | null;
    setA: () => void;
    setB: () => void;
    clear: () => void;
  };
  gif?: { state: GifState; toggle: () => void };
  onClip?: () => void;
  onClipSave?: (withSubs: boolean) => void;
  screenLock?: () => void;
  onPrevChannel?: () => void;
  onReloadSource?: () => void;
  onRestartServer?: () => void;
  onFrameStep?: (dir: 1 | -1) => void;
  onEditLayout?: () => void;
};
