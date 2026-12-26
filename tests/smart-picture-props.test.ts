import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

type Props = typeof import("../src/lib/player/smart-picture-props");

/** One native mpv, as it outlives a player view on Windows, and the module talking to it. */
function mpvAndModule(start: Record<string, string>) {
  const mpv = new Map(Object.entries(start));
  const writes: Array<[string, string]> = [];
  let held: Array<() => void> | null = null;
  const source = readFileSync(
    new URL("../src/lib/player/smart-picture-props.ts", import.meta.url),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const dependencies: Record<string, unknown> = {
    "@tauri-apps/api/core": {
      invoke: async (command: string, args: { name: string; value: string }) => {
        assert.equal(command, "mpv_set_property");
        writes.push([args.name, args.value]);
        mpv.set(args.name, args.value);
      },
    },
    "./mpv-properties": {
      readMpvProp: (name: string) =>
        new Promise<string | null>((resolve) => {
          const answer = () => resolve(mpv.get(name) ?? null);
          if (held) held.push(answer);
          else answer();
        }),
    },
  };
  const exports = {} as Props;
  new Function("require", "exports", output)((name: string) => {
    assert.ok(name in dependencies, `Unexpected import ${name}`);
    return dependencies[name];
  }, exports);
  return {
    mpv,
    writes,
    now: () => Object.fromEntries(mpv),
    ...exports,
    /** mpv answers no read until release() is called. */
    holdReads: () => {
      held = [];
    },
    release: () => {
      const waiting = held ?? [];
      held = null;
      for (const answer of waiting) answer();
    },
  };
}

const OWN = { scale: "lanczos", cscale: "", dscale: "hermite", deband: "no" };
const ANIME = { scale: "spline64", cscale: "spline64", deband: "yes", "deband-grain": "6" };
const FILM = { scale: "spline64", cscale: "spline64", deband: "no" };

test("Smart's values go to mpv, and its own come back when Smart wants nothing", async () => {
  const m = mpvAndModule({ ...OWN, "deband-grain": "48" });
  await m.applySmartPictureProps(ANIME);
  assert.deepEqual(m.now(), { ...OWN, ...ANIME });
  await m.applySmartPictureProps({});
  assert.deepEqual(m.now(), { ...OWN, "deband-grain": "48" });
});

test("from anime to a film: what the film does not set goes back, the rest keeps mpv's first value", async () => {
  const m = mpvAndModule({ ...OWN, "deband-grain": "48" });
  await m.applySmartPictureProps(ANIME);
  await m.applySmartPictureProps(FILM);
  assert.equal(m.mpv.get("deband-grain"), "48");
  assert.equal(m.mpv.get("deband"), "no");
  await m.applySmartPictureProps(ANIME);
  await m.applySmartPictureProps({});
  assert.deepEqual(
    m.now(),
    { ...OWN, "deband-grain": "48" },
    "never Smart's own value as the old one",
  );
});

test("the next player view finds the same mpv and still gets mpv's own values back", async () => {
  const m = mpvAndModule(OWN);
  // First view: an episode with Smart on, then the player closes.
  await m.applySmartPictureProps(FILM);
  await m.resetSmartPictureProps();
  assert.deepEqual(m.now(), OWN, "closing the player gives the picture back");
  // Second view on the same mpv: Smart on again, then Off for this title.
  await m.applySmartPictureProps(FILM);
  await m.applySmartPictureProps({});
  assert.deepEqual(m.now(), OWN);
});

test("Smart's chain does not stay on the kept mpv for the next title, the manual one does", async () => {
  const m = mpvAndModule({ ...OWN, "glsl-shaders": "C:/shaders/nnedi3.hook" });
  m.noteSmartPictureChain(true);
  await m.applySmartPictureProps(FILM);
  await m.resetSmartPictureProps();
  assert.deepEqual(m.now(), { ...OWN, "glsl-shaders": "" });

  // The next view runs the manual choices: their chain is what its mpv starts with.
  m.mpv.set("glsl-shaders", "C:/shaders/Anime4K_Restore.glsl");
  m.noteSmartPictureChain(false);
  await m.resetSmartPictureProps();
  assert.equal(m.mpv.get("glsl-shaders"), "C:/shaders/Anime4K_Restore.glsl");
  assert.equal(m.writes.filter(([name]) => name === "glsl-shaders").length, 1);
});

test("a view that closes while mpv is still being asked leaves nothing of Smart behind", async () => {
  const m = mpvAndModule(OWN);
  m.holdReads();
  const applying = m.applySmartPictureProps(FILM);
  const closing = m.resetSmartPictureProps();
  m.release();
  await Promise.all([applying, closing]);
  assert.deepEqual(m.now(), OWN);
  assert.deepEqual(m.writes, [], "the answer came for a view that is gone: nothing is written");
});

test("work queued for a view that has closed is dropped, the next view's is done", async () => {
  const m = mpvAndModule(OWN);
  m.holdReads();
  const first = m.applySmartPictureProps(ANIME);
  const queued = m.applySmartPictureProps(FILM);
  const closing = m.resetSmartPictureProps();
  const next = m.applySmartPictureProps({ dscale: "spline64" });
  m.release();
  await Promise.all([first, queued, closing, next]);
  assert.deepEqual(m.now(), { ...OWN, dscale: "spline64" });
});

test("a value mpv cannot tell is not replaced: there would be nothing to give back", async () => {
  const m = mpvAndModule({ scale: "lanczos" });
  await m.applySmartPictureProps({ scale: "spline64", "dither-depth": "auto" });
  assert.deepEqual(m.now(), { scale: "spline64" });
  await m.applySmartPictureProps({});
  assert.deepEqual(m.now(), { scale: "lanczos" });
});

test("the same values are written again when asked: mpv may have been started anew", async () => {
  const m = mpvAndModule(OWN);
  await m.applySmartPictureProps(FILM);
  // A new mpv inside the same view comes up with its own values.
  for (const [name, value] of Object.entries(OWN)) m.mpv.set(name, value);
  await m.applySmartPictureProps(FILM);
  assert.deepEqual(m.now(), { ...OWN, ...FILM });
});
