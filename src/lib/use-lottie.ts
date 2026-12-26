import { useEffect, useState } from "react";
import type { LottiePlayer } from "lottie-web";

// The TV launch animation uses CSS and an animated image. Keep the SVG
// player out of the initial bundle until a surface actually uses it.
let player: LottiePlayer | undefined;
let pending: Promise<LottiePlayer> | undefined;

function loadLottie() {
  return (pending ??= import("lottie-web").then(
    (module) => {
      player = module.default;
      return player;
    },
    (error) => {
      pending = undefined;
      throw error;
    },
  ));
}

export function useLottie(enabled = true) {
  const [loaded, setLoaded] = useState(() => player);
  useEffect(() => {
    if (!enabled || loaded) return;
    let current = true;
    void loadLottie()
      .then((value) => {
        if (current) setLoaded(value);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [enabled, loaded]);
  return loaded;
}
