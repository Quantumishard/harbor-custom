import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";
import { smartRestReason } from "@/lib/player/smart-picture";

type Packs = { dirs: Record<string, string>; failed: string[]; error: string | null };
type Fixture = Record<string, unknown>;

const h = React.createElement;

function loadSection(
  settings: () => Fixture,
  update: (patch: Fixture) => void,
  packs: () => Promise<Packs>,
) {
  const source = readFileSync(
    new URL("../src/views/settings/shaders-panel/smart-picture-section.tsx", import.meta.url),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const dependencies: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "@/lib/i18n": {
      useT: () => (key: string, vars?: Record<string, unknown>) =>
        key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name])),
    },
    "@/lib/platform": { isWindowsDesktop: () => true },
    "@/lib/player/smart-packs": { ensureSmartPacks: packs },
    "@/lib/player/smart-picture": { smartRestReason },
    "@/lib/settings": { useSettings: () => ({ settings: settings(), update }) },
    "../kit": {
      ROW_ACTION: "action",
      SettingGroup: ({ label, children }: { label: string; children: React.ReactNode }) =>
        h("fieldset", { "data-group": label }, children),
      SettingRow: ({
        label,
        desc,
        children,
      }: {
        label: string;
        desc: string;
        children: React.ReactNode;
      }) => h("div", { "data-row": label }, h("p", null, desc), children),
    },
    "../player-panel/choice": {
      ChoiceBlock: ({
        label,
        selected,
        onClick,
      }: {
        label: string;
        selected: boolean;
        onClick: () => void;
      }) => h("button", { "data-choice": label, "aria-pressed": selected, onClick }, label),
      Tag: () => null,
    },
    "../shared": {
      ROW_DESC: "desc",
      ExtLink: ({ href, children }: { href: string; children: React.ReactNode }) =>
        h("a", { href }, children),
      Section: ({ children }: { children: React.ReactNode }) => h("section", null, children),
      ToggleRow: ({
        label,
        note,
        warn,
        value,
        onChange,
      }: {
        label: string;
        note?: string;
        warn?: string;
        value: boolean;
        onChange: (next: boolean) => void;
      }) =>
        h(
          "div",
          null,
          h(
            "button",
            { "data-toggle": label, "aria-pressed": value, onClick: () => onChange(!value) },
            label,
          ),
          note ? h("p", { "data-note": label }, note) : null,
          warn ? h("p", { "data-warn": label }, warn) : null,
        ),
    },
  };
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", output)((name: string) => {
    assert.ok(name in dependencies, `Unexpected import ${name}`);
    return dependencies[name];
  }, exports);
  return exports.SmartPictureSection as React.ComponentType;
}

