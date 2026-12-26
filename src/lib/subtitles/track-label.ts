import { isUndeterminedLang, languageName } from "./language";

type SubtitleTrackLabelInput = {
  id?: string;
  lang?: string;
  title?: string;
  codec?: string;
  external?: boolean;
  imported?: boolean;
};

export function subtitleTrackLanguageLabel(track: SubtitleTrackLabelInput): string {
  if (track.imported) return "Unknown";
  if (isUndeterminedLang(track.lang)) return track.external ? "Unknown" : "Embedded";
  return languageName(track.lang!);
}

export function subtitleTrackTitle(track: SubtitleTrackLabelInput): string {
  const title = track.title?.trim();
  if (title && title !== track.lang) return title;
  if (track.external) return "External subtitle";
  const id = track.id?.trim().replace(/^(?:mkv|mp4)-/, "");
  const codec = track.codec?.trim().toUpperCase();
  return [id ? `Embedded ${id}` : "Embedded track", codec].filter(Boolean).join(" · ");
}
