import {
  ArrowDownToLine,
  AudioLines,
  CircleCheck,
  CircleX,
  FileAudio,
  FolderOpen,
  Gauge,
  Loader2,
  Plus,
  Scissors,
  ShieldCheck,
  Sparkle,
  Timer,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { Flag } from "@/components/flag";
import { useT } from "@/lib/i18n";
import type { TrackInfo } from "@/lib/player/bridge";
import {
  chooseAudioFile,
  isExternalAudioBusy,
  type ExternalAudioAction,
  type ExternalAudioJob,
  type SyncResult,
  type SyncStage,
} from "@/lib/player/external-audio";
import { languageName } from "@/lib/subtitles/language";

type Translate = ReturnType<typeof useT>;
type OnAction = (action: ExternalAudioAction) => void;

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function percent(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 100);
}

/** A small ring that fills as a save runs, in place of the save button. */
function ProgressRing({ value }: { value: number }) {
  const radius = 7;
  const length = 2 * Math.PI * radius;
  const shown = Math.max(0.04, Math.min(1, value));
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" className="-rotate-90" aria-hidden>
      <circle cx="10" cy="10" r={radius} fill="none" strokeWidth="2.2" className="stroke-raised" />
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - shown)}
        className="stroke-accent transition-[stroke-dashoffset] duration-300 ease-out"
      />
    </svg>
  );
}

/**
 * Save and remove buttons beside one audio track. They show on the selected track, on hover, on
 * keyboard or remote focus anywhere in the row, and on the track whose save is running or done.
 */
export function TrackActions({
  track,
  selected,
  job,
  onAction,
}: {
  track: TrackInfo;
  selected: boolean;
  job: ExternalAudioJob;
  onAction: OnAction;
}) {
  const tr = useT();
  const busy = isExternalAudioBusy(job);
  const saving = job.kind === "exporting" && job.trackId === track.id ? job.progress : null;
  const saved = job.kind === "exported" && job.trackId === track.id;
  const pinned = selected || saving !== null || saved;
  const icon =
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-raised hover:text-ink focus-visible:bg-raised focus-visible:text-ink disabled:pointer-events-none disabled:opacity-35";
  return (
    <div
      className={`flex shrink-0 items-center gap-0.5 self-center pe-1 transition-opacity duration-150 ${
        pinned
          ? "opacity-100"
          : "opacity-0 group-hover/track:opacity-100 group-focus-within/track:opacity-100"
      }`}
    >
      {saving !== null ? (
        <span
          role="status"
          title={`${tr("Saving to Downloads…")} ${percent(saving)}%`}
          aria-label={tr("Saving to Downloads…")}
          className="flex h-8 w-8 items-center justify-center"
        >
          <ProgressRing value={saving} />
        </span>
      ) : saved ? (
        <span
          role="status"
          title={tr("Saved to Downloads")}
          aria-label={tr("Saved to Downloads")}
          className="flex h-8 w-8 items-center justify-center text-success animate-[harbor-fade-in_180ms_ease-out]"
        >
          <CircleCheck size={16} strokeWidth={2.2} />
        </span>
      ) : (
        <button
          type="button"
          disabled={busy}
          title={tr("Save to Downloads")}
          aria-label={tr("Save to Downloads")}
          onClick={() => onAction({ type: "export", trackId: track.id })}
          className={icon}
        >
          <ArrowDownToLine size={15} strokeWidth={2.2} />
        </button>
      )}
      {track.external && (
        <button
          type="button"
          disabled={saving !== null}
          title={tr("Remove added audio")}
          aria-label={tr("Remove added audio")}
          onClick={() => onAction({ type: "remove", trackId: track.id })}
          className={`${icon} hover:bg-danger/10 hover:text-danger focus-visible:bg-danger/10 focus-visible:text-danger`}
        >
          <Trash2 size={14} strokeWidth={2.2} />
        </button>
      )}
    </div>
  );
}

