import { test } from "node:test";
import { editPreferences, type EditorState } from "../src/lib/devices/editor";
import { pairedOption, pairedPage, receiverOptions } from "../src/views/settings/paired-navigation";
import { setImmediate as settle } from "node:timers/promises";
import { baselineFor, controlsInSlot } from "../src/lib/player-chrome";
import assert from "node:assert/strict";
import { DeviceLink } from "../src/lib/devices/channel";
import { deviceOptions, hostPicture, lanAddress } from "../src/lib/devices/network";
import { preferencePatch, readPreferences } from "../src/lib/devices/preferences";
import {
  receiverPicture,
  processorAudioTracks,
  processorSubtitleTracks,
  updateStream,
  type Processed,
} from "../src/lib/devices/processing";
import type { Settings } from "../src/lib/settings/types";
const settings = {
  playerAnime4k: true,
  playerAnime4kMode: "A",
  playerAnime4kTier: "fast",
  playerHdrToSdr: false,
  customGlslShaders: [{ enabled: true, path: "C:\\Users\\test\\filter.glsl" }],
  mpvTweaks: { "inverse-tone-mapping": "yes", contrast: "18", saturation: "12", script: "local" },
  remoteControlEnabled: true,
  serveWebUi: true,
} as unknown as Settings;
test("The receiver sends logical shader names and its own display requirements", () => {
  const display = { width: 3840, height: 2160 };
  const output = receiverPicture(settings, { ...deviceOptions(), hdr: true }, true, display);
  assert.deepEqual([output.width, output.height], [3840, 2160]);
  const plain = { ...settings, playerAnime4k: false };
  const source = receiverPicture(plain, deviceOptions(), true, display);
  assert.equal(source.width, undefined);
  assert.equal(source.height, undefined);
  assert.equal("cpu" in output, false);
  assert.equal(hostPicture({ ...source, cpu: true }, false).cpu, false);
  assert.equal(hostPicture({ ...source, cpu: false }, true).cpu, true);
  for (const preset of [
    { playerRtxVsr: true },
    { playerShaders: { fsr: { enabled: true, dir: "fsr" } } },
  ]) {
    const scaled = receiverPicture({ ...plain, ...preset }, deviceOptions(), true, {
      width: 2560,
      height: 1440,
    });
    assert.deepEqual([scaled.width, scaled.height], [2560, 1440]);
  }
  assert.equal(output.hdr, true);
  assert.equal(output.boost, true);
  assert.equal(output.allowDolbyConversion, false);
  assert.equal(output.contrast, 18);
  assert.equal(output.saturation, 12);
  assert.equal(output.shaders.length, 7);
  assert.equal(output.shaders[6], "custom/filter.glsl");
  assert.ok(output.shaders[1].endsWith("Restore_CNN_M.glsl"));
  assert.doesNotMatch(JSON.stringify(output), /Users|local/);
  assert.equal(receiverPicture(settings, { ...deviceOptions(), hdr: true }, false).hdr, false);
  assert.equal(receiverPicture(settings, deviceOptions(), true).boost, false);
  assert.equal(
    receiverPicture({ ...settings, playerHdrToSdr: true }, { ...deviceOptions(), hdr: true }, true)
      .boost,
    false,
  );
});
test("RTX processing follows the receiver's HDR and scaling choices", () => {
  const s = { ...settings, playerRtxVsr: true, playerRtxHdr: true };
  const o = { ...deviceOptions(), hdr: true };
  assert.equal(receiverPicture(s, o, true).rtxHdr, true);
  assert.equal(receiverPicture(s, o, true).rtxVsr, true);
  assert.equal(receiverPicture({ ...s, playerHdrToSdr: true }, o, true).rtxHdr, undefined);
  assert.equal(receiverPicture(s, o, false).rtxHdr, undefined);
  assert.equal(receiverPicture(settings, o, true).rtxVsr, undefined);
});
test("Live edits stay on the same session and preserve Dolby consent", async () => {
  const sent: unknown[] = [];
  const stream = {
    id: "existing",
    converted: true,
    info: { liveControls: true },
    link: {
      request: async (name: string, body: unknown) => {
        sent.push([name, body]);
        return true;
      },
    },
  } as unknown as Processed;
  const config = receiverPicture(settings, { ...deviceOptions(), hdr: true }, true);
  const caption = { embeddedIndex: 4, offset: 0, ratio: 1 };
  assert.equal(await updateStream(stream, config, caption), true);
  assert.equal(
    await updateStream(stream, { ...config, contrast: 35, shaders: [] }, undefined),
    true,
  );
  assert.deepEqual(sent, [
    ["update", { id: "existing", picture: { ...config, allowDolbyConversion: true }, caption }],
    [
      "update",
      {
        id: "existing",
        picture: { ...config, contrast: 35, shaders: [], allowDolbyConversion: true },
        caption: undefined,
      },
    ],
  ]);
  stream.info.liveControls = false;
  assert.equal(await updateStream(stream, config, caption), false);
  assert.equal(sent.length, 2);
});