async function harness(start: Fixture, packs: () => Promise<Packs>) {
  const dom = new JSDOM("<div id='root'></div>", { url: "https://fixture.invalid" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let settings: Fixture = {
    playerSmartPicture: false,
    playerSmartLook: "faithful",
    playerSmartStrength: "balanced",
    playerSmartSharpen: true,
    playerSmartLineThinner: true,
    playerSmartDirs: {},
    playerSmartStepDown: {},
    mpvQuality: "balanced",
    playerExternalMpv: false,
    playerRtxVsr: false,
    ...start,
  };
  const updates: Fixture[] = [];
  const root = createRoot(document.getElementById("root")!);
  const Section = loadSection(
    () => settings,
    (patch) => {
      updates.push(patch);
      settings = { ...settings, ...patch };
    },
    packs,
  );
  const render = () => React.act(async () => root.render(h(Section)));
  const one = (selector: string) => document.querySelector(selector) as HTMLButtonElement | null;
  const click = async (selector: string) => {
    await React.act(async () => one(selector)!.click());
    await render();
  };
  await render();
  return {
    updates,
    one,
    click,
    text: (selector: string) => document.querySelector(selector)?.textContent ?? null,
    close: async () => {
      await React.act(async () => root.unmount());
      dom.window.close();
      Object.assign(globalThis, previous);
    },
  };
}

const SWITCH = '[data-toggle="Enable Smart picture"]';
const ready: Packs = { dirs: { fsrcnnx: "C:/shaders/fsrcnnx" }, failed: [], error: null };

test("switching on downloads the files first and stores where they are", async () => {
  let release!: (packs: Packs) => void;
  const page = await harness({}, () => new Promise((resolve) => (release = resolve)));
  try {
    assert.equal(page.one('[data-group="Strength"]'), null);
    await page.click(SWITCH);
    assert.deepEqual(page.updates, []);
    assert.equal(page.one(SWITCH)!.getAttribute("aria-pressed"), "true");
    assert.equal(page.text("[data-note]"), "Downloading the shader files...");
    await React.act(async () => release(ready));
    assert.deepEqual(page.updates, [{ playerSmartPicture: true, playerSmartDirs: ready.dirs }]);
  } finally {
    await page.close();
  }
});

test("a failed download leaves the switch off and says why", async () => {
  const page = await harness({}, async () => ({
    dirs: {},
    failed: ["nnedi3"],
    error: "HTTP 503",
  }));
  try {
    await page.click(SWITCH);
    assert.deepEqual(page.updates, []);
    assert.equal(page.one(SWITCH)!.getAttribute("aria-pressed"), "false");
    assert.equal(page.text("[data-warn]"), "HTTP 503");
  } finally {
    await page.close();
  }
});

test("switching off needs no download", async () => {
  let asked = 0;
  const page = await harness({ playerSmartPicture: true }, async () => {
    asked++;
    return ready;
  });
  try {
    assert.ok(page.one('[data-group="Strength"]'));
    await page.click(SWITCH);
    assert.equal(asked, 0);
    assert.deepEqual(page.updates, [{ playerSmartPicture: false }]);
    assert.equal(page.one('[data-group="Strength"]'), null);
  } finally {
    await page.close();
  }
});

test("the switch says why Smart picture rests", async () => {
  const cases: Array<[Fixture, string]> = [
    [{ mpvQuality: "performance" }, "Resting: the mpv profile is set to Smooth on weak PCs."],
    [{ playerExternalMpv: true }, "Resting: videos open in an external player."],
    [
      { playerRtxVsr: true },
      "Resting: RTX Video Super Resolution is on and upscales the video itself.",
    ],
  ];
  for (const [settings, note] of cases) {
    const page = await harness({ playerSmartPicture: true, ...settings }, async () => ready);
    try {
      assert.equal(page.text("[data-note]"), note);
    } finally {
      await page.close();
    }
  }
  const off = await harness({ mpvQuality: "performance" }, async () => ready);
  try {
    assert.equal(off.text("[data-note]"), null, "nothing rests while the switch is off");
  } finally {
    await off.close();
  }
});

test("the switch says that Smart picture goes over the Maximum quality profile", async () => {
  const note =
    "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.";
  const cases: Array<[Fixture, string | null]> = [
    [{ playerSmartPicture: true, mpvQuality: "quality" }, note],
    [{ playerSmartPicture: true, mpvQuality: "balanced" }, null],
    [{ playerSmartPicture: false, mpvQuality: "quality" }, null],
    [
      { playerSmartPicture: true, mpvQuality: "quality", playerRtxVsr: true },
      "Resting: RTX Video Super Resolution is on and upscales the video itself.",
    ],
  ];
  for (const [settings, expected] of cases) {
    const page = await harness(settings, async () => ready);
    try {
      assert.equal(page.text("[data-note]"), expected);
    } finally {
      await page.close();
    }
  }
});

test("the choices write their own setting", async () => {
  const page = await harness({ playerSmartPicture: true }, async () => ready);
  try {
    assert.equal(
      page.one('[data-choice="shaders.strength.balanced"]')!.getAttribute("aria-pressed"),
      "true",
    );
    await page.click('[data-choice="shaders.strength.max"]');
    await page.click('[data-choice="Stylized"]');
    await page.click('[data-toggle="Sharpen"]');
    await page.click('[data-toggle="Thinner anime lines"]');
    assert.deepEqual(page.updates, [
      { playerSmartStrength: "max" },
      { playerSmartLook: "stylized" },
      { playerSmartSharpen: false },
      { playerSmartLineThinner: false },
    ]);
  } finally {
    await page.close();
  }
});

test("the strengths have their own texts, apart from the ones other screens share", async () => {
  const page = await harness({ playerSmartPicture: true }, async () => ready);
  try {
    for (const shared of ["Light", "Balanced", "Maximum"]) {
      assert.ok(!page.one(`[data-choice="${shared}"]`), `${shared} is another screen's text`);
    }
    await page.click('[data-choice="shaders.strength.light"]');
    assert.deepEqual(page.updates, [{ playerSmartStrength: "light" }]);
  } finally {
    await page.close();
  }
});

test("Reset forgets the automatic step-downs, and rests when there are none", async () => {
  const page = await harness(
    {
      playerSmartPicture: true,
      playerSmartStepDown: { "anime:FHD": 2, "live:HD": 1, "live:SD": 0 },
    },
    async () => ready,
  );
  try {
    const row = '[data-row="Automatic step-down"]';
    assert.equal(
      page.text(`${row} p`),
      "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.",
    );
    await page.click(`${row} button`);
    assert.deepEqual(page.updates, [{ playerSmartStepDown: {} }]);
    assert.equal(page.one(`${row} button`)!.disabled, true);
  } finally {
    await page.close();
  }
});