/** Marks a track added from the user's files beside its title. */
export function AddedBadge() {
  const tr = useT();
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[5px] bg-accent-soft px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.08em] text-accent">
      <Plus size={8} strokeWidth={3.4} aria-hidden />
      {tr("Added")}
    </span>
  );
}

/** Says as soon as the menu opens that audio added here lines itself up with the film. */
export function AutoSyncNote() {
  const tr = useT();
  return (
    <p className="text-[10.5px] leading-snug text-ink-subtle">
      <Sparkle
        size={10}
        strokeWidth={2.6}
        className="me-1 inline-block -translate-y-px fill-accent/30 text-accent"
        aria-hidden
      />
      <span className="font-semibold text-accent">{tr("Auto-Sync")}</span>
      {" · "}
      {tr("Audio you add is synced to this film automatically.")}
    </p>
  );
}

/** Sound waves with a plus badge: "add audio". */
function AddAudioGlyph() {
  return (
    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-accent transition-transform duration-200 group-hover:scale-105 group-focus-visible:scale-105">
      <AudioLines size={17} strokeWidth={2.1} />
      <span className="absolute -end-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-canvas ring-2 ring-elevated">
        <Plus size={10} strokeWidth={3.2} />
      </span>
    </span>
  );
}

/** The entry point under the track list: pick a file, Harbor does the rest. The note under the
 * menu's title already says the audio is synced, so the button only names the action. */
export function AddAudioButton({ job, onAction }: { job: ExternalAudioJob; onAction: OnAction }) {
  const tr = useT();
  const busy = isExternalAudioBusy(job);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        void chooseAudioFile().then((path) => {
          if (path) onAction({ type: "pick", path });
        })
      }
      className="group mt-2 flex w-full items-center gap-3 rounded-xl border border-dashed border-edge px-3 py-2.5 text-start transition-colors hover:border-accent/70 hover:bg-accent/[0.06] focus-visible:border-accent/70 focus-visible:bg-accent/[0.06] disabled:pointer-events-none disabled:opacity-45"
    >
      <AddAudioGlyph />
      <span className="min-w-0 flex-1 text-[12.5px] font-semibold leading-snug text-ink">
        {tr("Add audio from your files")}
      </span>
    </button>
  );
}

/** The stages Rust reports, grouped into the four steps the menu lists. */
const STEPS: SyncStage[][] = [
  ["prepare", "decode"],
  ["analyze"],
  ["render"],
  ["verify", "refine", "done"],
];

function stepIndex(stage: SyncStage): number {
  return Math.max(
    0,
    STEPS.findIndex((stages) => stages.includes(stage)),
  );
}

/** One translated sentence per step, so the coverage scan sees every literal. */
function stepLabel(index: number, stage: SyncStage, tr: Translate): string {
  if (index === 0) return tr("Reading both audio tracks");
  if (index === 1) return tr("Matching the audio to the film");
  if (index === 2) return tr("Writing the synced audio");
  return stage === "refine" ? tr("Fine-tuning the timing") : tr("Checking the sync");
}

type Tone = "neutral" | "success" | "warning" | "danger";

function Frame({
  tone,
  children,
  role = "status",
}: {
  tone: Tone;
  children: ReactNode;
  role?: "status" | "alert";
}) {
  // Theme tokens only: a fixed amber would vanish on the light themes.
  const tint = {
    neutral: "bg-canvas/30",
    success: "bg-success/[0.07]",
    warning: "bg-accent/[0.07]",
    danger: "bg-danger/10",
  }[tone];
  return (
    <div
      role={role}
      className={`flex flex-col gap-2.5 border-t border-edge-soft px-4 py-3 text-[12px] animate-[harbor-fade-in_180ms_ease-out] ${tint}`}
    >
      {children}
    </div>
  );
}

