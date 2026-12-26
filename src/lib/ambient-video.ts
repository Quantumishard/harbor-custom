// Background video (a banner's trailer, a screensaver, moving page art) is not a player: nothing
// has to make room for it. It carries this mark so code that looks for playback can tell it apart.
const AMBIENT_VIDEO_ATTR = "data-ambient-video";

export const ambientVideoProps = { [AMBIENT_VIDEO_ATTR]: "" } as const;

export function markAmbientVideo(video: Element): void {
  video.setAttribute(AMBIENT_VIDEO_ATTR, "");
}

export function isAmbientVideo(video: Element): boolean {
  return video.hasAttribute(AMBIENT_VIDEO_ATTR);
}
