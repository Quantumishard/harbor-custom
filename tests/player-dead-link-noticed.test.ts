import assert from "node:assert/strict";
import test from "node:test";
import { mpvBridgeHarness } from "./helpers/mpv-bridge-harness.ts";

const gone = { event: "end-file", reason: "error" };

/** mpv is there from the first load; the second load meets it as it is. */
async function second(url: string, stopFails = false) {
  const h = mpvBridgeHarness();
  await h.bridge.load({ url: "first.mkv" });
  h.emitEvent({ event: "start-file" });
  h.emitEvent({ event: "file-loaded" });
  if (stopFails)
    h.invokeWith(async (command, args) => {
      if (command === "mpv_command" && (args.cmd as string[])[0] === "stop")
        throw new Error("mpv not started");
    });
  return { ...h, loading: h.bridge.load({ url }) };
}

test("a dead link is told at once when mpv takes it in place of the last one", async () => {
  const h = await second("dead.mkv");
  await h.loading;
  h.emitEvent({ event: "end-file", reason: "stop" });
  h.emitEvent({ event: "start-file" });
  assert.equal(h.snapshot().status, "loading");
  h.emitEvent(gone);
  assert.equal(h.snapshot().status, "error");
});

test("a dead link is told at once when mpv had to be started again for it", async () => {
  const h = await second("dead.mkv", true);
  await h.loading;
  // mpv_start answers after the file was handed over, so its events can be first.
  h.emitEvent(gone);
  assert.equal(h.snapshot().status, "error");
});

for (const reason of ["eof", "error"])
  test(`the last file's own end (${reason}) is not taken for the end of the new one`, async () => {
    const h = await second("next.mkv");
    h.emitEvent({ event: "end-file", reason });
    await h.loading;
    h.emitEvent({ event: "end-file", reason });
    assert.equal(h.snapshot().status, "loading");
    h.emitEvent({ event: "start-file" });
    h.emitEvent({ event: "file-loaded" });
    assert.equal(h.snapshot().status, "playing");
  });

const says = (text: string) => ({ event: "log", prefix: "ffmpeg", level: "error", text });

test("what the server answered comes along with the failure", async () => {
  const h = await second("dead.mkv");
  await h.loading;
  h.emitEvent({ event: "start-file" });
  h.emitEvent(says("curl: HTTP error 404"));
  h.emitEvent(gone);
  assert.equal(h.snapshot().errorHttpStatus, 404);
});

test("a link that opens but holds no video is told apart from one that never answered", async () => {
  for (const [code, noVideo] of [
    [-17, true],
    [-16, true],
    [-13, false],
  ] as const) {
    const h = await second("page.html");
    await h.loading;
    h.emitEvent({ event: "start-file" });
    h.emitEvent({ ...gone, code });
    assert.equal(h.snapshot().errorNoVideo, noVideo, String(code));
    await h.bridge.load({ url: "next.mkv" });
    assert.equal(h.snapshot().errorNoVideo, false, "it belongs to that link");
  }
});

test("the answer of an earlier link is not told for a later one", async () => {
  const h = await second("dead.mkv");
  await h.loading;
  h.emitEvent({ event: "start-file" });
  h.emitEvent(says("https: HTTP error 404 Not Found"));
  h.emitEvent(gone);
  await h.bridge.load({ url: "nobody-there.mkv" });
  assert.equal(h.snapshot().errorHttpStatus, null);
  h.emitEvent({ event: "start-file" });
  h.emitEvent(gone);
  assert.equal(h.snapshot().errorHttpStatus, null);
});

test("a subtitle that was refused minutes ago is not taken for the film's own answer", async (t) => {
  const h = await second("film.mkv");
  await h.loading;
  h.emitEvent({ event: "start-file" });
  h.emitEvent({ event: "file-loaded" });
  h.emitEvent({ event: "playback-restart" });
  h.emitEvent(says("curl: HTTP error 404"));
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 60_000);
  h.emitEvent(gone);
  assert.equal(h.snapshot().errorHttpStatus, null);
});

test("an answer that mpv got over is not told when the film breaks off later", async () => {
  const h = await second("shaky.mkv");
  await h.loading;
  h.emitEvent({ event: "start-file" });
  h.emitEvent(says("http: HTTP error 503"));
  h.emitEvent({ event: "file-loaded" });
  h.emitEvent({ event: "playback-restart" });
  h.emitEvent(gone);
  assert.equal(h.snapshot().errorHttpStatus, null);
});
