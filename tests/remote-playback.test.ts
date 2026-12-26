import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";
import { matchRemoteStream } from "../src/lib/player/continue-playback";
import {
  bindPhonePlayback,
  remoteStream,
  sendPhonePlayback,
  startAsRequested,
  validRemotePlayback,
} from "../src/lib/remote/phone-playback";
import { requestBpPlay, takeBpPlayIntent } from "../src/views/big-picture/bp-play-request";

const infoHash = "a".repeat(40);
const release = { addonId: "org.example", parsedTitle: "Film", resolution: "1080p", size: 8100 };

test("paired playback sends only bounded identities and accepts old peers", () => {
  const secret = "https://example.invalid/stream?token=private";
  const ref = { ...release, infoHash, fileIdx: 0, title: secret, parsedTitle: secret, url: secret };
  const stream = remoteStream(ref)!;
  assert.equal(JSON.stringify(stream).includes("private"), false);
  assert.equal(validRemotePlayback({ stream, resume: false }), true);
  assert.equal(validRemotePlayback({}), true);
  assert.equal(remoteStream({ title: secret }), undefined);
  assert.equal(remoteStream({ ...release, addonId: secret }), undefined);
  assert.equal(validRemotePlayback({ season: 2, episode: -1 }), false);
  assert.equal(validRemotePlayback({ season: 2 }), false);
  for (const invalid of [
    null,
    [],
    {},
    { ...stream, url: secret },
    { ...stream, addon: secret },
    { ...stream, infoHash: "xyz" },
    { ...stream, release: [stream.release] },
    { ...stream, fileIdx: -1 },
    { ...stream, fileIdx: 1.1 },
    { ...stream, size: Infinity },
    { ...stream, size: 0 },
    { ...stream, size: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.equal(validRemotePlayback({ stream: invalid } as never), false);
  assert.equal(validRemotePlayback({ resume: "false" } as never), false);
});

test("the receiver prefers the picked addon and restores a missing pack index", () => {
  const hint = remoteStream({ ...release, infoHash, fileIdx: 4 })!;
  const row = { ...release, infoHash: infoHash.toUpperCase(), url: "receiver-only" };
  assert.deepEqual(matchRemoteStream([{ ...row, addonId: "other" }, row], hint), {
    ...row,
    fileIdx: 4,
  });
  assert.equal(matchRemoteStream([{ ...row, fileIdx: 5 }], hint), null);
  assert.equal(matchRemoteStream([{ ...row, infoHash: "b".repeat(40) }], hint), null);
});

test("direct releases match contributors but never a different size or addon", () => {
  const hint = remoteStream(release)!;
  const row = { ...release, addonId: "other" };
  const merged = { ...row, contributors: [{ id: release.addonId }] };
  assert.equal(matchRemoteStream([row], hint), null);
  assert.equal(matchRemoteStream([merged], hint), merged);
  assert.equal(matchRemoteStream([{ ...merged, size: 9100 }], hint), null);
  assert.equal(matchRemoteStream([{ ...merged, resolution: "720p" }], hint), null);
  assert.equal(matchRemoteStream([], hint), null);
});

test("Big Picture consumes the episode, restart and stream together exactly once", () => {
  const remote = { resume: false, stream: remoteStream(release) };
  const resumeAt = { season: 0, episode: 2 };
  requestBpPlay("series:tt1", resumeAt, remote);
  assert.equal(takeBpPlayIntent("series:tt2"), null);
  assert.deepEqual(takeBpPlayIntent("series:tt1"), { resumeAt, remote });
  assert.equal(takeBpPlayIntent("series:tt1"), null);
  requestBpPlay("movie:tt2");
  assert.deepEqual(takeBpPlayIntent("movie:tt2"), { resumeAt: null });
});

test("a late remote match wins once, a miss releases normal play and cancel stays cancelled", () => {
  const file = "src/views/play-picker/use-remote-pick.ts";
  const mocks = { "@/lib/player/continue-playback": { matchRemoteStream } };
  const picker = hookHarness(file, "useRemotePick", mocks);
  const player = hookHarness(file, "usePlayRemoteMatch", mocks);
  const remote = { stream: remoteStream(release) };
  const early = picker.render(remote, false, []);
  assert.equal(early.waiting, true);
  assert.equal(early.blocked, true);
  assert.equal(picker.render(remote, true, []).blocked, false);
  const late = picker.render(remote, true, [release]);
  assert.equal(late.blocked, true);
  const played: unknown[] = [];
  player.render(late.match, (row: unknown) => played.push(row));
  player.render(late.match, (row: unknown) => played.push(row));
  assert.deepEqual(played, [release]);
  early.cancel();
  assert.equal(picker.render(remote, true, [release]).match, null);
});

test("Big Picture remote focuses Select without sending, activates on click and minimizes on Back", () => {
  const buttons: Array<{ "data-bp-autofocus"?: string; onClick: () => void }> = [];
  const jsx = (type: unknown, props: Record<string, unknown>) => {
    if (typeof type === "function") return type(props);
    if (type === "button" && props["data-bp-focusable"]) buttons.push(props as never);
    return props;
  };
  const commands: unknown[] = [];
  let back = () => false;
  let visible = true;
  const h = hookHarness(
    "src/views/big-picture/bp-devices.tsx",
    "BpRemoteControls",
    {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-dom": { createPortal: (node: unknown) => node },
      "lucide-react": {},
      "@/components/device-center": {},
      "@/components/device-icon": {},
      "@/lib/big-picture": {},
      "@/lib/devices/account-pairing": {},
      "@/lib/devices/device-cards": {},
      "@/lib/devices/network": {},
      "@/lib/parental": {},
      "@/lib/profiles": {},
      "@/lib/sfx": { SFX: { click() {} } },
      "./bp-back": {
        pushBpBack: (fn: () => boolean) => {
          back = fn;
          return () => {};
        },
      },
      "./bp-i18n": { useBpT: () => (key: string) => key },
      "./bp-who-is-watching-pin": {},
      "./onboarding/bp-onboard-field": {},
      "@/lib/devices/tv-pairing": {},
      "@/lib/platform": {},
      "./onboarding/bp-step-parts": {},
      "./bp-visible": { bpFirstVisible: () => ({}) },
      "./use-bp-page-modal": { useBpPageModal: () => null },
      "./use-bp-focus": { currentBpFocus: () => null, recoverBpFocus() {} },
    },
    { requestAnimationFrame: (fn: () => void) => fn(), cancelAnimationFrame() {} },
  );
  h.render({
    visible,
    setVisible: (value: boolean) => (visible = value),
    send: (command: unknown) => commands.push(command),
  });
  assert.deepEqual(commands, []);
  buttons.find((button) => button["data-bp-autofocus"] === "true")!.onClick();
  assert.deepEqual(commands, [{ action: "nav", key: "select" }]);
  assert.equal(back(), true);
  assert.equal(visible, false);
  h.unmount();
});

test("a chosen starting point travels with the title and beats the receiver's own", () => {
  const sent: unknown[] = [];
  const off = bindPhonePlayback(
    (_meta, _ep, resume, _stream, positionMs) => void sent.push([resume, positionMs]),
  );
  const meta = { id: "tt1", type: "movie", name: "Film" } as never;
  sendPhonePlayback(meta, undefined, true, undefined, 90_000.4);
  sendPhonePlayback(meta, undefined, false, undefined, 90_000);
  sendPhonePlayback(meta, undefined, true);
  off();
  assert.deepEqual(sent, [
    [true, 90_000],
    [false, undefined],
    [true, undefined],
  ]);
  assert.equal(validRemotePlayback({ positionMs: 90_000 }), true);
  assert.equal(validRemotePlayback({ positionMs: -1 }), false);
  const src = { url: "x", startPositionMs: 5 } as never;
  assert.equal(startAsRequested(src, { positionMs: 90_000 }).startPositionMs, 90_000);
  assert.equal(startAsRequested(src, { resume: false }).startFromZero, true);
  assert.equal(startAsRequested(src, undefined), src);
});
