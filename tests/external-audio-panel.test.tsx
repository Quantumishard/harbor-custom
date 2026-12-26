import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { AudioMenuBody } from "../src/components/player/audio-menu";
import {
  AddAudioButton,
  ExternalAudioStatus,
  TrackActions,
  externalAudioErrorText,
} from "../src/components/player/external-audio-panel";
import type { TrackInfo } from "../src/lib/player/bridge";
import {
  __setExternalAudioJobForTest,
  getExternalAudioJob,
  resetExternalAudio,
  runExternalAudioAction,
  type ExternalAudioJob,
  type SyncResult,
} from "../src/lib/player/external-audio";

const noop = () => {};

function audioTrack(extra: Partial<TrackInfo> = {}): TrackInfo {
  return { id: "2", label: "Arabic", kind: "audio", selected: false, lang: "ar", ...extra };
}

function result(extra: Partial<SyncResult> = {}): SyncResult {
  return {
    jobId: "sync-1",
    verdict: "match",
    source: "C:/films/film.mkv",
    outputPath: "C:/temp/harbor-synced-audio/abc.mka",
    unsyncedPath: null,
    offsetSec: 10.464,
    speed: 1,
    segments: 2,
    matched: 376,
    windows: 427,
    confidence: 0.88,
    verifyWindows: 53,
    verifyMedianMs: -0.15,
    verifyP95Ms: 0.21,
    corrected: true,
    cached: false,
    cutsUnverified: false,
    ...extra,
  };
}

function render(node: React.ReactElement): Document {
  return new JSDOM(renderToStaticMarkup(node)).window.document;
}

function actionsOf(track: TrackInfo, job: ExternalAudioJob, selected = false): Document {
  return render(<TrackActions track={track} selected={selected} job={job} onAction={noop} />);
}

function buttonsByLabel(doc: Document): Map<string, HTMLButtonElement> {
  return new Map(
    [...doc.querySelectorAll("button")].map((b) => [b.getAttribute("aria-label") ?? "", b]),
  );
}

test("the audio menu says up front that added audio syncs itself", () => {
  const menu = (engine: "mpv" | "html5") =>
    render(
      <AudioMenuBody
        tracks={[audioTrack({ selected: true }), audioTrack({ id: "3", lang: "en" })]}
        selectedId="2"
        delaySec={0}
        engine={engine}
        onSelect={noop}
        onDelay={noop}
        externalJob={{ kind: "idle" }}
        onExternal={noop}
        onClose={noop}
      />,
    );
  const header = menu("mpv").querySelector("header")?.textContent ?? "";
  assert.match(header, /Auto-Sync/);
  assert.match(header, /Audio you add is synced to this film automatically\./);
  // The browser engine can neither add nor save audio, so it promises neither.
  assert.doesNotMatch(menu("html5").body.textContent ?? "", /Auto-Sync|Add audio from your files/);
});

test("a new film cancels the last film's job and clears what it reported", () => {
  for (const stale of [
    { kind: "done", path: "C:/dub.mka", result: result() },
    {
      kind: "mismatch",
      path: "C:/dub.mka",
      result: result({ verdict: "mismatch" }),
      language: null,
    },
    { kind: "syncing", jobId: "s", path: "C:/dub.mka", stage: "render", progress: 0.4 },
    { kind: "exported", trackId: "2", dest: "C:/Downloads/x.mka" },
  ] satisfies ExternalAudioJob[]) {
    __setExternalAudioJobForTest(stale);
    resetExternalAudio();
    assert.deepEqual(getExternalAudioJob(), { kind: "idle" });
  }
});

test("declining audio from another film lets go of the stream kept for it", () => {
  const calls: Array<[string, unknown]> = [];
  Object.defineProperty(globalThis, "isTauri", { configurable: true, value: true });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      __TAURI_INTERNALS__: {
        invoke: async (command: string, args: unknown) => {
          calls.push([command, args]);
        },
        transformCallback: () => 0,
      },
    },
  });
  const mismatch = (unsyncedPath: string | null): ExternalAudioJob => ({
    kind: "mismatch",
    path: "C:/Downloads/two tracks.mkv",
    result: result({ jobId: "sync-9", verdict: "mismatch", outputPath: null, unsyncedPath }),
    language: null,
  });
  try {
    __setExternalAudioJobForTest(mismatch("C:/temp/abc.unsynced.mka"));
    runExternalAudioAction({ type: "dismiss" });
    assert.deepEqual(getExternalAudioJob(), { kind: "idle" });
    __setExternalAudioJobForTest(mismatch("C:/temp/abc.unsynced.mka"));
    resetExternalAudio();
    // A file with one audio stream kept nothing apart.
    __setExternalAudioJobForTest(mismatch(null));
    runExternalAudioAction({ type: "dismiss" });
    assert.deepEqual(
      calls.filter(([command]) => command === "external_audio_discard"),
      [
        ["external_audio_discard", { jobId: "sync-9" }],
        ["external_audio_discard", { jobId: "sync-9" }],
      ],
    );
  } finally {
    delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { isTauri?: unknown }).isTauri;
  }
});

