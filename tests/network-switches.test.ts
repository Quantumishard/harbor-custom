import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { loadSource } from "./helpers/load-source.ts";
import "./_localstorage-stub.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { serializeSettings } from "../src/lib/settings/profile-store.ts";

const flags = (raw: string | null) => {
  const { serveWebUi, remoteControlEnabled } = parseStoredSettings(raw).settings;
  return { serveWebUi, remoteControlEnabled };
};

test("a profile from before the split keeps both the web app and remote access", () => {
  const both = { serveWebUi: true, remoteControlEnabled: true };
  assert.deepEqual(flags(JSON.stringify(both)), both);
  assert.deepEqual(flags(JSON.stringify({ serveWebUi: true })), both);
  assert.deepEqual(flags(JSON.stringify({ remoteControlEnabled: true })), both);
  assert.deepEqual(flags("{}"), { serveWebUi: false, remoteControlEnabled: false });
});

test("each switch keeps its own value after the split", () => {
  for (const [serveWebUi, remoteControlEnabled] of [
    [false, true],
    [true, false],
  ]) {
    const saved = serializeSettings({ ...DEFAULT, serveWebUi, remoteControlEnabled });
    assert.deepEqual(flags(saved), { serveWebUi, remoteControlEnabled });
  }
});

test("turning on phone typing does not publish the web app", () => {
  const path = "src/views/big-picture/bp-phone-typing.tsx";
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(source, /update\(\{ remoteControlEnabled: true \}\)/, path);
  assert.doesNotMatch(source, /serveWebUi/, path);
});

test("TV setup starts without reading or changing either network switch", () => {
  const path = "src/views/big-picture/onboarding/bp-handoff-context.tsx";
  const handoff = { phase: "starting" };
  const steps = ["harbor", "stremio", "tmdb"];
  const apply = () => {};
  const { BpHandoffProvider } = loadSource(path, {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/tv-handoff/handoff-protocol": { HANDOFF_STEPS: steps },
    "./bp-handoff-apply": { useHandoffApply: () => apply },
    "@/lib/tv-handoff/use-tv-handoff": {
      useTvHandoff(options: object) {
        assert.deepEqual(options, {
          active: true,
          steps,
          progress: undefined,
          onPayload: apply,
          onFinish: undefined,
        });
        return handoff;
      },
    },
  });
  assert.equal(typeof BpHandoffProvider, "function");
  const render = BpHandoffProvider as (props: object) => React.ReactElement<{ value: object }>;
  assert.equal(render({ active: true }).props.value, handoff);
});
