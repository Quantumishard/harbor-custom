/** Where the player still begins at zero (`use-bridge-load.ts`). */
const STARTS_AT_ZERO_MS = 5_000;

/** Whether Play goes on where a film was left: the same question the player asks at its start. */
export function startsInTheMiddle(
  entry: { ms: number } | null,
  settings: { resumePlayback: boolean },
): boolean {
  return settings.resumePlayback && entry != null && entry.ms > STARTS_AT_ZERO_MS;
}
