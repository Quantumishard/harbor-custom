import { bindPhonePlayback, sendPhonePlayback } from "../src/lib/remote/phone-playback.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { parsePairingLink } from "../src/lib/remote/pairing.ts";

test("native remote accepts Harbor LAN links and rejects untrusted targets", () => {
  const key = "a".repeat(64);
  const link = "http://192.168.1.2:11471/remote?k=" + key;
  assert.deepEqual(parsePairingLink(link), { host: "192.168.1.2", key });
  for (const invalid of [
    "",
    link.slice(0, -1),
    link.replace("remote", "other"),
    link.replace("11471", "8080"),
    link.replace("192.168.1.2", "192.168.1.2.example.org"),
    link.replace("192.168.1.2", "172.32.0.1"),
  ])
    assert.equal(parsePairingLink(invalid), null);
});

test("phone playback routes exact episodes only while paired", () => {
  const calls: unknown[] = [];
  const sample = { id: "tt123", type: "series" as const, name: "Test" };
  const episode = { season: 2, episode: 3 };
  assert.equal(sendPhonePlayback(sample), false);
  const stop = bindPhonePlayback((...args) => calls.push(args));
  try {
    assert.equal(sendPhonePlayback(sample, episode, false), true);
    assert.equal(sendPhonePlayback({ ...sample, id: "local:123" }), false);
    assert.deepEqual(calls, [[sample, episode, false]]);
  } finally {
    stop();
  }
  assert.equal(sendPhonePlayback(sample), false);
});
