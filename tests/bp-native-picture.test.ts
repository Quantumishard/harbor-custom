import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import * as modes from "../src/lib/player/anime4k-modes";
import * as catalog from "../src/lib/player/shader-catalog";
import * as chain from "../src/lib/player/shader-chain";
import { hookHarness, flushPromises } from "./helpers/hook-harness";
import { loadSource } from "./helpers/load-source";

test("Big Picture installs, retries and edits native shader settings", async () => {
  let settings = {
    playerAnime4kMode: "A",
    playerAnime4kTier: "hq",
    playerAnime4kFolder: "",
    playerAnime4kShaders: [] as string[],
    playerShaders: {} as Record<string, { enabled: boolean; dir?: string; variant?: string }>,
    playerHdrToSdr: false,
  };
  const useSettings = () => ({
    settings,
    update: (patch: Partial<typeof settings>) => {
      settings = { ...settings, ...patch };
    },
  });
  let attempts = 0;
  const writer = hookHarness("src/views/big-picture/bp-settings-commit.ts", "useBpShaders", {
    "@/lib/settings": { useSettings },
    "@/lib/anime4k": { downloadAnime4k: async () => "/anime" },
    "@/lib/shaders": {
      downloadShader: async (id: string) => {
        if (!attempts++) throw Error("offline");
        return "/" + id;
      },
    },
    "@/lib/player/anime4k-modes": modes,
    "@/lib/i18n": {},
    "@/lib/sports/consent": {},
    "@/lib/sfx": {},
    "@/lib/theme": {},
    "@/lib/theme-background": {},
    "./bp-safe-area": {},
  });
  const tweaks = new Map<string, string | null>();
  const { BpNativePicture } = loadSource("src/views/big-picture/bp-native-picture.tsx", {
    "react/jsx-runtime": jsx,
    "@/lib/settings": { useSettings },
    "@/lib/player/anime4k-modes": modes,
    "@/lib/player/shader-catalog": catalog,
    "@/lib/player/shader-chain": chain,
    "@/views/player/hooks/use-anime4k": { smartPictureOn: () => false },
    "@/views/settings/mpv-panel/dials": {
      useTweaks: () => ({ tweaks: Object.fromEntries(tweaks), setTweak: tweaks.set.bind(tweaks) }),
    },
    "./bp-i18n": { useBpT: () => (key: string) => key },
    "./bp-settings-commit": { useBpShaders: writer.render },
    "./bp-settings-catalog": { onOff: () => [{ value: "on" }, { value: "off" }] },
    "./bp-settings-parts": { BpOptionRow: "button" },
  });
  type Row = {
    key: string;
    props: { onPick: (v: string) => void; status?: string; value: string; restoreKey: string };
  };
  const render = BpNativePicture as (props: { index: number }) => {
    props: { children: [unknown, Row[]] };
  };
  const row = (id: string) =>
    render({ index: 0 }).props.children[1].find((r) => r.key === id)!.props;
  row("boost").onPick("on");
  row("hdr").onPick("sdr");
  assert.equal(settings.playerHdrToSdr, true);
  assert.equal(row("boost").value, "off");
  assert.equal(row("boost").restoreKey, "boost");
  assert.equal(row("fsr").restoreKey, "fsr");
  row("boost").onPick("on");
  assert.equal(settings.playerHdrToSdr, false);
  assert.equal(tweaks.get("inverse-tone-mapping"), "yes");
  row("boost").onPick("off");
  assert.equal(tweaks.get("inverse-tone-mapping"), null);
  row("anime4k").onPick("on");
  await flushPromises();
  row("mode").onPick("BB");
  row("tier").onPick("fast");
  assert.deepEqual(settings.playerAnime4kShaders, modes.anime4kChain("/anime", "BB", "fast"));
  row("fsrcnnx").onPick("on");
  assert.ok(row("fsrcnnx").status);
  await flushPromises();
  assert.equal(writer.render().downloads.fsrcnnx, "failed");
  assert.equal(settings.playerShaders.fsrcnnx, undefined);
  row("fsrcnnx").onPick("on");
  row("fsr").onPick("on");
  await flushPromises();
  assert.equal(row("fsrcnnx").status, undefined);
  row("fsrcnnx-variant").onPick("light");
  assert.equal(settings.playerShaders.fsrcnnx.variant, "light");
  assert.equal(settings.playerShaders.fsr.dir, "/fsr");
  row("fsr").onPick("off");
  assert.equal(settings.playerShaders.fsr.enabled, false);
  writer.unmount();
});
