import type { MangaChapter } from "@/lib/manga/model";
import type { MangaPage } from "@/lib/manga/plugins/adapter";

export type ReaderMode = "long" | "long-h" | "paged" | "double" | "book";
export type ReaderFit = "width" | "height" | "original";
export type ReaderBg = "dark" | "gray" | "light";
export type ReaderNavPos = "stack-br" | "stack-bl" | "sides" | "bottom";
export type ReaderPrefs = {
  mode: ReaderMode;
  fit: ReaderFit;
  bg: ReaderBg;
  zoom: number;
  rtl: boolean;
  autoNextChapter: boolean;
  navPos: ReaderNavPos;
  doubleGap: number;
  smartSpreads: boolean;
  singleCover: boolean;
  flipSound: boolean;
  focusMode: boolean;
  cropBorders: boolean;
  privateReading: boolean;
  hideChapterEndHint: boolean;
  enablePageDownload: boolean;
};

export type { MangaChapter, MangaPage };
