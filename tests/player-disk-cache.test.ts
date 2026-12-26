import assert from "node:assert/strict";
import test from "node:test";
import {
  changeDiskCache,
  diskCacheFolderToClear,
  legacyCleanupDeletesActiveCache,
  mpvDiskCache,
  type DiskCacheSettings,
} from "../src/lib/player/disk-cache.ts";
import { isBlockedDiskCacheOptionLine } from "../src/lib/player/buffer-profile.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { flushBridge, mpvBridgeHarness } from "./helpers/mpv-bridge-harness.ts";

const GIB = 1024 ** 3;
const off: DiskCacheSettings = {
  playerDiskCache: false,
  playerDiskCacheDir: "",
  playerDiskCacheMaxGb: 5,
};
const on: DiskCacheSettings = { ...off, playerDiskCache: true, playerDiskCacheDir: "D:/Cache" };

type StartArgs = {
  diskCache: boolean;
  diskCacheDir: string | null;
  diskCacheMaxBytes: number | null;
};
const startArgs = (h: ReturnType<typeof mpvBridgeHarness>) =>
  h.commands.find((c) => c.command === "mpv_start")?.args.args as StartArgs;

test("disk caching is off by default and the RAM-only policy stays in force", async () => {
  assert.equal(DEFAULT.playerDiskCache, false);
  assert.equal(mpvDiskCache(DEFAULT), null);
  assert.equal(isBlockedDiskCacheOptionLine("cache-on-disk=yes"), true);
  assert.equal(isBlockedDiskCacheOptionLine("demuxer-cache-dir=D:/x"), true);

  const h = mpvBridgeHarness(undefined, { anime4k: false, hdrToSdr: false, diskCache: null });
  await h.bridge.load({ url: "https://example.com/video.mkv" });
  await h.bridge.load({ url: "https://example.com/next.mkv" });
  const args = startArgs(h);
  assert.equal(args.diskCache, false);
  assert.equal(args.diskCacheDir, null);
  assert.equal(args.diskCacheMaxBytes, null);
  assert.ok(
    h.commands.some((c) => c.command === "mpv_set_property" && c.args.name === "demuxer-max-bytes"),
    "the RAM buffer phases still run",
  );
  h.bridge.destroy();
  await flushBridge();
});

test("with disk caching on, mpv_start receives the folder and size cap", async () => {
  const diskCache = mpvDiskCache({ ...on, playerDiskCacheMaxGb: 10 });
  assert.deepEqual(diskCache, { dir: "D:/Cache", maxBytes: 10 * GIB });
  assert.deepEqual(mpvDiskCache({ ...on, playerDiskCacheMaxGb: 0 })?.maxBytes, 5 * GIB);

  const h = mpvBridgeHarness(undefined, { anime4k: false, hdrToSdr: false, diskCache });
  await h.bridge.load({ url: "https://example.com/video.mkv" });
  await h.bridge.load({ url: "https://example.com/next.mkv" });
  const args = startArgs(h);
  assert.equal(args.diskCache, true);
  assert.equal(args.diskCacheDir, "D:/Cache");
  assert.equal(args.diskCacheMaxBytes, 10 * GIB);
  assert.ok(
    !h.commands.some(
      (c) => c.command === "mpv_set_property" && c.args.name === "demuxer-max-bytes",
    ),
    "the RAM buffer phases must not shrink the disk cap",
  );
  h.bridge.destroy();
  await flushBridge();
});

test("turning disk caching off removes the folder it used", async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const patches: Array<Partial<DiskCacheSettings>> = [];
  const call = async (command: string, args: Record<string, unknown>) => {
    calls.push([command, args]);
  };
  await changeDiskCache(on, { playerDiskCache: false }, (p) => patches.push(p), call);
  assert.deepEqual(patches, [{ playerDiskCache: false }]);
  assert.deepEqual(calls, [["clear_playback_disk_cache", { dir: "D:/Cache" }]]);

  calls.length = 0;
  await changeDiskCache(
    { ...on, playerDiskCacheDir: "" },
    { playerDiskCache: false },
    () => {},
    call,
  );
  assert.deepEqual(calls, [["clear_playback_disk_cache", { dir: null }]]);

  calls.length = 0;
  await changeDiskCache(on, { playerDiskCacheDir: "E:/Other" }, () => {}, call);
  assert.deepEqual(calls, [["clear_playback_disk_cache", { dir: "D:/Cache" }]]);

  calls.length = 0;
  await changeDiskCache(off, { playerDiskCache: true }, () => {}, call);
  await changeDiskCache(on, { playerDiskCacheMaxGb: 20 }, () => {}, call);
  await changeDiskCache(on, { playerDiskCacheDir: "d:\\cache\\" }, () => {}, call);
  assert.deepEqual(calls, []);
  assert.equal(diskCacheFolderToClear(off, off), null);
});

test("the legacy cleanup does not delete the disk cache folder while the setting is on", () => {
  const legacy = { ...on, playbackCacheDir: "D:\\Cache\\" };
  assert.equal(legacyCleanupDeletesActiveCache(legacy), true);
  assert.equal(legacyCleanupDeletesActiveCache({ ...legacy, playerDiskCache: false }), false);
  assert.equal(legacyCleanupDeletesActiveCache({ ...legacy, playbackCacheDir: "E:/Old" }), false);
  assert.equal(legacyCleanupDeletesActiveCache({ ...legacy, playerDiskCacheDir: "" }), false);
});
