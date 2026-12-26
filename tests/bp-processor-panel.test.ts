import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { hookHarness, flushPromises } from "./helpers/hook-harness";
import * as leave from "../src/lib/player/leave-confirm";
import { loadSource } from "./helpers/load-source";
import * as catalog from "../src/lib/player/shader-catalog";
import * as chain from "../src/lib/player/shader-chain";
import * as modes from "../src/lib/player/anime4k-modes";
import * as source from "../src/lib/player/html5/source";
import * as prefs from "../src/lib/devices/preferences";

function panel() {
  let saved = "";
  const options = {
    process: false,
    processingPeers: [] as string[],
    peers: [] as string[],
    hdr: true,
  };
  const paired: { peerId: string; name: string; platform: string }[] = [];
  const links: [{ id: string; name: string; host: string }, { processor: boolean }][] = [];
  const actions: unknown[] = [];
  const settings = {
    playerHdrToSdr: true,
    playerAnime4kTier: "hq",
    playerShaders: { "hdr-toys": { enabled: true }, fsr: { enabled: true } },
    mpvTweaks: { "inverse-tone-mapping": "yes" },
  };
  const t = (key: string, args?: { name: string }) => key + (args?.name ?? "");
  const clicks = new Map<string, () => void>();
  function button(type: React.ElementType, props: Record<string, any>, key?: string) {
    if (type === "button") clicks.set(props["data-bp-restore-key"], props.onClick);
    return Array.isArray(props.children) ? jsx.jsxs(type, props, key) : jsx.jsx(type, props, key);
  }
  const deps: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": { ...jsx, jsx: button, jsxs: button },
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/lib/settings": {
      useSettings: () => ({ settings, update: (v: unknown) => actions.push(v) }),
    },
    "@/lib/i18n": { useT: () => t },
    "@/lib/view": { useView: () => ({}) },
    "@/lib/sfx": { SFX: { click() {} } },
    "@/lib/lan-trust": { usePairedHarbors: () => paired },
    "@/lib/devices/preferences": prefs,
    "@/lib/devices/network": {
      useDevices: () => ({ options, links }),
      processors: () =>
        links
          .filter(([l, c]) => c.processor && options.processingPeers.includes(l.id))
          .map(([l]) => l),
      supportsProcessorBuffer: (l: { id: string }) => l.id === "two",
      configureDevices: (v: unknown) => actions.push(v),
      setDeviceRole: (...args: unknown[]) => actions.push(args),
    },
    "@/lib/player/buffer-profile": {
      bufferSizeFor: () => "auto",
      BUFFER_SIZES: ["auto"],
      BUFFER_SIZE_LABELS: { auto: "Auto" },
    },
    "@/lib/player/anime4k-modes": modes,
    "@/lib/player/shader-catalog": catalog,
    "@/lib/player/shader-chain": chain,
    "@/views/big-picture/bp-restore": { readBpPosition: () => ({ key: saved }) },
    "./onboarding/bp-step-parts": { BP_ROW_FLUSH: { marginInline: 0, paddingInline: 0 } },
    "../menu-side": { useMenuSide: () => ({}) },
    "./smart-picture-menu": { useSmartPictureRunning: () => false },
    "./hotkey-label": { KeyChips: () => React.createElement("kbd") },
  };
  const load = (path: string) =>
    loadSource(
      "src/" + path + ".tsx",
      new Proxy(deps, { has: () => true, get: (obj, key: string) => obj[key] ?? {} }),
    );
  deps["@/views/big-picture/bp-settings-parts"] = load("views/big-picture/bp-settings-parts");
  deps["./player/processor-hdr-controls"] = load("components/player/processor-hdr-controls");
  deps["./player/transport/shader-menu"] = load("components/player/transport/shader-menu");
  const center = load("components/device-center");
  const { ProcessorControls } = center;
  const children = ({ children }: React.PropsWithChildren) => children;
  Object.assign(deps, {
    "@/components/device-center": center,
    "@/lib/player/html5/source": source,
    "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
    "@/views/big-picture/bp-i18n": { useBpT: () => t },
    "@/views/big-picture/bp-native-picture": { BpNativePicture: () => null },
    "@/views/big-picture/player/bp-player-shell": { BpPlayerShell: children },
    "@/views/big-picture/player/bp-player-slots": {
      BpPlayerSlot: ({ id, children }: React.PropsWithChildren<{ id: string }>) =>
        id === "processor" ? children : null,
    },
    "@/views/big-picture/player/bp-connecting": { BpConnecting: () => null },
    "@/views/big-picture/player/bp-leave-confirm": { BpLeaveConfirm: () => null },
  });
  const { BpTenFootLayer } = load("views/player/bp-ten-foot");
  function player(engine: string, url: string, processor?: unknown) {
    const p = {
      engine,
      src: { meta: { id: "1" }, url },
      liveUrl: url,
      snap: { processor, subtitleTracks: [], audioTracks: [] },
    };
    const html = renderToStaticMarkup(React.createElement(BpTenFootLayer as React.FC<any>, { p }));
    return new JSDOM(html).window.document;
  }
  const tv = {
    hostId: "",
    hevc: false,
    rtx: false,
    routeKey: "player:1:processor",
    openDevices: () => actions.push("devices"),
  };
  function render(key = "") {
    clicks.clear();
    saved = key;
    const html = renderToStaticMarkup(
      React.createElement(ProcessorControls as React.FC<any>, { tv }),
    );
    return new JSDOM(html).window.document;
  }
  function pair(id: string, sharing?: boolean) {
    paired.push({ peerId: id, name: "PC-" + id, platform: "windows" });
    options.peers.push(id);
    if (sharing != null)
      links.push([{ id, name: "PC-" + id, host: "example.test" }, { processor: sharing }]);
  }
  return { options, pair, render, tv, actions, settings, clicks, player };
}

