import { normalizeReleaseTag } from "./github-release-format";
import { payloadVersionFor } from "./installer-plan";
import type { HandoffPlan, HandoffProbe } from "./handoff";
import { RELEASES_URL } from "./release-links";

export type LatestRelease = {
  channel: "beta" | "stable";
  /** This platform's download, opened when the update cannot install in place. */
  url: string | null;
  handoff: HandoffPlan | null;
  /** macOS and the Linux AppImage install the Tauri update directly; Windows goes through Shipyard. */
  inPlace: boolean;
};

type Entry = { url?: unknown; signature?: unknown; size?: unknown; payloadVersion?: unknown };

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function trusted(url: unknown): url is string {
  return typeof url === "string" && url.startsWith(`${RELEASES_URL}/download/`);
}

export function readLatestRelease(
  raw: unknown,
  version: string,
  notes: string | null,
  probe: HandoffProbe | null,
): LatestRelease {
  const manifest = object(raw);
  const key = probe?.platformKey ?? "";
  const platform = object(object(manifest?.platforms)?.[key]) as Entry | null;
  const url = trusted(platform?.url) ? platform.url : null;
  const tag = url
    ? decodeURIComponent(url.slice(`${RELEASES_URL}/download/`.length).split("/")[0])
    : "";
  const channel = normalizeReleaseTag(tag)?.channel ?? "stable";
  let handoff: HandoffPlan | null = null;
  if (probe?.supported && probe.managed && key === "windows-x86_64") {
    const entry = object(object(manifest?.installer)?.[key]) as Entry | null;
    const signature = typeof entry?.signature === "string" ? entry.signature.trim() : "";
    const payloadVersion = payloadVersionFor(version);
    if (
      entry &&
      trusted(entry.url) &&
      signature &&
      payloadVersion !== null &&
      entry.payloadVersion === payloadVersion &&
      payloadVersion > probe.payloadVersion
    ) {
      handoff = {
        version,
        notes,
        url: entry.url,
        signature,
        size: typeof entry.size === "number" && entry.size > 0 ? entry.size : null,
        payloadVersion,
        verifiable: true,
      };
    }
  }
  return { channel, url, handoff, inPlace: !!probe && !key.startsWith("windows-") };
}
