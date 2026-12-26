import { useEffect, useState } from "react";
import {
  ownLogo,
  peekLogo,
  settleLogo,
  stopWaiting,
  type SettledLogo,
} from "@/lib/logo-look-memory";

/** So long a logo that is there waits to be measured, which happens once in its life. */
const PATIENCE_MS = 1200;

/**
 * Which picture to show for a logo and what is known of it. A logo nothing is known of is measured once `there`
 * says that its picture has come. `onDark` when the ground under it is dark in light themes too. A picture that is
 * `gone` is not taken instead of it.
 */
export function useSettledLogo(
  src: string | null,
  there: boolean,
  onDark = false,
  gone: readonly string[] = [],
): SettledLogo | undefined {
  const dark = onDark || document.documentElement.dataset.themeMode !== "light";
  const [answer, setAnswer] = useState<{ asked: string; dark: boolean; logo: SettledLogo } | null>(
    null,
  );
  const answered = answer?.asked === src && answer.dark === dark ? answer.logo : undefined;
  const logo = src === null ? undefined : (answered ?? peekLogo(src, dark));
  const waiting = there && !logo;
  useEffect(() => {
    if (!waiting || src === null) return;
    let current = true;
    const settle = (settled: SettledLogo) => {
      if (current) setAnswer({ asked: src, dark, logo: settled });
      current = false;
    };
    const timer = setTimeout(() => current && settle(stopWaiting(src, dark)), PATIENCE_MS);
    void settleLogo(src, dark).then(settle);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [waiting, src, dark]);
  return logo && src !== null && logo.src !== src && gone.includes(logo.src)
    ? ownLogo(src, dark)
    : logo;
}