/** Icon, headline and an optional file name: the top of every status card. */
function Heading({
  icon,
  title,
  detail,
  trailing,
}: {
  icon: ReactNode;
  title: ReactNode;
  detail?: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-px flex shrink-0">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-semibold leading-snug text-ink">{title}</span>
        {detail && (
          <span className="truncate text-[11px] leading-snug text-ink-subtle" title={detail}>
            {baseName(detail)}
          </span>
        )}
      </div>
      {trailing}
    </div>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-raised">
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
        style={{ width: `${Math.max(3, percent(value))}%` }}
      />
    </div>
  );
}

function Button({
  children,
  onClick,
  primary,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${
        primary
          ? "bg-accent text-canvas hover:brightness-110 focus-visible:brightness-110"
          : "bg-raised text-ink-muted hover:bg-elevated hover:text-ink focus-visible:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function Chip({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-raised/80 px-2 py-1 text-[10.5px] font-medium tabular-nums text-ink-muted">
      {icon}
      {children}
    </span>
  );
}

function SyncFacts({ result, tr }: { result: SyncResult; tr: Translate }) {
  const offset = `${result.offsetSec >= 0 ? "+" : "−"}${Math.abs(result.offsetSec).toFixed(2)} s`;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Chip icon={<Timer size={11} strokeWidth={2.3} />}>{tr("Shifted {offset}", { offset })}</Chip>
      {result.verifyWindows > 0 ? (
        <Chip icon={<ShieldCheck size={11} strokeWidth={2.3} className="text-success" />}>
          {result.verifyP95Ms < 1
            ? tr("Accurate to under 1 ms")
            : tr("Accurate to {ms} ms", { ms: Math.round(result.verifyP95Ms) })}
        </Chip>
      ) : (
        <Chip icon={<TriangleAlert size={11} strokeWidth={2.3} className="text-accent" />}>
          {tr("Timing not verified")}
        </Chip>
      )}
      {Math.abs(result.speed - 1) > 0.005 && (
        <Chip icon={<Gauge size={11} strokeWidth={2.3} />}>{tr("Speed corrected")}</Chip>
      )}
      {(result.segments > 1 || result.cutsUnverified) &&
        (result.cutsUnverified ? (
          <Chip icon={<Scissors size={11} strokeWidth={2.3} className="text-accent" />}>
            {tr("Scene cuts placed approximately")}
          </Chip>
        ) : (
          <Chip icon={<Scissors size={11} strokeWidth={2.3} />}>{tr("Scene cuts matched")}</Chip>
        ))}
    </div>
  );
}

function streamLabel(
  stream: { ordinal: number; language: string | null; title: string | null },
  tr: Translate,
) {
  if (stream.title && stream.language) return `${languageName(stream.language)} · ${stream.title}`;
  if (stream.language) return languageName(stream.language);
  return stream.title || tr("Track {number}", { number: stream.ordinal + 1 });
}

function StepMark({ done, active }: { done: boolean; active: boolean }) {
  if (done) return <CircleCheck size={14} strokeWidth={2.3} className="text-success" />;
  if (active) return <Loader2 size={14} strokeWidth={2.3} className="animate-spin text-accent" />;
  return <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-current" />;
}