test("Source audio selections use container IDs and survive later picture edits", async () => {
  const sent: unknown[] = [];
  let accepted = true;
  const stream = {
    id: "live",
    converted: false,
    info: {
      liveControls: true,
      audioIndex: 1,
      audio: [
        { index: 1, language: "jpn", codec: "opus", channels: 2 },
        { index: 4, language: "eng", title: "Commentary", codec: "aac", channels: 6 },
      ],
    },
    link: {
      request: async (name: string, body: unknown) => {
        sent.push([name, body]);
        return accepted;
      },
    },
  } as unknown as Processed;
  const selected = () => processorAudioTracks(stream)?.find((t) => t.selected);
  const config = receiverPicture(settings, deviceOptions(), true);
  assert.equal(selected()?.id, "processor-audio-1");
  const change = updateStream(stream, config, undefined, 4);
  assert.equal(selected()?.lang, "jpn");
  assert.equal(await change, true);
  assert.equal(selected()?.id, "processor-audio-4");
  assert.equal(selected()?.label, "Commentary");
  assert.equal(selected()?.channelCount, 6);
  await updateStream(stream, { ...config, contrast: 10 });
  accepted = false;
  assert.equal(await updateStream(stream, config, undefined, 1), false);
  assert.equal(selected()?.lang, "eng");
  await assert.rejects(updateStream(stream, config, undefined, 2), /audio-track/);
  assert.deepEqual(
    sent.map((item) => (item as [string, { audioIndex: number }])[1].audioIndex),
    [4, 4, 1],
  );
  assert.equal(processorAudioTracks(), undefined);
});

