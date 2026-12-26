import type { UpscaleQuality } from "./export-page";

export type DownloadUpscalePolicy = {
  enabled: boolean;
  quality: UpscaleQuality;
  autoDownload: boolean;
  keepUpscaledOnly?: boolean;
};
let policy: DownloadUpscalePolicy = { enabled: false, quality: "fast", autoDownload: true };

/** A small profile-aware snapshot avoids importing the Settings provider from downloads. */
export function setDownloadUpscalePolicy(next: DownloadUpscalePolicy): void {
  if (
    policy.enabled !== next.enabled ||
    policy.quality !== next.quality ||
    policy.autoDownload !== next.autoDownload ||
    policy.keepUpscaledOnly !== next.keepUpscaledOnly
  )
    policy = next;
}
export function getDownloadUpscalePolicy(): DownloadUpscalePolicy {
  return policy;
}
