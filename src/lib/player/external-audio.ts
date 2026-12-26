import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";

/**
 * "Add audio" for the player's audio menu: attach another release's audio track after Harbor
 * checks it belongs to this film and re-times it, and save any audio track to the Downloads
 * folder. The work runs in Rust (`external_audio.rs`), which always reads the film from the
 * player itself. Jobs live in the main window; the native overlay menu shows the same job
 * through its state and sends its buttons back as {@link ExternalAudioAction}s.
 */

export type AudioStreamInfo = {
  ordinal: number;
  codec: string;
  channels: number;
  sampleRate: number;
  language: string | null;
  title: string | null;
  default: boolean;
};

export type AudioFileInfo = {
  durationSec: number;
  streams: AudioStreamInfo[];
  guessedLanguage: string | null;
};

export type SyncResult = {
  jobId: string;
  verdict: "match" | "partial" | "mismatch";
  source: string;
  outputPath: string | null;
  /** For audio that does not match: the chosen stream on its own, for "Add it anyway". */
  unsyncedPath: string | null;
  offsetSec: number;
  speed: number;
  segments: number;
  matched: number;
  windows: number;
  confidence: number;
  verifyWindows: number;
  verifyMedianMs: number;
  verifyP95Ms: number;
  corrected: boolean;
  cached: boolean;
  /**
   * A streamed film's scene cut that could not be narrowed down, or a stretch the dub maps
   * differently that never got its own segment, so the cuts are placed approximately.
   */
  cutsUnverified: boolean;
};

export type SyncStage = "prepare" | "decode" | "analyze" | "render" | "verify" | "refine" | "done";

export type ExternalAudioJob =
  | { kind: "idle" }
  | { kind: "probing"; path: string }
  | { kind: "choose"; path: string; info: AudioFileInfo }
  | { kind: "syncing"; jobId: string; path: string; stage: SyncStage; progress: number }
  | { kind: "done"; path: string; result: SyncResult }
  | {
      kind: "mismatch";
      path: string;
      result: SyncResult;
      language: string | null;
    }
  | { kind: "exporting"; jobId: string; trackId: string; progress: number }
  | { kind: "exported"; trackId: string; dest: string }
  | { kind: "error"; message: string };

/** What the audio menu asks for, from the player window or from the overlay menu. */
export type ExternalAudioAction =
  | { type: "pick"; path: string }
  | { type: "choose"; ordinal: number }
  | { type: "export"; trackId: string }
  | { type: "remove"; trackId: string }
  | { type: "attach-anyway" }
  | { type: "reveal" }
  | { type: "cancel" }
  | { type: "dismiss" };

export const AUDIO_FILE_EXTENSIONS = [
  "mka",
  "mkv",
  "mp4",
  "m4a",
  "m4v",
  "aac",
  "ac3",
  "eac3",
  "ec3",
  "dts",
  "thd",
  "flac",
  "mp3",
  "opus",
  "ogg",
  "wav",
  "avi",
  "mov",
  "ts",
  "webm",
  "wma",
];

let job: ExternalAudioJob = { kind: "idle" };
const listeners = new Set<() => void>();
/** Bumped when the film changes, so a job started on the last one cannot report on this one. */
let generation = 0;

function set(next: ExternalAudioJob) {
  job = next;
  for (const fn of listeners) fn();
}

/** `set`, unless the film changed since the job that calls it started. */
function setFor(started: number, next: ExternalAudioJob) {
  if (started === generation) set(next);
}

export function getExternalAudioJob(): ExternalAudioJob {
  return job;
}

export function useExternalAudioJob(): ExternalAudioJob {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getExternalAudioJob,
    getExternalAudioJob,
  );
}

export function isExternalAudioBusy(state: ExternalAudioJob = job): boolean {
  return state.kind === "syncing" || state.kind === "exporting" || state.kind === "probing";
}

let progressListening = false;

/** The menu shows whole percents; a report that does not change one re-renders nothing. */
function shownPercent(progress: number): number {
  return Math.round(progress * 100);
}

/** Started by the first job: the module also loads in windows that never run one. */
function listenForProgress() {
  if (progressListening || !isTauri()) return;
  progressListening = true;
  void listen<{ jobId: string; stage: SyncStage | "export"; progress: number }>(
    "external-audio://progress",
    (e) => {
      const p = e.payload;
      if (job.kind === "syncing" && job.jobId === p.jobId && p.stage !== "export") {
        // Progress only moves forward: parallel decoders report out of order.
        const progress = Math.max(job.progress, p.progress);
        if (p.stage !== job.stage || shownPercent(progress) !== shownPercent(job.progress)) {
          set({ ...job, stage: p.stage, progress });
        }
      } else if (job.kind === "exporting" && job.jobId === p.jobId) {
        const progress = Math.max(job.progress, p.progress);
        if (shownPercent(progress) !== shownPercent(job.progress)) set({ ...job, progress });
      }
    },
  ).catch(() => {
    progressListening = false;
  });
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function fileStem(path: string): string {
  return fileName(path).replace(/\.[^.]+$/, "");
}

/** Opens the system file picker for an audio file; works in the player and the overlay window. */
export async function chooseAudioFile(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Audio", extensions: AUDIO_FILE_EXTENSIONS }],
    });
    return typeof picked === "string" ? picked : null;
  } catch {
    return null;
  }
}

function newJobId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The user cancelled: Rust reports it as the word "cancelled". */
function wasCancelled(error: unknown): boolean {
  return String(error).includes("cancelled");
}

/**
 * Lets Rust delete the stream it kept apart for "Add it anyway" once that offer is gone. An
 * attached stream is in use by the player and Rust keeps it.
 */