test("TV setup distinguishes unpaired, selectable, sharing off and offline computers", () => {
  const h = panel();
  const empty = h.render();
  assert.match(empty.body.textContent, /devices.processingIntro/);
  assert.match(empty.body.textContent, /devices.processingPair/);
  assert.equal(empty.querySelectorAll("button").length, 1);
  h.clicks.get("devices")!();
  assert.deepEqual(h.actions, ["devices"]);
  h.pair("one", true);
  h.pair("two", true);
  h.pair("three", false);
  h.pair("four");
  const list = h.render();
  assert.equal(list.querySelectorAll("button").length, 2);
  assert.match(list.body.textContent, /devices.processingSharingPC-three/);
  assert.match(list.body.textContent, /devices.processingOfflinePC-four/);
  assert.doesNotMatch(list.body.textContent, /devices.processingSharingPC-one/);
  h.clicks.get("processor:two")!();
  assert.deepEqual(h.actions[1], ["two", "processing", true]);
  h.options.process = true;
  h.options.processingPeers = ["four"];
  const offline = h.render();
  assert.ok(offline.querySelector("[role=switch][aria-checked=true]"));
  h.clicks.get("process")!();
  assert.deepEqual(h.actions[2], { process: false });
});

test("TV adjustments and tabs restore separately and show the active computer's controls", () => {
  const h = panel();
  h.pair("one", true);
  h.pair("two", true);
  h.options.processingPeers = ["one", "two"];
  const off = h.render().querySelector("[role=switch][aria-checked=false]");
  assert.ok(off?.querySelector(".bg-current"));
  h.options.process = true;
  h.tv.hostId = "two";
  const doc = h.render("picture:gamma:1");
  assert.match(doc.body.textContent, /PC-two/);
  assert.doesNotMatch(doc.body.textContent, /PC-one/);
  assert.match(doc.body.textContent, /Buffer size/);
  const steps = doc.querySelectorAll('[data-bp-restore-key^="picture:"][data-bp-chip]');
  assert.equal(steps.length, 10);
  const keys = Array.from(steps, (b) => b.getAttribute("data-bp-restore-key"));
  assert.equal(new Set(keys).size, 10);
  for (const button of steps) {
    assert.equal(button.closest("[data-bp-row]")?.querySelectorAll("button").length, 2);
  }
  h.clicks.get("picture:gamma:1")!();
  assert.deepEqual(h.actions.at(-1), {
    mpvTweaks: { "inverse-tone-mapping": "yes", gamma: "1" },
  });
  assert.ok(doc.querySelector("[data-bp-scroll-x]"));
  assert.equal(doc.querySelector('[data-bp-restore-key="tab:hdr"]'), null);
  const shaders = h.render("shaders:fsr:on");
  assert.ok(shaders.querySelector('[data-bp-restore-key="tab:shaders"][aria-pressed=true]'));
  assert.ok(shaders.querySelector('[data-bp-restore-key="shaders:fsr:on"]'));
  h.clicks.get("shaders:fsr:off")!();
  assert.deepEqual(h.actions.at(-1), {
    playerShaders: { "hdr-toys": { enabled: true }, fsr: { enabled: false } },
  });
  assert.equal(shaders.querySelector("kbd"), null);
  assert.equal(shaders.querySelector('[data-bp-restore-key^="shaders:hdr-toys:"]'), null);
  h.tv.hevc = true;
  const hdr = h.render("tab:hdr");
  assert.equal(hdr.querySelectorAll("[role=switch]").length, 3);
  assert.ok(hdr.querySelector('[data-bp-restore-key="hdr:boost"][aria-checked=false]'));
  assert.doesNotMatch(hdr.body.textContent, /RTX/);
  h.tv.rtx = true;
  assert.equal(h.render("hdr:boost").querySelectorAll("[role=switch]").length, 5);
});

