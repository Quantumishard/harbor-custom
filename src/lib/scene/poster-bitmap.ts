import { loadPoster, type PosterMessage, type PosterReply } from "./poster-load";

// On webOS, drawing a decoded <img> at a different scale can synchronously
// decode the JPEG again during Canvas2DLayerBridge::flushRecording. A bitmap
// made from the encoded bytes is ready to paint at any of the shelf scales.
const publicPoster =
  /^https:\/\/(?:image\.tmdb\.org\/t\/p|images\.metahub\.space|artworks\.thetvdb\.com|cdn\.myanimelist\.net\/images|s4\.anilist\.co\/file)\/[^?#]+\.(?:jpe?g|png|webp)$/i;

export const fanartBackdrop = /^https:\/\/assets\.fanart\.tv\/fanart\/[\w.-]+\.jpe?g$/i;

const metahubImage =
  /^https:\/\/images\.metahub\.space\/(?:poster|background)\/(?:small|medium|large)\/tt\d+\/img$/;

// The public collection feed versions its WebP artwork by timestamp.
// Other query strings still go through the ordinary image loader.
const collectionArt =
  /^https:\/\/harborcommunity\.site\/themes\/api\/images\/collection-(?:covers|bgs)\/[\w-]+\.webp(?:\?v=\d+)?$/;

export function requestPosterBitmap(
  src: string,
  decode: ((blob: Blob) => Promise<ImageBitmap>) | undefined = globalThis.createImageBitmap,
  load: typeof fetch = globalThis.fetch,
) {
  if (
    !decode ||
    !load ||
    (!publicPoster.test(src) &&
      !metahubImage.test(src) &&
      !fanartBackdrop.test(src) &&
      !collectionArt.test(src))
  )
    return;
  if (import.meta.env.HARBOR_TV && typeof Worker !== "undefined" && !failed) {
    try {
      client ??= posterClient(
        // LG loads classic workers from packaged files. Its module worker
        // loader rejects the same file URL before the first message.
        new Worker(new URL("./poster.worker.ts", import.meta.url)),
        () => {
          failed = true;
          client = undefined;
        },
      );
      return client(src);
    } catch {
      failed = true;
    }
  }
  return loadPoster(src, decode, load);
}

let client: ReturnType<typeof posterClient> | undefined;
let failed = false;

// One worker per page. Only public poster URLs reach it. The queue on
// the main thread still decides when a compressed response may be decoded.
export function posterClient(worker: Worker, disable: () => void) {
  const pending = new Map<number, (image: ImageBitmap | null) => void>();
  // A diagonal move can retire an upcoming row just before the next
  // layout requests it again. Keep at most one strip of compressed
  // responses across a 310 ms glide and the following layout. Never hold
  // a decode or a texture here.
  const spare = new Map<string, { id: number; timer: ReturnType<typeof setTimeout> }>();
  let next = 0;
  function stop() {
    disable();
    worker.terminate();
    for (const entry of spare.values()) clearTimeout(entry.timer);
    spare.clear();
    for (const finish of pending.values()) finish(null);
  }
  function take(src: string) {
    const entry = spare.get(src);
    if (!entry) return;
    clearTimeout(entry.timer);
    spare.delete(src);
    return entry.id;
  }
  function expire(src: string) {
    const id = take(src);
    if (id !== undefined) send({ id, action: "cancel" });
  }
  function send(message: PosterMessage) {
    try {
      worker.postMessage(message);
    } catch {
      stop();
    }
  }
  worker.onerror = worker.onmessageerror = stop;
  worker.onmessage = ({ data }: MessageEvent<PosterReply>) => {
    const finish = pending.get(data.id);
    if (finish) finish(data.bitmap);
    else data.bitmap?.close();
  };
  return (src: string) => {
    const reused = take(src);
    const id = reused ?? ++next;
    let held: ImageBitmap | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resolve: ((image: ImageBitmap | null) => void) | undefined;
    let result: Promise<ImageBitmap | null> | undefined;
    function finish(image: ImageBitmap | null) {
      clearTimeout(timer);
      pending.delete(id);
      held = image;
      resolve?.(image);
      resolve = undefined;
      result = undefined;
    }
    pending.set(id, finish);
    if (reused === undefined) send({ id, action: "fetch", src });
    let canceled = false;
    function cancel() {
      if (canceled) return;
      canceled = true;
      if (pending.has(id)) {
        if (result || spare.has(src)) send({ id, action: "cancel" });
        else {
          spare.set(src, { id, timer: setTimeout(expire, 430, src) });
          if (spare.size > 8) expire(spare.keys().next().value!);
        }
      }
      held?.close();
      finish(null);
    }
    return {
      src,
      bitmap() {
        if (canceled || !pending.has(id)) return Promise.resolve(held);
        return (result ??= new Promise<ImageBitmap | null>((done) => {
          resolve = done;
          timer = setTimeout(cancel, 15000);
          send({ id, action: "decode" });
        }));
      },
      cancel,
    };
  };
}