function discardKeptStream() {
  if (job.kind === "mismatch" && job.result.unsyncedPath) {
    void invoke("external_audio_discard", { jobId: job.result.jobId }).catch(() => {});
  }
}

/** Step 1: read the chosen file. One with several audio tracks asks which one before syncing. */
async function pick(path: string) {
  const started = generation;
  discardKeptStream();
  set({ kind: "probing", path });
  try {
    if (path.startsWith("content://")) {
      await invoke("play", {
        request: { action: "audio-add", value: path, select: true, title: fileName(path) },
      });
      setFor(started, { kind: "idle" });
      return;
    }
    const info = await invoke<AudioFileInfo>("external_audio_probe", { path });
    if (started !== generation) return;
    if (info.streams.length > 1) {
      set({ kind: "choose", path, info });
      return;
    }
    await sync(path, info.streams[0]?.ordinal ?? 0, info);
  } catch (error) {
    setFor(started, { kind: "error", message: String(error) });
  }
}

function streamLanguage(info: AudioFileInfo | null, ordinal: number): string | null {
  return (
    info?.streams.find((s) => s.ordinal === ordinal)?.language ?? info?.guessedLanguage ?? null
  );
}

/** Step 2: Rust checks the audio belongs to this film, re-times it, and it is attached. */
async function sync(path: string, ordinal: number, info: AudioFileInfo | null) {
  const started = generation;
  const jobId = newJobId("sync");
  set({ kind: "syncing", jobId, path, stage: "prepare", progress: 0 });
  try {
    const result = await invoke<SyncResult>("external_audio_sync", {
      request: { jobId, path, ordinal },
    });
    if (started !== generation) return;
    const language = streamLanguage(info, ordinal);
    if (result.verdict === "mismatch" || !result.outputPath) {
      set({ kind: "mismatch", path, result, language });
      return;
    }
    // Rust refuses the attach when another film started while this one was being synced.
    await attach(result.outputPath, `${fileStem(path)} · ${t("Synced")}`, language, result.source);
    setFor(started, { kind: "done", path, result });
  } catch (error) {
    setFor(
      started,
      wasCancelled(error) ? { kind: "idle" } : { kind: "error", message: String(error) },
    );
  }
}

async function attach(path: string, title: string, language: string | null, source: string) {
  await invoke("external_audio_attach", { request: { path, title, language, source } });
}

/**
 * Adds the chosen audio unchanged, for audio the check could not match. Rust kept that stream on
 * its own: the original file would add every audio stream in it and play the first.
 */
async function attachAnyway() {
  if (job.kind !== "mismatch") return;
  const started = generation;
  const { path, language, result } = job;
  try {
    await attach(result.unsyncedPath ?? path, fileStem(path), language, result.source);
    setFor(started, { kind: "idle" });
  } catch (error) {
    setFor(started, { kind: "error", message: String(error) });
  }
}

/** Saves one audio track of the film, whole and unchanged, into the Downloads folder. */
async function exportTrack(trackId: string) {
  const id = Number(trackId);
  if (!Number.isInteger(id)) return;
  const started = generation;
  const jobId = newJobId("export");
  set({ kind: "exporting", jobId, trackId, progress: 0 });
  try {
    const dest = await invoke<string>("audio_track_export", { request: { jobId, trackId: id } });
    setFor(started, { kind: "exported", trackId, dest });
  } catch (error) {
    setFor(
      started,
      wasCancelled(error) ? { kind: "idle" } : { kind: "error", message: String(error) },
    );
  }
}

async function reveal() {
  if (job.kind !== "exported") return;
  try {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(job.dest);
  } catch {
    // The file is saved either way; the folder simply did not open.
  }
}

/** Runs one audio-menu action. Called in the player window only. */
export function runExternalAudioAction(action: ExternalAudioAction): void {
  if (!isTauri()) return;
  listenForProgress();
  switch (action.type) {
    case "pick":
      if (!isExternalAudioBusy()) void pick(action.path);
      return;
    case "choose":
      if (job.kind === "choose") void sync(job.path, action.ordinal, job.info);
      return;
    case "export":
      if (!isExternalAudioBusy()) void exportTrack(action.trackId);
      return;
    case "remove": {
      const id = Number(action.trackId);
      if (Number.isInteger(id)) {
        void invoke("external_audio_remove", { trackId: id }).catch((error: unknown) => {
          // A running sync or save keeps its card and its Cancel button: it is still running.
          if (!isExternalAudioBusy()) set({ kind: "error", message: String(error) });
        });
      }
      return;
    }
    case "attach-anyway":
      void attachAnyway();
      return;
    case "reveal":
      void reveal();
      return;
    case "cancel":
      if (job.kind === "syncing" || job.kind === "exporting") {
        void invoke("external_audio_cancel", { jobId: job.jobId }).catch(() => {});
      }
      return;
    case "dismiss":
      if (!isExternalAudioBusy()) {
        discardKeptStream();
        set({ kind: "idle" });
      }
      return;
  }
}

/**
 * A job belongs to the film it started on: when another film starts, or the player closes, a
 * running sync or save is cancelled and whatever the last job reported is cleared.
 */
export function resetExternalAudio(): void {
  generation += 1;
  if (isTauri()) {
    if (job.kind === "syncing" || job.kind === "exporting") {
      void invoke("external_audio_cancel", { jobId: job.jobId }).catch(() => {});
    }
    discardKeptStream();
  }
  if (job.kind !== "idle") set({ kind: "idle" });
}

/** Test hook: puts the store in a known state. */
export function __setExternalAudioJobForTest(next: ExternalAudioJob) {
  set(next);
}
