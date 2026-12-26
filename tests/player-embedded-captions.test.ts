import assert from "node:assert/strict";
import test from "node:test";
import { CaptionWindow, discoverCaptions } from "../src/lib/player/html5/embedded-captions";
import { subtitleTrackTitle } from "../src/lib/subtitles/track-label";
import { mkv, mp4, rangeServer } from "./helpers/caption-files";

const signal = new AbortController().signal;
const url = "https://fixture.invalid/video";

test("Matroska and WebM seek entries, flags, time scale and compression", async () => {
  for (const codec of ["UTF8", "ASS", "SSA", "WEBVTT"]) {
    for (const compression of [undefined, 0, ...(codec === "UTF8" ? [3] : [])]) {
      const file = mkv({ codec, compression, forced: true, webm: codec === "WEBVTT" });
      const { tracks } = await discoverCaptions(url, signal, rangeServer(file));
      assert.equal(tracks.length, 1);
      const [track] = tracks;
      assert.equal(track.lang, "en-GB");
      assert.equal(track.title, "Dialogue");
      assert.equal(track.default, true);
      assert.equal(track.forced, true);
      assert.deepEqual(await track.samples[1].read(signal), {
        start: 42,
        end: 44.5,
        text: "Hello 42",
      });
    }
  }
});

test("missing cues allow only a small scan and pictures stay out of the list", async () => {
  const open = (file: Buffer) => discoverCaptions(url, signal, rangeServer(file));
  const small = await open(mkv({ indexed: false }));
  assert.equal((await small.tracks[0].samples[0].read(signal))?.text, "Hello 2");
  const large = mkv({ indexed: false, videoBytes: 2 * 1024 * 1024 });
  const reads: number[] = [];
  const server = rangeServer(large, (a, b) => reads.push(b - a));
  const oversized = await discoverCaptions(url, signal, server);
  assert.equal(oversized.tracks.length, 0);
  assert.ok(reads.reduce((a, b) => a + b, 0) < 70000);
  assert.deepEqual(await open(mkv({ codec: "VOBSUB" })), { tracks: [], pictures: true });
});

test("MP4 tx3g and wvtt use the tail index and skip empty samples", async () => {
  for (const codec of ["tx3g", "wvtt"] as const) {
    const file = mp4(codec);
    const ranges: number[] = [];
    const server = rangeServer(file, (a, b) => ranges.push(b - a));
    const { tracks } = await discoverCaptions(url, signal, server);
    const [track] = tracks;
    assert.equal(track.codec, codec);
    assert.equal(track.lang, "eng");
    assert.equal(track.samples.length, 1);
    assert.deepEqual(await track.samples[0].read(signal), { start: 2, end: 5.5, text: "Hello" });
    assert.ok(ranges.every((n) => n <= 65536));
  }
});

test("refused or ignored ranges cancel the body and never retry", async () => {
  for (const status of [200, 403]) {
    let cancelled = 0;
    await assert.rejects(
      discoverCaptions(
        url,
        signal,
        async () => new Response(new ReadableStream({ cancel: () => cancelled++ }), { status }),
      ),
    );
    assert.equal(cancelled, 1);
  }
});

test("a seek or stop aborts reads and discards late cues", async () => {
  const requests: AbortSignal[] = [];
  const samples = Array.from({ length: 300 }, (_, start) => ({
    start,
    read: (s: AbortSignal) =>
      new Promise<null>((resolve) => {
        requests.push(s);
        s.addEventListener("abort", () => resolve(null));
      }),
  }));
  const window = new CaptionWindow(samples, (cues) => assert.deepEqual(cues, []));
  const first = window.update(1);
  assert.equal(requests.length, 2);
  const next = window.update(250);
  assert.equal(await first, false);
  assert.ok(requests[0].aborted && requests[1].aborted);
  assert.equal(requests.length, 4);
  window.stop();
  assert.equal(await next, false);
  assert.ok(requests.every((s) => s.aborted));
});

test("a subtitle index skips a large cluster payload and starts with the current line", async () => {
  const file = mkv({ videoBytes: 3 * 1024 * 1024 });
  const reads: number[] = [];
  const server = rangeServer(file, (a, b) => reads.push(b - a));
  const { tracks } = await discoverCaptions(url, signal, server);
  const samples = tracks[0].samples;
  assert.equal(samples.length, 3);
  const started: number[] = [];
  const window = new CaptionWindow(
    samples.map((sample) => ({
      start: sample.start,
      read(s) {
        started.push(sample.start);
        return sample.read(s);
      },
    })),
    () => {},
  );
  assert.equal(await window.update(42), true);
  assert.equal(started[0], 42);
  assert.ok(reads.reduce((a, b) => a + b, 0) < 80000);
  window.stop();
});

test("a caption without a name of its own reads as its number, not as an internal id", () => {
  const track = { external: false, codec: "srt" };
  assert.equal(subtitleTrackTitle({ ...track, id: "mkv-2" }), "Embedded 2 · SRT");
  assert.equal(subtitleTrackTitle({ ...track, id: "mp4-3" }), "Embedded 3 · SRT");
  assert.equal(subtitleTrackTitle({ ...track, id: "mkv-2", title: "Signs" }), "Signs");
});
