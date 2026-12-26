import type { SubCue } from "@/lib/subtitles/parser";
import type { SubtitleLoadMetadata } from "@/lib/subtitles/types";
import type { CaptionWindow } from "./embedded-captions";

export type SubTrack = {
  id: string;
  url: string;
  originalUrl?: string;
  lang?: string;
  title?: string;
  external: boolean;
  range?: CaptionWindow;
  default?: boolean;
  embeddedIndex?: number;
  bitmap?: boolean;
  codec?: string;
  ass?: string;
  alignment?: { offset: number; ratio: number; audioIndex?: number | null };
  cues: SubCue[] | null;
  loading: boolean;
  loadingPromise?: Promise<boolean>;
  metadata?: SubtitleLoadMetadata;
  cleanup?: () => void;
};

export type AudioTrackList = {
  length: number;
  [index: number]: { id?: string; label: string; language: string; enabled: boolean };
  addEventListener: (type: string, fn: () => void) => void;
  removeEventListener: (type: string, fn: () => void) => void;
};
