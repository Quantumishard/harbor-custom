import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isWindowsDesktop } from "@/lib/platform";

type HdrDisplay = { whiteNits: number | null };

// The Windows SDR slider can change without resizing the reader.
export function useDisplayHdr() {
  const [display, setDisplay] = useState<HdrDisplay | null>(null);
  useEffect(() => {
    if (!isWindowsDesktop()) return;
    let generation = 0;
    const read = () => {
      const request = ++generation;
      void invoke<[boolean, number | null]>("display_hdr_white_level")
        .then(([active, whiteNits]) => {
          if (request !== generation) return;
          setDisplay((previous) =>
            !active ? null : previous?.whiteNits === whiteNits ? previous : { whiteNits },
          );
        })
        .catch(() => {
          /* Keep the last reading while Windows reconfigures displays. */
        });
    };
    read();
    const timer = window.setInterval(read, 4000);
    window.addEventListener("resize", read);
    window.addEventListener("focus", read);
    return () => {
      generation++;
      window.clearInterval(timer);
      window.removeEventListener("resize", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  return display;
}