/** The current add or save job, under the track list. */
export function ExternalAudioStatus({
  job,
  onAction,
}: {
  job: ExternalAudioJob;
  onAction: OnAction;
}) {
  const tr = useT();
  const dismiss = (label = tr("Dismiss")) => (
    <Button onClick={() => onAction({ type: "dismiss" })}>{label}</Button>
  );

  switch (job.kind) {
    case "idle":
      return null;

    case "probing":
      return (
        <Frame tone="neutral">
          <Heading
            icon={<Loader2 size={15} className="animate-spin text-accent" />}
            title={tr("Reading the file…")}
            detail={job.path}
          />
        </Frame>
      );

    case "choose":
      return (
        <Frame tone="neutral">
          <Heading
            icon={<FileAudio size={15} strokeWidth={2.2} className="text-accent" />}
            title={tr("Which audio track from this file?")}
            detail={job.path}
          />
          <div className="flex flex-col gap-1">
            {job.info.streams.map((stream) => {
              const language = stream.language ?? job.info.guessedLanguage;
              return (
                <button
                  key={stream.ordinal}
                  type="button"
                  onClick={() => onAction({ type: "choose", ordinal: stream.ordinal })}
                  className="flex items-center gap-2.5 rounded-lg bg-raised px-2.5 py-2 text-start transition-colors hover:bg-elevated focus-visible:bg-elevated"
                >
                  {language ? (
                    <Flag language={languageName(language)} size="sm" showLabel={false} />
                  ) : (
                    <AudioLines size={14} className="shrink-0 text-ink-subtle" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                    {streamLabel({ ...stream, language }, tr)}
                  </span>
                  <span className="shrink-0 text-[10px] uppercase tracking-[0.08em] text-ink-subtle">
                    {stream.codec} · {stream.channels}ch
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex">{dismiss(tr("Cancel"))}</div>
        </Frame>
      );

    case "syncing": {
      const current = stepIndex(job.stage);
      return (
        <Frame tone="neutral">
          <Heading
            icon={
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <AudioLines size={14} strokeWidth={2.2} className="animate-pulse" />
              </span>
            }
            title={stepLabel(current, job.stage, tr)}
            detail={job.path}
            trailing={
              <span className="mt-px shrink-0 font-mono text-[11px] tabular-nums text-ink-subtle">
                {percent(job.progress)}%
              </span>
            }
          />
          <ProgressBar value={job.progress} />
          <ol className="flex flex-col gap-1.5">
            {STEPS.map((_, index) => {
              const done = index < current;
              const active = index === current;
              return (
                <li
                  key={index}
                  className={`flex items-center gap-2 text-[11.5px] ${
                    done
                      ? "text-ink-muted"
                      : active
                        ? "font-semibold text-ink"
                        : "text-ink-subtle/70"
                  }`}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    <StepMark done={done} active={active} />
                  </span>
                  {stepLabel(index, job.stage, tr)}
                </li>
              );
            })}
          </ol>
          <div className="flex">
            <Button onClick={() => onAction({ type: "cancel" })}>
              <X size={12} strokeWidth={2.4} />
              {tr("Cancel")}
            </Button>
          </div>
        </Frame>
      );
    }

    case "done": {
      const partial = job.result.verdict === "partial";
      return (
        <Frame tone={partial ? "warning" : "success"}>
          <Heading
            icon={
              partial ? (
                <TriangleAlert size={15} className="text-accent" />
              ) : (
                <CircleCheck size={15} className="text-success" />
              )
            }
            title={
              partial
                ? tr("Matches parts of this film. Synced where it matches.")
                : tr("Same film. Audio added and synced.")
            }
            detail={job.path}
          />
          <SyncFacts result={job.result} tr={tr} />
          <div className="flex">{dismiss(tr("Done"))}</div>
        </Frame>
      );
    }

    case "mismatch":
      return (
        <Frame tone="warning" role="alert">
          <Heading
            icon={<TriangleAlert size={15} className="text-accent" />}
            title={tr("This audio isn't from this film")}
            detail={job.path}
          />
          <span className="text-[11px] leading-snug text-ink-muted">
            {tr("Its sound doesn't match what's playing, so it may be another film or episode.")}
          </span>
          <div className="flex flex-wrap gap-1.5">
            <Button primary onClick={() => onAction({ type: "attach-anyway" })}>
              <Plus size={12} strokeWidth={2.6} />
              {tr("Add it anyway")}
            </Button>
            <Button onClick={() => onAction({ type: "dismiss" })}>
              <X size={12} strokeWidth={2.4} />
              {tr("Don't add it")}
            </Button>
          </div>
        </Frame>
      );

    case "exporting":
      return (
        <Frame tone="neutral">
          <Heading
            icon={
              <ArrowDownToLine size={15} strokeWidth={2.2} className="animate-pulse text-accent" />
            }
            title={tr("Saving to Downloads…")}
            trailing={
              <span className="mt-px shrink-0 font-mono text-[11px] tabular-nums text-ink-subtle">
                {percent(job.progress)}%
              </span>
            }
          />
          <ProgressBar value={job.progress} />
          <div className="flex">
            <Button onClick={() => onAction({ type: "cancel" })}>
              <X size={12} strokeWidth={2.4} />
              {tr("Cancel")}
            </Button>
          </div>
        </Frame>
      );

    case "exported":
      return (
        <Frame tone="success">
          <Heading
            icon={<CircleCheck size={15} className="text-success" />}
            title={tr("Saved to Downloads")}
            detail={job.dest}
          />
          <div className="flex flex-wrap gap-1.5">
            <Button primary onClick={() => onAction({ type: "reveal" })}>
              <FolderOpen size={12} strokeWidth={2.3} />
              {tr("Show in folder")}
            </Button>
            {dismiss(tr("Done"))}
          </div>
        </Frame>
      );

    case "error":
      return (
        <Frame tone="danger" role="alert">
          <div className="flex items-start gap-2.5">
            <CircleX size={15} className="mt-px shrink-0 text-danger" />
            <span className="min-w-0 break-words leading-snug text-ink">
              {externalAudioErrorText(job.message, tr)}
            </span>
          </div>
          <div className="flex">{dismiss()}</div>
        </Frame>
      );
  }
}

/**
 * Rust's messages, translated. A message may carry FFmpeg's own detail after a colon; the sentence
 * is translated and the detail kept, so a report still says what FFmpeg saw.
 */
export function externalAudioErrorText(message: string, tr: Translate): string {
  const known: Array<[string, string]> = [
    ["Start the film before adding audio.", tr("Start the film before adding audio.")],
    [
      "Wait until the film has started, then try again.",
      tr("Wait until the film has started, then try again."),
    ],
    [
      "This film has no audio of its own to compare with.",
      tr("This film has no audio of its own to compare with."),
    ],
    [
      "The film changed while the audio was syncing, so it was not added.",
      tr("The film changed while the audio was syncing, so it was not added."),
    ],
    ["Choose a file on this computer", tr("Choose a file on this computer")],
    ["File not found", tr("File not found")],
    ["This file could not be read", tr("This file could not be read")],
    ["This file has no audio", tr("This file has no audio")],
    ["That audio track is not in the file", tr("That audio track is not in the file")],
    [
      "Could not read enough of this film's audio",
      tr("Could not read enough of this film's audio"),
    ],
    ["Could not read this audio track", tr("Could not read this audio track")],
    ["Could not prepare this audio track", tr("Could not prepare this audio track")],
    ["Nothing in this audio matches the film", tr("Nothing in this audio matches the film")],
    ["Could not write the synced audio", tr("Could not write the synced audio")],
    ["FFmpeg was not found", tr("FFmpeg was not found")],
    ["FFmpeg could not start", tr("FFmpeg could not start")],
    ["Only added audio can be removed", tr("Only added audio can be removed")],
    ["That audio track is no longer available", tr("That audio track is no longer available")],
    ["This source cannot be saved", tr("This source cannot be saved")],
    ["The Downloads folder is not available", tr("The Downloads folder is not available")],
    ["Could not save this audio track", tr("Could not save this audio track")],
  ];
  const text = message.replace(/^Error:\s*/, "");
  for (const [english, translated] of known) {
    if (text === english) return translated;
    if (text.startsWith(`${english}:`)) return translated + text.slice(english.length);
  }
  return tr("Something went wrong with this audio.");
}
