import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";

function allowed(
  topKind: string,
  type?: string,
  metaLiveContext = false,
  name = "useQueueSurface",
) {
  const hook = hookHarness("src/hooks/use-queue-surface.ts", name, {
    "@/lib/view": {
      useView: () => ({ topKind, meta: type ? { type } : null, metaLiveContext }),
    },
  });
  try {
    return hook.render();
  } finally {
    hook.unmount();
  }
}

for (const type of ["movie", "series", "anime"]) {
  test(`queue controls are available on ${type} details`, () => {
    assert.equal(allowed("meta", type), true);
  });
  test(`live ${type} details do not enable queue controls`, () => {
    assert.equal(allowed("meta", type, true), false);
  });
}

test("unsupported and missing metadata do not enable queue controls", () => {
  for (const type of [undefined, "tv", "channel", "manga", "ebook", "music"]) {
    assert.equal(allowed("meta", type), false);
  }
});

test("existing supported pages retain queue access", () => {
  for (const page of [
    "home",
    "movies",
    "shows",
    "anime",
    "discover",
    "catalogs",
    "episode-detail",
  ]) {
    assert.equal(allowed(page), true);
  }
});

test("unrelated pages do not enable the floating queue surface", () => {
  for (const page of ["settings", "library", "player", "picker", "manga"]) {
    assert.equal(allowed(page, "movie"), false);
  }
});

test("titles can be queued from the library and other lists, not from live or unrelated pages", () => {
  const queues = (page: string, type?: string, live = false) =>
    allowed(page, type, live, "useCanQueueHere");
  for (const page of ["home", "library", "queue", "service", "person", "list", "filter", "grid"])
    assert.equal(queues(page), true, page);
  assert.equal(queues("meta", "movie"), true);
  assert.equal(queues("meta", "movie", true), false);
  for (const page of ["settings", "live", "vod", "sports", "downloads", "manga"])
    assert.equal(queues(page, "movie"), false, page);
});
