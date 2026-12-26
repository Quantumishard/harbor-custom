import { compareFileIdentity, type IdentityInput } from "../streams/selection";

const OPENSUBTITLES_HASH_RX = /^[0-9a-f]{16}$/i;

function positiveBytes(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** The addon's OpenSubtitles hash and the played file's size; a hash is kept only with its own size. */
export function playbackFileHints(
  stream: {
    fileIdx?: number | null;
    behaviorHints?: {
      videoHash?: unknown;
      videoSize?: unknown;
      videoSizeRounded?: unknown;
      filename?: unknown;
      filenameBuilt?: unknown;
    } | null;
  },
  resolved: {
    filename?: string | null;
    filesize?: number | null;
    fileIdx?: number | null;
    fileIdentity?: IdentityInput | null;
  },
): { videoHash: string | null; videoSize: number | null; filenameBuilt?: true } {
  const hints = stream.behaviorHints;
  const hintedSize = positiveBytes(hints?.videoSize);
  const roundedSize = hints?.videoSizeRounded === true ? hintedSize : null;
  const declaredSize = roundedSize == null ? hintedSize : null;
  const linkSize = positiveBytes(resolved.filesize);
  // A direct link repeats the declared size, so a rounded one comes back as the link's.
  const exactLinkSize = linkSize != null && linkSize === roundedSize ? null : linkSize;
  const resolvedSize = exactLinkSize ?? positiveBytes(resolved.fileIdentity?.sizeBytes);
  const rawHash = hints?.videoHash;
  const hash = typeof rawHash === "string" && OPENSUBTITLES_HASH_RX.test(rawHash) ? rawHash : null;
  // Two episodes of one torrent can be the same size, so the file itself must match too.
  const index = resolved.fileIdentity?.fileIdx ?? resolved.fileIdx;
  const declaredName =
    typeof hints?.filename === "string" && hints.filenameBuilt !== true
      ? hints.filename
      : undefined;
  const sameFile =
    declaredSize != null &&
    (resolvedSize == null || resolvedSize === declaredSize) &&
    (index == null || stream.fileIdx == null || index === stream.fileIdx) &&
    compareFileIdentity({ name: declaredName }, resolved.fileIdentity ?? undefined) !== "mismatch";
  const filenameBuilt =
    hints?.filenameBuilt === true &&
    (resolved.filename == null || resolved.filename === hints.filename);
  return {
    videoHash: hash && sameFile ? hash : null,
    videoSize: resolvedSize ?? declaredSize,
    ...(filenameBuilt ? { filenameBuilt } : {}),
  };
}

/** The file details a subtitle search sends: a computed hash with its size, else the source's own. */
export function subtitleFileQuery(
  streamRef: { videoHash?: string | null; videoSize?: number | null } | null | undefined,
  computed?: { videoHash?: string; videoSize?: number } | null,
): { videoHash?: string; videoSize?: number } {
  if (computed?.videoHash) return { videoHash: computed.videoHash, videoSize: computed.videoSize };
  return {
    videoHash: streamRef?.videoHash ?? undefined,
    videoSize: streamRef?.videoSize ?? undefined,
  };
}
