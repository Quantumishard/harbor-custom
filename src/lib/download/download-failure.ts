// Older saved downloads also carry the original diagnostic message.
export function downloadFailureMessage(message: string | null, t: (key: string) => string) {
  if (message?.endsWith("Retry removal.")) {
    return t("Could not remove this download. Try removing it again.");
  }
  if (
    /no space left|disk (is )?full|enospc|not enough (disk )?space|os error 112/i.test(
      message ?? "",
    )
  ) {
    return t("games.stardew.spaceError");
  }
  if (/permission denied|access (is )?denied|read[- ]only|os error 5\b/i.test(message ?? "")) {
    return t("games.download.transfer_destination");
  }
  if (/network|connection|timed? ?out|dns|offline|fetch/i.test(message ?? "")) {
    return t("Download failed. Check your connection and try again.");
  }
  return t("music.download.failed");
}
