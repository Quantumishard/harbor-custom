import { openMp4, type Mp4Fragment } from "./mp4-fragments";
import type { Mp4Slice } from "./mp4-range";

export type Mp4Request = { at: number } | { id: number; result: Mp4Slice };
export type Mp4Response =
  | { id: number; start: number; end: number }
  | { group: Mp4Fragment }
  | { fallback: true };

const pending = new Map<number, (part: Mp4Slice) => void>();
let serial = 0;
let movie: ReturnType<typeof openMp4> | undefined;

function send(message: Mp4Response, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer });
}
function read(start: number, end: number) {
  return new Promise<Mp4Slice>((resolve) => {
    const id = ++serial;
    pending.set(id, resolve);
    send({ id, start, end });
  });
}

self.onmessage = async ({ data }: MessageEvent<Mp4Request>) => {
  if ("id" in data) {
    pending.get(data.id)?.(data.result);
    pending.delete(data.id);
    return;
  }
  try {
    const mp4 = await (movie ??= openMp4(read));
    const group = await mp4.fragment(data.at);
    send({ group }, [...new Set(group.parts.map((p) => p.buffer))]);
  } catch {
    send({ fallback: true });
  }
};