test("A peer cannot read tokens, files or scripts, enable access or invent a new setting", () => {
  const prefs = readPreferences(settings);
  assert.equal(prefs.contrast, 18);
  assert.equal(prefs["inverse-tone-mapping"], true);
  assert.doesNotMatch(JSON.stringify(prefs), /Users|serveWebUi|script|remoteControlEnabled/);
  for (const [key, value] of [
    ["remoteControlEnabled", false],
    ["contrast", Infinity],
    ["contrast", "99"],
    ["__proto__", true],
    ["mpvTweaks", {}],
    ["playerAnime4kMode", "../test"],
    ["playerAnime4k", "false"],
  ] as const)
    assert.equal(preferencePatch(settings, key, value), null);
  const result = preferencePatch(settings, "contrast", 0);
  assert.equal(result?.mpvTweaks?.contrast, undefined);
  assert.equal(result?.mpvTweaks?.script, "local");
  assert.equal(settings.mpvTweaks.contrast, "18");
});
test("Only canonical LAN addresses can become processors", () => {
  for (const ip of ["10.2.3.4", "192.168.1.2", "172.31.255.1"]) assert.ok(lanAddress(ip));
  for (const ip of [
    "127.0.0.1",
    "192.168.1.01",
    "172.32.0.1",
    "10.0.0.256",
    "10.2.3.4:11471/path",
    "example.org",
  ])
    assert.ok(!lanAddress(ip));
});
test("Harbor Web suggests its own local server without accepting arbitrary addresses", async () => {
  const { servingHost } = await import("../src/lib/devices/discovery");
  for (const name of ["192.168.4.52", "localhost", "127.0.0.1", "office.local"])
    assert.equal(servingHost(new URL("http://" + name + ":11471/")), name);
  for (const url of [
    "http://example.org:11471",
    "https://office.local:11471",
    "http://192.168.4.52:1420",
    "http://192.168.4.52.example.org:11471",
    "file:///index.html",
  ])
    assert.equal(servingHost(new URL(url)), undefined);
});
test("Device discovery excludes paired, duplicate, unshareable and non-LAN peers", async () => {
  const { nearbyDevices } = await import("../src/lib/devices/discovery");
  const pc = { id: "pc", name: "Office", host: "10.0.0.1", port: 11471, commandable: true };
  const tv = { ...pc, id: "tv", name: "TV", host: "10.0.0.2" };
  const other = { ...pc, id: "other", host: "10.0.0.3" };
  const devices = nearbyDevices(
    [
      pc,
      tv,
      tv,
      null,
      { ...other, isSelf: true },
      { ...other, commandable: false },
      { ...other, port: 22 },
      { ...other, host: "example.com" },
      { ...other, host: "10.0.0.999" },
    ],
    [{ peerId: "pc", host: "10.0.0.5" }],
  );
  assert.deepEqual(devices, [{ id: "tv", name: "TV", host: "10.0.0.2" }]);
  assert.deepEqual(nearbyDevices([pc, tv], [{ peerId: "tv", host: tv.host }], pc.host), [
    { id: "pc", name: "Office", host: pc.host },
  ]);
  assert.deepEqual(nearbyDevices([], [], pc.host), [{ id: "", name: "", host: pc.host }]);
  assert.deepEqual(nearbyDevices([], [{ peerId: "pc", host: pc.host }], pc.host), []);
});
test("Encrypted links handle parallel calls in both directions and reject replay", async () => {
  const key = "a3".repeat(32);
  let server: DeviceLink;
  let packet: Parameters<DeviceLink["receive"]>[0] | undefined;
  const closed = Promise.withResolvers<void>();
  const client = new DeviceLink(
    "host",
    "Host",
    "10.1.1.1",
    key,
    "test",
    "client",
    (p) => {
      packet = p;
      server.receive(p);
    },
    async () => "receiver",
    () => {},
  );
  let calls = 0;
  server = new DeviceLink(
    "tv",
    "TV",
    "",
    key,
    "test",
    "host",
    (p) => client.receive(p),
    async (_, body) => {
      calls++;
      return body;
    },
    () => closed.resolve(),
  );
  const callsOut = Array.from({ length: 4 }, (_, i) => client.request("preferences", { i }));
  assert.deepEqual(await Promise.all([...callsOut, server.request("ping")]), [
    { i: 0 },
    { i: 1 },
    { i: 2 },
    { i: 3 },
    "receiver",
  ]);
  assert.ok(packet);
  server.receive(packet);
  await closed.promise;
  assert.equal(calls, 4);
  client.close();
});
test("A token for another peer cannot authorize any request", async () => {
  const dead = Promise.withResolvers<void>();
  let calls = 0;
  const server = new DeviceLink(
    "tv",
    "TV",
    "",
    "bc".repeat(32),
    "test",
    "host",
    () => {},
    async () => calls++,
    () => dead.resolve(),
  );
  const client = new DeviceLink(
    "host",
    "Host",
    "10.1.1.1",
    "01".repeat(32),
    "test",
    "client",
    (p) => server.receive(p),
    async () => {},
    () => {},
  );
  const pending = assert.rejects(client.request("start"), /offline/);
  await dead.promise;
  client.close();
  await pending;
  assert.equal(calls, 0);
});