test("a removal that fails leaves a running sync on screen", async () => {
  Object.defineProperty(globalThis, "isTauri", { configurable: true, value: true });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (command === "external_audio_remove") throw "Only added audio can be removed";
        },
        transformCallback: () => 0,
      },
    },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const syncing: ExternalAudioJob = {
    kind: "syncing",
    jobId: "sync-3",
    path: "C:/Downloads/dub.m4a",
    stage: "analyze",
    progress: 0.4,
  };
  try {
    __setExternalAudioJobForTest(syncing);
    runExternalAudioAction({ type: "remove", trackId: "5" });
    await settle();
    // The sync still runs: its progress and Cancel button stay.
    assert.deepEqual(getExternalAudioJob(), syncing);
    __setExternalAudioJobForTest({ kind: "idle" });
    runExternalAudioAction({ type: "remove", trackId: "5" });
    await settle();
    assert.equal(getExternalAudioJob().kind, "error");
  } finally {
    __setExternalAudioJobForTest({ kind: "idle" });
    delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { isTauri?: unknown }).isTauri;
  }
});

test("every track can be saved, and only added tracks can be removed", () => {
  const own = buttonsByLabel(actionsOf(audioTrack(), { kind: "idle" }));
  assert.ok(own.has("Save to Downloads"));
  assert.ok(!own.has("Remove added audio"));
  const added = buttonsByLabel(actionsOf(audioTrack({ external: true }), { kind: "idle" }));
  assert.ok(added.has("Save to Downloads"));
  assert.ok(added.has("Remove added audio"));
});

test("track buttons stay out of the way until the row is selected, hovered or focused", () => {
  const wrapper = (doc: Document) => doc.body.firstElementChild?.className ?? "";
  const quiet = wrapper(actionsOf(audioTrack(), { kind: "idle" }));
  assert.match(quiet, /opacity-0/);
  // Keyboard, remote and gamepad focus reveal them exactly as the pointer does.
  assert.match(quiet, /group-hover\/track:opacity-100/);
  assert.match(quiet, /group-focus-within\/track:opacity-100/);
  assert.match(wrapper(actionsOf(audioTrack(), { kind: "idle" }, true)), /opacity-100/);
  assert.doesNotMatch(wrapper(actionsOf(audioTrack(), { kind: "idle" }, true)), /opacity-0/);
});

test("the track being saved shows its progress in place of its save button", () => {
  const saving: ExternalAudioJob = {
    kind: "exporting",
    jobId: "export-1",
    trackId: "2",
    progress: 0.4,
  };
  const doc = actionsOf(audioTrack(), saving);
  assert.equal(
    doc.querySelector('[role="status"]')?.getAttribute("aria-label"),
    "Saving to Downloads…",
  );
  assert.match(doc.querySelector('[role="status"]')?.getAttribute("title") ?? "", /40%/);
  assert.ok(!buttonsByLabel(doc).has("Save to Downloads"));
  assert.doesNotMatch(doc.body.firstElementChild?.className ?? "", /opacity-0/);
  // Another track waits: one save at a time.
  const other = buttonsByLabel(actionsOf(audioTrack({ id: "3" }), saving));
  assert.equal(other.get("Save to Downloads")?.disabled, true);
  // When it is done, the same row says so.
  const done = actionsOf(audioTrack(), {
    kind: "exported",
    trackId: "2",
    dest: "C:/Downloads/x.mka",
  });
  assert.equal(
    done.querySelector('[role="status"]')?.getAttribute("aria-label"),
    "Saved to Downloads",
  );
});

test("adding audio is offered until a job is running", () => {
  const idle = render(<AddAudioButton job={{ kind: "idle" }} onAction={noop} />);
  assert.equal(idle.querySelector("button")?.disabled, false);
  assert.match(idle.body.textContent ?? "", /Add audio from your files/);
  const busy = render(
    <AddAudioButton
      job={{ kind: "syncing", jobId: "s", path: "C:/dub.mka", stage: "analyze", progress: 0.5 }}
      onAction={noop}
    />,
  );
  assert.equal(busy.querySelector("button")?.disabled, true);
});

