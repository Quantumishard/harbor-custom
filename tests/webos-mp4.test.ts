import assert from "node:assert/strict";
import test from "node:test";
import {
  BufferSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { openMp4 } from "../src/lib/player/html5/mp4-fragments";
import { fetchMp4Range } from "../src/lib/player/html5/mp4-range";

async function fixture(tracks = 1, packetSize = 32768) {
  const target = new BufferTarget();
  const out = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const v = new EncodedVideoPacketSource("avc");
  out.addVideoTrack(v);
  const audio = Array.from({ length: tracks }, () => new EncodedAudioPacketSource("aac"));
  for (const a of audio) out.addAudioTrack(a, { languageCode: "eng" });
  await out.start();
  const vc = {
    decoderConfig: {
      codec: "avc1.64001f",
      codedWidth: 1280,
      codedHeight: 720,
      description: Buffer.from(
        "0164001fffe1001a6764001facd9405005bb011000000300100000030300f183196001000568ef8472c0fdf8f800",
        "hex",
      ),
    },
  };
  const ac = {
    decoderConfig: {
      codec: "mp4a.40.2",
      numberOfChannels: 2,
      sampleRate: 48000,
      description: Buffer.from("119056e500", "hex"),
    },
  };
  for (let t = 0; t < 30; t++) {
    const data = new Uint8Array(packetSize);
    data.set([0, 0, 0, 1, t % 10 === 0 ? 101 : 65, t]);
    await Promise.all([
      v.add(new EncodedPacket(data, t % 10 === 0 ? "key" : "delta", t, 1), vc),
      ...audio.map((a) => a.add(new EncodedPacket(new Uint8Array([1, 2, t]), "key", t, 1), ac)),
    ]);
  }
  await out.finalize();
  const bytes = new Uint8Array(target.buffer!);
  return async (start: number, end: number) => ({
    bytes: bytes.slice(start, end),
    size: bytes.length,
  });
}

test("a remote MP4 seek streams from the preceding keyframe with both tracks and original timestamps", async () => {
  const mp4 = await openMp4(await fixture());
  try {
    const group = await mp4.fragment(16.65);
    assert.equal(group.start, 10);
    assert.equal(group.end, 20);
    assert.equal(group.duration, 30);
    const next = await mp4.fragment(group.end!);
    assert.equal(next.start, 20);
    assert.equal(next.end, null);
    const input = new Input({
      formats: [MP4],
      source: new BufferSource(Buffer.concat([...group.parts, ...next.parts])),
    });
    try {
      const tracks = await input.getTracks();
      assert.equal(tracks.length, 2);
      for (const track of tracks) {
        const packets = [];
        for await (const p of new EncodedPacketSink(track).packets())
          packets.push([p.timestamp, p.data[track.type === "video" ? 5 : 2]]);
        assert.deepEqual(
          packets,
          Array.from({ length: 20 }, (_, i) => [i + 10, i + 10]),
        );
      }
    } finally {
      input.dispose();
    }
    assert.equal((await mp4.fragment(3)).start, 0);
  } finally {
    mp4.close();
  }
});

test("seeking to an interior group shares byte ranges between the two tracks", async () => {
  const read = await fixture(1, 256 * 1024);
  let bytes = 0,
    calls = 0;
  const movie = await openMp4(async (s, e) => {
    const result = await read(s, e);
    bytes += result.bytes.length;
    calls++;
    return result;
  });
  try {
    const result = await movie.fragment(16.65);
    assert.equal(result.start, 10);
    assert.ok(bytes < 4.5 * 1024 * 1024, "downloaded " + bytes + " bytes");
    assert.ok(calls < 14, "made " + calls + " range requests");
  } finally {
    movie.close();
  }
});

test("MP4 playback leaves multiple audio tracks and extra tracks with the native player", async () => {
  await assert.rejects(openMp4(await fixture(2)));
  const read = await fixture();
  await assert.rejects(
    openMp4(async (s, e) => {
      const result = await read(s, e);
      const p = Buffer.from(result.bytes).indexOf("soun");
      if (p !== -1) result.bytes.set(new TextEncoder().encode("subt"), p);
      return result;
    }),
  );
});

test("an ignored or mismatched range cannot make the TV buffer a whole movie", async () => {
  for (const [status, range] of [
    [200, ""],
    [206, "bytes 0-3/40"],
    [206, "bytes 8-15/40"],
  ] as const) {
    let consumed = false;
    await assert.rejects(
      fetchMp4Range(
        async () =>
          ({
            status,
            headers: new Headers({ "Content-Range": range }),
            arrayBuffer() {
              consumed = true;
              return Promise.resolve(new ArrayBuffer(4));
            },
          }) as Response,
        "https://example.org/a.mp4",
        8,
        12,
        new AbortController().signal,
      ),
    );
    assert.equal(consumed, false);
  }
  const result = await fetchMp4Range(
    async (_url, init) => {
      assert.equal(new Headers(init?.headers).get("Range"), "bytes=8-11");
      return new Response(new Uint8Array(3), {
        status: 206,
        headers: { "Content-Range": "bytes 8-10/11" },
      });
    },
    "https://example.org/a.mp4",
    8,
    12,
    new AbortController().signal,
  );
  assert.equal(result.size, 11);
  assert.equal(result.bytes.length, 3);
});
