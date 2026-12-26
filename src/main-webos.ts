import "./lib/random-uuid";
import "./lib/older-engines";
import "../webos/launch.css";
import { prefetchCustomThemes } from "./lib/theme-storage";
import { watchRemovedImages } from "./lib/webos-images";
import { bpCardArt } from "./views/big-picture/bp-art";
import { bpIntroPoolLoad } from "./views/big-picture/bp-intro-pool";

const remoteKeys: Record<number, string> = {
  461: "Escape",
  415: "MediaPlay",
  19: "MediaPause",
  413: "MediaStop",
  412: "MediaRewind",
  417: "MediaFastForward",
};

// Translate LG key codes before either Harbor focus engine sees the event.
function handleRemote(event: KeyboardEvent) {
  const key = remoteKeys[event.keyCode];
  if (!key || event.key === key) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  (event.target ?? window).dispatchEvent(
    new KeyboardEvent(event.type, {
      key,
      code: key,
      bubbles: true,
      cancelable: true,
      repeat: event.repeat,
    }),
  );
}

window.addEventListener("keydown", handleRemote, true);
window.addEventListener("keyup", handleRemote, true);
// The launch screen is already visible while SystemJS loads the main graph.
// Use one small set of thumbnails and let the normal splash teardown own it.
function showPosterWall() {
  const boot = document.getElementById("harbor-boot");
  if (!boot) return;
  const posters = bpIntroPoolLoad()
    .filter((url) => url.startsWith("https://"))
    .slice(0, 15);
  if (posters.length < 15) return;
  const wall = document.createElement("div");
  wall.className = "launch-poster-wall";
  for (const url of posters) {
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.src = bpCardArt(url, 180) ?? url;
    wall.append(img);
  }
  boot.prepend(wall);
}
if (typeof document !== "undefined") {
  void prefetchCustomThemes();
  showPosterWall();
  const stop = watchRemovedImages(document.body);
  if (import.meta.hot) import.meta.hot.dispose(stop);
}
void import("./main");