test("a dub of another film asks before it is added", () => {
  const doc = render(
    <ExternalAudioStatus
      job={{
        kind: "mismatch",
        path: "C:/Downloads/Another film [Arabic].mka",
        result: result({ verdict: "mismatch", outputPath: null }),
        language: "ar",
      }}
      onAction={noop}
    />,
  );
  assert.equal(doc.querySelector('[role="alert"]') !== null, true);
  const text = doc.body.textContent ?? "";
  assert.match(text, /This audio isn't from this film/);
  assert.match(text, /Another film \[Arabic\]\.mka/);
  const labels = [...doc.querySelectorAll("button")].map((b) => b.textContent);
  assert.deepEqual(labels, ["Add it anyway", "Don't add it"]);
});

test("a synced dub reports how exactly it was placed", () => {
  const job = (extra: Partial<SyncResult>): ExternalAudioJob => ({
    kind: "done",
    path: "C:/Downloads/dub.mka",
    result: result(extra),
  });
  const text = (j: ExternalAudioJob) =>
    render(<ExternalAudioStatus job={j} onAction={noop} />).body.textContent ?? "";
  assert.match(text(job({})), /Accurate to under 1 ms/);
  assert.match(text(job({})), /Shifted \+10\.46 s/);
  assert.match(text(job({})), /Scene cuts matched/);
  assert.match(text(job({ verifyP95Ms: 2.6, segments: 1 })), /Accurate to 3 ms/);
  assert.doesNotMatch(text(job({ segments: 1 })), /Scene cuts matched/);
  // A streamed film's cut that could not be narrowed down says so instead.
  assert.match(text(job({ cutsUnverified: true })), /Scene cuts placed approximately/);
  assert.doesNotMatch(text(job({ cutsUnverified: true })), /Scene cuts matched/);
  // So does a stretch that never got a segment of its own, leaving the film in one piece.
  assert.match(text(job({ cutsUnverified: true, segments: 1 })), /Scene cuts placed approximately/);
  assert.match(text(job({ verifyWindows: 0 })), /Timing not verified/);
  assert.match(text(job({ speed: 25 / 23.976 })), /Speed corrected/);
  assert.match(text(job({ verdict: "partial" })), /Matches parts of this film/);
});

test("syncing lists its steps and names the file", () => {
  const doc = render(
    <ExternalAudioStatus
      job={{
        kind: "syncing",
        jobId: "s",
        path: "C:/dub/Arabic 720p.m4a",
        stage: "render",
        progress: 0.72,
      }}
      onAction={noop}
    />,
  );
  const text = doc.body.textContent ?? "";
  assert.match(text, /Arabic 720p\.m4a/);
  assert.match(text, /72%/);
  assert.equal(doc.querySelectorAll("li").length, 4);
});

test("Rust's errors are translated and keep FFmpeg's own detail", () => {
  const tr = (key: string) => `«${key}»`;
  assert.equal(
    externalAudioErrorText("Could not write the synced audio: No space left on device", tr),
    "«Could not write the synced audio»: No space left on device",
  );
  assert.equal(externalAudioErrorText("Error: File not found", tr), "«File not found»");
  assert.equal(
    externalAudioErrorText("something unexpected", tr),
    "«Something went wrong with this audio.»",
  );
});

test("every message the Rust side can send has a translation entry", () => {
  const rust = readFileSync(new URL("../src-tauri/src/external_audio.rs", import.meta.url), "utf8");
  const panel = readFileSync(
    new URL("../src/components/player/external-audio-panel.tsx", import.meta.url),
    "utf8",
  );
  const sent = new Set<string>();
  for (const m of rust.matchAll(/(?:Err|ok_or|ok_or_else|map_err)\(\|?_?\|?\s*"([^"]+)"/g)) {
    sent.add(m[1]);
  }
  for (const m of rust.matchAll(/format!\("([^"{]+): \{/g)) sent.add(m[1]);
  for (const m of rust.matchAll(/pub const FILM_CHANGED: &str = "([^"]+)"/g)) sent.add(m[1]);
  assert.ok(sent.size > 15, `found only ${sent.size} messages`);
  for (const message of sent) {
    // A cancel is not an error, and a crashed task falls back to the generic sentence.
    if (message === "cancelled" || message.endsWith(" task")) continue;
    // The formatter may break a long entry after its opening bracket.
    const entry = panel.split(JSON.stringify(message)).slice(0, -1);
    assert.ok(
      entry.some((before) => /\[\s*$/.test(before)),
      `no translation entry for "${message}"`,
    );
  }
});
