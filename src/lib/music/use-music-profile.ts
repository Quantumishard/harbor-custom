import { useEffect } from "react";
import { useWhoIsThere } from "@/lib/who-is-there";

/** Music opens the library of whoever is there. */
export function useMusicOfWhoeverIsThere(enabled: boolean): void {
  const person = useWhoIsThere();
  useEffect(() => {
    if (enabled) void import("./player").then(({ resetMusicForProfile }) => resetMusicForProfile());
  }, [enabled, person]);
}
