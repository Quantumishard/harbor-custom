import { loadPoster, type PosterMessage, type PosterReply } from "./poster-load";

const requests = new Map<number, ReturnType<typeof loadPoster>>();

self.onmessage = async ({ data }: MessageEvent<PosterMessage>) => {
  const { id } = data;
  if (data.action === "fetch") {
    requests.set(id, loadPoster(data.src, createImageBitmap, fetch));
    return;
  }
  const request = requests.get(id);
  if (!request) return;
  if (data.action === "cancel") {
    requests.delete(id);
    request.cancel();
    return;
  }
  const bitmap = await request.bitmap();
  if (!requests.delete(id)) return;
  try {
    self.postMessage({ id, bitmap } satisfies PosterReply, { transfer: bitmap ? [bitmap] : [] });
  } catch {
    bitmap?.close();
    self.postMessage({ id, bitmap: null } satisfies PosterReply);
  }
};
