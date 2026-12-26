/// <reference lib="webworker" />

import { ensureMangaSession, mangaProvider, upscaleBitmap } from "./worker-engine";
import type { MangaUpscaleRequest, MangaUpscaleResponse } from "./protocol";

const scope = self as DedicatedWorkerGlobalScope;
let queue = Promise.resolve();
let activeId: number | null = null;
let cancelled = false;

function fail(id: number, error: unknown) {
  const response: MangaUpscaleResponse = {
    id,
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  };
  scope.postMessage(response);
}

async function handle(request: MangaUpscaleRequest): Promise<void> {
  try {
    if (request.type === "ensure") {
      await ensureMangaSession(request.model, request.quality, request.modelKey);
      const response: MangaUpscaleResponse = {
        id: request.id,
        ok: true,
        provider: mangaProvider() ?? undefined,
      };
      scope.postMessage(response);
      return;
    }
    if (request.type !== "upscale") return;
    try {
      activeId = request.id;
      cancelled = false;
      const result = await upscaleBitmap(request.bitmap, request.quality, () => cancelled);
      const response: MangaUpscaleResponse = { id: request.id, ok: true, result };
      scope.postMessage(response);
    } finally {
      activeId = null;
      request.bitmap.close();
    }
  } catch (error) {
    fail(request.id, error);
  }
}

scope.addEventListener("message", (event: MessageEvent<MangaUpscaleRequest>) => {
  const request = event.data;
  if (request.type === "cancel") {
    if (activeId === request.id) cancelled = true;
    return;
  }
  queue = queue.then(
    () => handle(request),
    () => handle(request),
  );
});
