import { createContext } from "react";
import type { SettingsOption } from "./nav";
import type { SectionId } from "./shared";

export const PairedNavigation = createContext(false);
const pages: Partial<Record<SectionId, string[]>> = {
  player: ["play", "aspect", "audio", "adskip", "intros", "upnext", "trailers"],
  mpv: ["picture", "network"],
  shaders: ["smart", "anime4k"],
  library: ["home", "detail"],
  subtitles: ["look"],
  bigPicture: [],
};
export function pairedPage(section: SectionId, tab?: string) {
  const allowed = pages[section];
  return !!allowed && (!tab || allowed.includes(tab));
}

export function pairedOption({
  section,
  tab,
  label,
  anchorTitle,
}: {
  section: SectionId;
  tab?: string;
  label: string;
  anchorTitle?: string;
}) {
  if (!pairedPage(section, tab) || (!tab && pages[section]?.length)) return false;
  if (
    [
      "Output device",
      "TheIntroDB API key",
      "Set up Anime4K",
      "Re-download",
      "Trailer start time",
      "Change the ratio while watching",
    ].includes(label) ||
    anchorTitle === "Sync indicator"
  )
    return false;
  if (section === "mpv" && tab === "network") return anchorTitle === "Slow or unstable connection";
  if (section === "library" && tab === "home")
    return (
      ![
        "Continue Watching sources",
        "Continue Watching screenshots",
        "Anime identity (experimental)",
      ].includes(anchorTitle ?? "") && !label.includes("private to each profile")
    );
  if (section === "shaders" && tab === "anime4k") return anchorTitle !== "Anime upscalers";
  return (
    !["Big Picture display", "Preferred home server", "Font", "Install font"].includes(label) &&
    anchorTitle !== "Font"
  );
}

// HTML5 receivers send these settings to a processor. The processor's own
// mpv window, renderer, disk cache and local scripts stay on that device.
export function receiverOptions(options: readonly SettingsOption[]) {
  const result: SettingsOption[] = [];
  for (const option of options) {
    const { section, tab, label } = option;
    if (section === "mpv") {
      if (
        !pairedOption(option) ||
        label === "Sharpen" ||
        label === "Crisp (anime & cartoons)" ||
        label === "Picture adjustments (brightness, contrast, sharpen)"
      )
        continue;
    }
    if (section === "player" && tab === "engine") {
      if (label === "RTX Video HDR" || label === "RTX Video Super Resolution") {
        result.push({ ...option, section: "mpv", tab: "picture", anchorTitle: "Color & HDR" });
        continue;
      }
      if (label !== "Player engine" && label !== "HTML5") continue;
    }
    result.push(option);
  }
  return result;
}
