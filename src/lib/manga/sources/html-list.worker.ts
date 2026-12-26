import type { ListRequest } from "./html-list";
import { parseHtmlList } from "./html-list-parser";

self.onmessage = ({ data }: MessageEvent<ListRequest>) => {
  try {
    self.postMessage(parseHtmlList(data));
  } catch {
    self.postMessage(null);
  }
};