test("only eligible sources expose the processor and native fallback can turn it off", () => {
  const h = panel();
  const url = "https://example.test/movie.mp4";
  h.pair("one");
  h.options.process = true;
  h.options.processingPeers = ["one"];
  const selector = "[data-bp-scroll-y][data-bp-center]";
  assert.equal(h.player("html5", url + ".m3u8").querySelector(selector), null);
  assert.ok(h.player("html5", url, h.tv).querySelector(selector));
  const native = h.player("mpv", url);
  assert.ok(native.querySelector(selector));
  assert.ok(native.querySelector("[role=switch][aria-checked=true]"));
  assert.equal(h.player("mpv", url + ".m3u8").querySelector("[role=switch]"), null);
});

test("opening Devices waits for the TV leave decision and normal player teardown", async () => {
  const actions: unknown[] = [];
  const events = new EventTarget();
  const close = loadSource("src/views/player/request-player-close.ts", {
    "@/lib/fullscreen-state": {},
    "@/lib/player/leave-confirm": leave,
  });
  const dependencies: Record<string, unknown> = {
    "react/jsx-runtime": jsx,
    "@/lib/big-picture": { pushBigPicture: (v: unknown) => actions.push(v) },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { playerConfirmLeave: true },
        update: (v: unknown) => actions.push(v),
      }),
    },
    "@/views/big-picture/bp-i18n": { useBpT: () => (key: string) => key },
    "./request-player-close": close,
  };
  const layer = hookHarness(
    "src/views/player/bp-ten-foot.tsx",
    "BpTenFootLayer",
    new Proxy(dependencies, { has: () => true }),
    { window: events },
  );
  const p = { src: { meta: {} }, closePlayer: async () => actions.push("close") };
  const props = layer.render({ p }).props;
  props.onDevices();
  assert.equal(leave.getLeaveConfirm().open, true);
  leave.closeLeaveConfirm();
  assert.deepEqual(actions, []);
  events.dispatchEvent(new Event("harbor:player-devices"));
  const accept = leave.getLeaveConfirm().onConfirm;
  leave.closeLeaveConfirm();
  assert.ok(accept);
  accept(true);
  await flushPromises();
  assert.deepEqual(actions, [{ playerConfirmLeave: false }, "close", { kind: "devices" }]);
  layer.unmount();
});
