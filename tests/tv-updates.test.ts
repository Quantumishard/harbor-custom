import assert from "node:assert/strict";
import test from "node:test";
import { deviceRelease, createDeviceUpdater } from "../src/lib/updater/device-release";

const release = {
  tag_name: "v1.10.0-beta",
  draft: false,
  prerelease: false,
  assets: [{ name: "app.harbor.tv_1.10.0_all.ipk", size: 2000 }],
};
const webos = { kind: "webos" } as const;
test("webOS requires a newer matching package on the published release", () => {
  const select = (data: unknown) => deviceRelease(data, "1.9.9", webos);
  const result = select(release);
  assert.equal(result.status, "available");
  if (result.status === "available")
    assert.equal(
      result.update.url,
      "https://github.com/HarborCommunity/Harbor/releases/tag/v1.10.0-beta",
    );
  for (const bad of [
    { ...release, draft: true },
    { ...release, prerelease: true },
    { ...release, tag_name: "v1.10.0/evil" },
    { ...release, assets: [] },
    { ...release, assets: [{ ...release.assets[0], size: 0 }] },
    { ...release, assets: [{ name: "app.harbor.tv_1.9.0_all.ipk", size: 1 }] },
  ])
    assert.equal(select(bad).status, "unavailable");
  assert.equal(deviceRelease(release, "1.10.0", webos).status, "uptodate");
  assert.throws(() => select({ message: "rate limit" }));
});
test("notifications use the same verified Android TV package as manual checks", () => {
  const asset = {
    name: "Harbor-1.10.0-tv-arm64.apk",
    size: 40,
    digest: "sha256:" + "a".repeat(64),
  };
  const data = { ...release, tag_name: "v1.10.0", assets: [asset] };
  assert.equal(
    deviceRelease(data, "1.9.0", { kind: "android", tv: true, abi: "arm64" }).status,
    "available",
  );
  assert.equal(
    deviceRelease(data, "1.9.0", { kind: "android", tv: false, abi: "arm64" }).status,
    "unavailable",
  );
  assert.equal(deviceRelease(data, "1.9.0", webos).status, "unavailable");
  assert.equal(deviceRelease(data, "1.9.0", { kind: "standalone-tv" }).status, "unavailable");
  const universal = { ...asset, name: "Harbor-1.10.0-tv-universal.apk" };
  assert.equal(
    deviceRelease({ ...data, assets: [universal] }, "1.9.0", { kind: "standalone-tv" }).status,
    "available",
  );
});
test("TV checks coalesce, manual checks bypass the interval, automatic checks resume when due", async () => {
  let calls = 0;
  let now = 0;
  const updater = createDeviceUpdater(
    async () => {
      calls++;
      return deviceRelease(release, "1.0.0", webos);
    },
    () => now,
  );
  await Promise.all([updater.check(false), updater.check(false)]);
  assert.equal(calls, 1);
  assert.equal(updater.snapshot().notice, "1.10.0");
  updater.hideNotice();
  await updater.check(false);
  assert.equal(calls, 1);
  await updater.check(true);
  assert.equal(calls, 2);
  assert.equal(updater.snapshot().notice, null);
  now = 6 * 3600 * 1000;
  await updater.check(false);
  assert.equal(calls, 3);
  assert.equal(updater.snapshot().notice, null);
});
test("failed checks are retryable and never announce missing packages", async () => {
  let fail = true;
  const updater = createDeviceUpdater(async () => {
    if (fail) throw Error();
    return deviceRelease({ ...release, assets: [] }, "1.9.9", webos);
  });
  await updater.check(false);
  assert.equal(updater.snapshot().status, "error");
  fail = false;
  await updater.check(true);
  assert.equal(updater.snapshot().status, "unavailable");
  assert.equal(updater.snapshot().notice, null);
});