test("HTTP LAN browser packets interoperate with native WebCrypto", async () => {
  const key = "ba".repeat(32);
  let client: DeviceLink;
  const server = new DeviceLink(
    "tv",
    "TV",
    "",
    key,
    "test",
    "host",
    (p) => client.receive(p),
    async () => 42,
    () => {},
  );
  const old = Object.getOwnPropertyDescriptor(globalThis, "crypto")!;
  try {
    Object.defineProperty(globalThis, "crypto", {
      value: { getRandomValues: crypto.getRandomValues.bind(crypto) },
      configurable: true,
    });
    client = new DeviceLink(
      "host",
      "Host",
      "10.1.1.2",
      key,
      "test",
      "client",
      (p) => server.receive(p),
      async () => 1,
      () => {},
    );
  } finally {
    Object.defineProperty(globalThis, "crypto", old);
  }
  try {
    assert.equal(await client.request("ping"), 42);
    assert.equal(await server.request("ping"), 1);
  } finally {
    client.close();
    server.close();
  }
});

test("A busy first processor falls back to the next paired host with the same picture settings", async () => {
  const { configureDevices, setDeviceRole, bindDeviceSettings, processors, subscribeDevices } =
    await import("../src/lib/devices/network");
  const { rememberPairing, forgetPairing, pairedHarbor } = await import("../src/lib/lan-trust");
  const { reconnectMovedDevices } = await import("../src/lib/devices/network");
  const { hashToken } = await import("../src/lib/lan-trust-host");
  const { startStream, releaseStream } = await import("../src/lib/devices/processing");
  const token = "bb".repeat(24);
  const key = await hashToken(token);
  const attempts: string[] = [];
  const buffers: unknown[] = [];
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const socket = globalThis.WebSocket;
  const opts = deviceOptions();
  const ids = ["10.0.0.1", "10.0.0.2"];
  const forgetful = "10.0.0.3";
  // Another device that was given the address of one that is away.
  const stranger = "10.0.0.4";
  class LocalSocket {
    host: string;
    link?: DeviceLink;
    onopen?: () => void;
    onclose?: () => void;
    onmessage?: (e: { data: string }) => void;
    constructor(url: string) {
      this.host = new URL(url).hostname;
      queueMicrotask(() => this.onopen?.());
    }
    receive(data: object) {
      this.onmessage?.({ data: JSON.stringify({ t: "ack", device: 1, ...data }) });
    }
    send(raw: string) {
      const msg = JSON.parse(raw);
      if (msg.packet) {
        this.link?.receive(msg.packet);
        return;
      }
      if (this.host === forgetful) {
        this.receive({ unknown: true });
        return;
      }
      if (this.host === stranger) {
        this.receive({ unknown: true, other: msg.to === stranger });
        return;
      }
      const challenge = "11".repeat(16);
      this.link = new DeviceLink(
        "receiver",
        "TV",
        "",
        key,
        msg.challenge + challenge,
        "host",
        (packet) => this.receive({ packet }),
        async (command, body) => {
          if (command === "ping")
            return {
              processor: true,
              ticket: (this.host === ids[1] ? "b" : "a").repeat(32),
              manage: false,
              bufferSize: this.host === ids[1],
            };
          if (command === "start") {
            attempts.push(this.host);
            buffers.push((body as { bufferSize?: unknown }).bufferSize);
            assert.equal((body as { picture: { contrast: number } }).picture.contrast, 18);
            if (this.host === ids[0]) throw Error("busy");
            return { id: "de".repeat(16), info: { duration: 120, subtitles: [] } };
          }
          return true;
        },
        () => {},
      );
      this.receive({ challenge });
    }
    close() {
      this.link?.close();
      this.onclose?.();
    }
  }
  let off = () => {};
  try {
    Object.defineProperty(globalThis, "localStorage", {
      value: { getItem: () => null, setItem: () => {} },
      configurable: true,
    });
    Object.defineProperty(globalThis, "WebSocket", {
      value: LocalSocket,
      writable: true,
      configurable: true,
    });
    for (const id of [...ids, forgetful, stranger])
      rememberPairing({
        peerId: id,
        token,
        host: id,
        name: id,
        platform: "windows",
        version: "1",
        pairedAt: Date.now(),
      });
    bindDeviceSettings({ ...settings, mpvBufferSize: "medium" }, () => {});
    const active = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("no peers")), 2000);
      off = subscribeDevices(() => {
        if (processors().length === 2) {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    configureDevices({ peers: ids });
    setDeviceRole(ids[1], "processing", true);
    setDeviceRole(ids[0], "processing", true);
    setDeviceRole(ids[0], "p2p", false);
    await active;
    assert.deepEqual(deviceOptions().p2pPeers, ids);
    const { pairedEngineUrl } = await import("../src/lib/devices/paired-engine");
    const { canProcessSource } = await import("../src/lib/devices/network");
    const source = pairedEngineUrl() + "/" + "a".repeat(40) + "/0";
    assert.equal(new URL(source).hostname, ids[0]);
    assert.equal(canProcessSource(processors()[0], source), true);
    assert.equal(canProcessSource(processors()[1], source), false);
    const stream = await startStream(
      { canPlayType: () => "probably" } as unknown as HTMLVideoElement,
      "https://example.org/sample.mkv",
      49,
    );
    assert.deepEqual(attempts, ids);
    assert.deepEqual(buffers, [undefined, "medium"]);
    assert.equal(stream?.link.host, ids[1]);
    assert.equal(stream?.start, 49);
    await releaseStream(stream);

    // An advertisement can prompt a new connection, but it cannot change
    // the stored address before the authenticated ping comes back.
    const moved = "10.0.0.6";
    processors()[1].close();
    assert.equal(processors().length, 1);
    const connected = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("moved device didn't reconnect")), 2000);
      off();
      off = subscribeDevices(() => {
        if (processors().some((p) => p.host === moved)) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    reconnectMovedDevices([
      { id: ids[1], name: "PC", host: moved, port: 11471, commandable: true },
    ]);
    assert.equal(pairedHarbor(ids[1])?.host, ids[1]);
    await connected;
    assert.equal(pairedHarbor(ids[1])?.host, moved);

    // A device that forgot this one says so, instead of looking switched off.
    const { refusedBy } = await import("../src/lib/devices/network");
    const refusal = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("no answer")), 2000);
      off();
      off = subscribeDevices(() => {
        if (refusedBy(forgetful)) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    configureDevices({ peers: [...ids, stranger, forgetful] });
    await refusal;
    assert.equal(refusedBy(ids[1]), false);
    assert.equal(refusedBy(stranger), false, "an unknown device at its address proves nothing");
  } finally {
    off();
    configureDevices(opts);
    for (const id of [...ids, forgetful, stranger]) forgetPairing(id);
    globalThis.WebSocket = socket;
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("Device editing uses the peer's values, coalesces sliders, and leaves both profiles' private fields alone", async () => {
  const defaults = { playerHdrToSdr: false, mpvTweaks: {} } as Settings;
  let target = { ...settings, playerHdrToSdr: true };
  const writes: unknown[] = [];
  const states: Array<EditorState | null> = [];
  const close = editPreferences(
    {
      async request(command, body) {
        if (command === "set") {
          const { key, value } = body as { key: string; value: number };
          writes.push([key, value]);
          target = { ...target, ...preferencePatch(target, key, value) };
        }
        return { ...readPreferences(target), tmdbKey: "private", mpvTweaks: { script: "no" } };
      },
    },
    defaults,
    (state) => states.push(state),
  );
  await settle();
  const current = () => states.at(-1)!;
  assert.equal(current().settings.playerHdrToSdr, true);
  assert.equal(current().settings.tmdbKey, undefined);
  assert.equal(current().settings.mpvTweaks.script, undefined);
  for (const contrast of ["20", "21", "25"])
    current().update({ mpvTweaks: { ...current().settings.mpvTweaks, contrast } });
  current().update({ playerHdrToSdr: false });
  assert.equal(current().settings.mpvTweaks.contrast, "25");
  assert.equal(current().saving, true);
  await settle();
  assert.deepEqual(writes, [
    ["contrast", 20],
    ["contrast", 25],
    ["playerHdrToSdr", false],
  ]);
  assert.equal(current().saving, false);
  assert.equal(target.mpvTweaks.script, "local");
  assert.deepEqual(defaults.mpvTweaks, {});
  close();
  current().update({ playerHdrToSdr: true });
  assert.equal(writes.length, 3);
});
test("Disconnected settings sessions fail closed and reject stale edits", async () => {
  const states: Array<EditorState | null> = [];
  let attempts = 0;
  const close = editPreferences(
    {
      async request(command) {
        if (command === "preferences") return readPreferences(settings);
        attempts++;
        throw Error("offline");
      },
    },
    settings,
    (state) => states.push(state),
  );
  await settle();
  const edit = states[0]!.update;
  edit({ playerAnime4k: false });
  await settle();
  assert.equal(states.at(-1), null);
  edit({ playerHdrToSdr: true });
  assert.equal(attempts, 1);
  assert.equal(settings.playerAnime4k, true);
  close();
});
test("Settings navigation excludes local actions and device preferences constrain styles", () => {
  assert.equal(pairedPage("mpv", "picture"), true);
  assert.equal(pairedPage("mpv", "network"), true);
  const receiver = { ...settings, mpvBufferSize: "auto" as const };
  assert.deepEqual(preferencePatch(receiver, "mpvBufferSize", "max"), { mpvBufferSize: "max" });
  assert.equal(preferencePatch(receiver, "mpvBufferSize", "999GiB"), null);
  assert.equal(pairedOption({ section: "mpv", tab: "network", label: "Disk cache" }), false);
  assert.equal(pairedPage("mpv", "advanced"), false);
  assert.equal(pairedPage("account"), false);
  assert.equal(
    pairedOption({
      section: "library",
      tab: "home",
      label: "Clear",
      anchorTitle: "Continue Watching screenshots",
    }),
    false,
  );
  const target = { ...settings, subFontColor: "#FFFFFF", bigPictureOverscan: null };
  assert.deepEqual(preferencePatch(target, "subFontColor", "#12ABef"), { subFontColor: "#12ABef" });
  assert.equal(preferencePatch(target, "subFontColor", "url(test)"), null);
  assert.deepEqual(preferencePatch(target, "bigPictureOverscan", 0.035), {
    bigPictureOverscan: 0.035,
  });
  assert.deepEqual(preferencePatch(target, "bigPictureOverscan", 0), { bigPictureOverscan: null });
  assert.equal(preferencePatch(target, "sharpen", 1.55)?.mpvTweaks?.sharpen, "1.55");
});

test("Both default HTML5 layouts have one processor menu and keep native controls intact", () => {
  for (const theme of ["default", "stremio"] as const) {
    const config = baselineFor(theme);
    const menus = (remote: boolean) =>
      controlsInSlot(config, "bottom-right", remote)
        .filter((c) => c.id === "shader-menu" || c.id === "anime4k-menu")
        .map((c) => c.id);
    assert.deepEqual(menus(true), ["shader-menu"]);
    assert.deepEqual(menus(false), ["anime4k-menu"]);
    const custom = {
      ...config,
      controls: config.controls.map((c) =>
        c.id === "shader-menu" ? { ...c, hidden: false, slot: "top-left" as const } : c,
      ),
    };
    assert.equal(
      controlsInSlot(custom, "bottom-right", true).some((c) => c.id === "shader-menu"),
      false,
    );
    assert.equal(
      controlsInSlot(custom, "top-left", true).filter((c) => c.id === "shader-menu").length,
      1,
    );
  }
});

test("Paired P2P selects only a sharing peer and never silently changes a pinned destination", async () => {
  const { selectEngine, pairedEngineUrl, pinnedEngine } =
    await import("../src/lib/devices/paired-engine");
  const engines = [
    { id: "desktop", url: "desktopBase" },
    { id: "phone", url: "phoneBase" },
  ];
  const { engineP2pEligible } = await import("../src/lib/torrent/stremio-stream");
  const torrent = { infoHash: "a".repeat(40), seeders: 5 };
  const order = ["phone", "desktop"];
  try {
    selectEngine("auto", order, engines, true);
    assert.equal(pairedEngineUrl(), "");
    selectEngine("auto", order, engines, false);
    assert.equal(pairedEngineUrl(), "phoneBase");
    assert.equal(engineP2pEligible(torrent), true);
    selectEngine("auto", order, engines.slice(0, 1), false);
    assert.equal(pairedEngineUrl(), "desktopBase");
    selectEngine("phone", order, engines.slice(0, 1), false);
    assert.equal(pinnedEngine(), true);
    assert.equal(engineP2pEligible(torrent), false);
    assert.equal(pairedEngineUrl(), "");
    selectEngine("desktop", order, engines, true);
    assert.equal(pairedEngineUrl(), "desktopBase");
  } finally {
    selectEngine("", [], [], false);
  }
  assert.equal(pinnedEngine(), false);
});

test("Bitmap tracks require a capable processor and keep original demuxer indices", () => {
  const subtitles = [
    "subrip",
    "ass",
    "hdmv_pgs_subtitle",
    "dvd_subtitle",
    "dvb_subtitle",
    "xsub",
  ].map((codec, i) => ({ codec, index: i + 3, language: "eng" }));
  const stream = { info: { subtitles } } as unknown as Processed;
  assert.deepEqual(
    processorSubtitleTracks(stream).map((t) => t.id),
    ["processor-4"],
  );
  stream.info.bitmapSubtitleIndices = [5, 6, 7, 8];
  const tracks = processorSubtitleTracks(stream);
  assert.deepEqual(
    tracks.map((t) => t.embeddedIndex),
    [4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    tracks.slice(1).map((t) => t.title),
    ["eng · PGS", "eng · VobSub", "eng · DVB", "eng · XSUB"],
  );
  assert.ok(tracks.slice(1).every((t) => t.bitmap && !t.metadata?.format));
});

test("HTML5 settings search follows the processor's picture and buffering pages", () => {
  const picture = { section: "mpv", tab: "picture", label: "Contrast" } as const;
  const buffer = {
    section: "mpv",
    tab: "network",
    anchorTitle: "Slow or unstable connection",
    label: "Buffer size",
  } as const;
  const rtx = {
    section: "player",
    tab: "engine",
    label: "RTX Video HDR",
    anchorTitle: "Display",
    keywords: ["rtx hdr"],
  } as const;
  assert.deepEqual(
    receiverOptions([
      picture,
      buffer,
      { ...picture, label: "Sharpen" },
      { ...picture, tab: "advanced" },
      { ...buffer, anchorTitle: "Disk cache" },
      { ...rtx, keywords: [...rtx.keywords] },
      { section: "player", tab: "engine", label: "Separate window display" },
    ]),
    [picture, buffer, { ...rtx, section: "mpv", tab: "picture", anchorTitle: "Color & HDR" }],
  );
});

test("A device that is asked for another one says so", async () => {
  const { receiveDevice, deviceIdentity } = await import("../src/lib/devices/network");
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const kept = new Map([["harbor.device.id", "ab".repeat(16)]]);
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
    configurable: true,
  });
  try {
    const { id } = await deviceIdentity();
    const ask = async (to?: string) => {
      const replies: object[] = [];
      const hello = { t: "device", from: "nobody", challenge: "11".repeat(16), to };
      receiveDevice(1, JSON.stringify(hello), (data) => replies.push(data));
      await settle();
      return replies;
    };
    assert.deepEqual(await ask(id), [{ unknown: true }]);
    assert.deepEqual(await ask("someone-else"), [{ unknown: true, other: true }]);
    assert.deepEqual(await ask(), [{ unknown: true }], "an older version names nobody");
  } finally {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
