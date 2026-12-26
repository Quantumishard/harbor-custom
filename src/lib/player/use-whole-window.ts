import { useEffect } from "react";
import { exitWindowFullscreenOnPlayerClose } from "@/lib/fullscreen-state";
import { giveWindowBack, isHarborSmall } from "./small-window";

/** Makes a small Harbor whole again while it shows something that needs the room. */
export function useWholeWindow(isNeeded: boolean): void {
  useEffect(() => {
    if (!isNeeded || !isHarborSmall()) return;
    void giveWindowBack()
      .then(exitWindowFullscreenOnPlayerClose)
      .catch(() => {});
  }, [isNeeded]);
}
