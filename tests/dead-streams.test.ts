import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import * as deadStreams from "../src/lib/dead-streams.ts";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

const { clearDeadStreams, isStreamDead, markStreamDead } = deadStreams;
const link = (n: number) => ({ url: `https://example.test/some-key/${n}.mp4` });
const stored = () => localStorage.getItem("harbor.dead-streams.v1") ?? "{}";

test.beforeEach(() => clearDeadStreams());

test("a source is remembered without its address, which can carry a key", () => {
  markStreamDead(link(1), "load-failed");
  assert.equal(isStreamDead(link(1)), true);
  assert.equal(isStreamDead(link(2)), false);
  assert.ok(!stored().includes("some-key"), "the address is in the storage");
});

test("marks that ran out leave the storage when the next one is saved", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  markStreamDead(link(1), "load-failed", 1000);
  markStreamDead(link(2), "load-failed", 5000);
  t.mock.timers.tick(2000);
  markStreamDead(link(3), "load-failed", 1000);
  assert.equal(Object.keys(JSON.parse(stored())).length, 2);
  assert.equal(isStreamDead(link(2)), true);
});

test("a clip that is no film is remembered by the address the list knows", async () => {
  const hook = hookHarness("src/views/player/hooks/use-stub-detection.ts", "useStubDetection", {
    "@/lib/dead-streams": deadStreams,
  });
  let back = 0;
  hook.render({
    src: {
      url: "http://127.0.0.1:1/play",
      historyUrl: link(1).url,
      meta: { id: "tt1", type: "movie", runtime: "120 min" },
      streamRef: { addonId: "a", title: "Source 1" },
    },
    snap: { status: "playing", durationSec: 20 },
    onStub: () => back++,
    instantPlay: true,
  });
  await flushPromises();
  assert.equal(back, 1);
  assert.equal(isStreamDead(link(1)), true);
});
