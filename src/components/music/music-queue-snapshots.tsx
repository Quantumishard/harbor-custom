import { usePlaylistAutoplay, setPlaylistAutoplayEnabled } from "@/lib/music/playlist-autoplay";
import { useEffect, useId, useRef, useState } from "react";
import { ListMusic, Save, Trash2, Play, X, LoaderCircle } from "lucide-react";
import { Poster } from "@/components/poster";
import { ModalShell, useModalExit } from "@/components/modal-shell";
import { useT } from "@/lib/i18n";
import { confirmAction } from "@/lib/confirm-action";
import { activeProfileId } from "@/lib/active-profile-id";
import { captureQueueSnapshot, restoreQueueSnapshot } from "@/lib/music/player";
import { useMusicPlayback } from "@/lib/music/use-music-playback";
import {
  listQueueSnapshots,
  putQueueSnapshot,
  deleteQueueSnapshot,
  type QueueSnapshot,
} from "@/lib/music/queue-snapshots";
export function MusicQueueSessionActions() {
  const t = useT();
  const autoplay = usePlaylistAutoplay();
  return (
    <div className="music-queue-session-actions">
      <MusicQueueSnapshotsButton compact />
      <label className="music-queue-autoplay">
        <input
          type="checkbox"
          checked={autoplay}
          onChange={(e) => setPlaylistAutoplayEnabled(e.target.checked)}
        />
        {t("music.autoplay.similar")}
      </label>
    </div>
  );
}
export function MusicQueueSnapshotsButton({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={compact ? "music-queue-snapshot-action" : "music-library-button"}
        onClick={() => setOpen(true)}
      >
        <ListMusic size={17} />
        {t("music.snapshots.title")}
      </button>
      {open && <QueueSnapshotsDialog onClose={() => setOpen(false)} />}
    </>
  );
}
function QueueSnapshotsDialog({ onClose }: { onClose: () => void }) {
  const t = useT(),
    id = useId(),
    profile = activeProfileId(),
    player = useMusicPlayback();
  const { closing, close } = useModalExit(onClose);
  const [rows, setRows] = useState<QueueSnapshot[]>([]),
    [name, setName] = useState(""),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    let alive = true;
    setBusy(true);
    setError(false);
    void listQueueSnapshots(profile)
      .then(
        (v) => {
          if (alive) setRows(v);
        },
        () => {
          if (alive) setError(true);
        },
      )
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [profile]);
  const run = async (fn: () => Promise<void>) => {
    if (busy || closing || profile !== activeProfileId()) return;
    setBusy(true);
    setError(false);
    try {
      await fn();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    void run(async () => {
      const snapshot = captureQueueSnapshot(name);
      if (snapshot.profile !== profile) throw Error("Profile changed");
      await putQueueSnapshot(snapshot);
      setRows(await listQueueSnapshots(profile));
      setName("");
    });
  const restore = (row: QueueSnapshot) =>
    void run(async () => {
      if (
        player.current &&
        !(await confirmAction({
          title: t("music.snapshots.restore"),
          message: t("music.snapshots.restoreConfirm"),
          confirmLabel: t("music.snapshots.restore"),
        }))
      )
        return;
      await restoreQueueSnapshot(row);
      close();
    });
  const remove = (row: QueueSnapshot) =>
    void run(async () => {
      if (
        !(await confirmAction({
          title: t("music.snapshots.delete"),
          message: t("music.snapshots.deleteConfirm"),
          confirmLabel: t("music.snapshots.delete"),
        }))
      )
        return;
      await deleteQueueSnapshot(profile, row.id);
      setRows(await listQueueSnapshots(profile));
    });
  return (
    <ModalShell closing={closing} onDismiss={close} width={660} labelledBy={id}>
      <div className="flex min-h-0 flex-col text-ink">
        <header className="flex items-start gap-4 border-b border-edge-soft px-6 py-5">
          <div className="grid size-11 shrink-0 place-items-center rounded-md bg-raised text-ink">
            <ListMusic size={23} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id={id} className="text-[19px] font-semibold">
              {t("music.snapshots.title")}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
              {t("music.snapshots.hint")}
            </p>
          </div>
          <button
            type="button"
            className="music-playlist-picker-close"
            aria-label={t("common.close")}
            onClick={close}
          >
            <X size={19} />
          </button>
        </header>
        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 py-5">
          {player.current && (
            <div className="flex flex-col gap-3 rounded-md bg-elevated p-4">
              <div className="flex items-center gap-3">
                <div className="w-12 shrink-0">
                  <Poster src={player.current.artwork} seed={player.current.id} ratio="square" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                    {t("music.snapshots.current")}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-semibold">{player.current.title}</p>
                  <p className="truncate text-xs text-ink-muted">
                    {player.current.artist} ·{" "}
                    {t("music.snapshots.trackCount", { count: player.queue.length })}
                  </p>
                </div>
              </div>
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                <input
                  ref={inputRef}
                  className="min-w-[140px] flex-1 rounded-md bg-surface px-3 py-2.5 text-[13px] text-ink outline-none ring-1 ring-edge-soft placeholder:text-ink-subtle focus:ring-ink-muted"
                  aria-label={t("music.snapshots.name")}
                  placeholder={t("music.snapshots.name")}
                  value={name}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-ink px-4 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
                  type="submit"
                  disabled={busy || !name.trim() || player.queueIndex < 0}
                >
                  <Save size={15} />
                  {t("music.snapshots.save")}
                </button>
              </form>
            </div>
          )}
          {error && (
            <p role="alert" className="text-[13px] text-danger">
              {t("music.snapshots.error")}
            </p>
          )}
          <section aria-busy={busy}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13px] font-semibold">{t("music.snapshots.title")}</h3>
              <span className="text-xs tabular-nums text-ink-subtle">{rows.length}</span>
            </div>
            {busy && !rows.length ? (
              <div
                className="flex items-center justify-center gap-2 py-10 text-sm text-ink-muted"
                role="status"
              >
                <LoaderCircle size={17} className="animate-spin motion-reduce:animate-none" />
                {t("music.loading")}
              </div>
            ) : !rows.length ? (
              <div className="grid justify-items-center gap-3 rounded-md border border-dashed border-edge-soft px-4 py-9 text-center">
                <div className="grid size-12 place-items-center rounded-full bg-raised text-ink-muted">
                  <ListMusic size={22} />
                </div>
                <p className="text-sm text-ink-muted">{t("music.snapshots.empty")}</p>
              </div>
            ) : (
              <ul className="divide-y divide-edge-soft">
                {rows.map((row) => {
                  const track = row.queue[row.index];
                  const at = Math.floor(Math.max(0, row.position));
                  const position = `${Math.floor(at / 60)}:${String(at % 60).padStart(2, "0")}`;
                  return (
                    <li
                      key={row.id}
                      className="group flex items-center gap-3 rounded-md px-2 py-3 transition-colors hover:bg-elevated"
                    >
                      <div className="w-12 shrink-0">
                        <Poster src={track.artwork} seed={track.id} ratio="square" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold">{row.name}</p>
                        <p className="truncate text-xs text-ink-muted">
                          {track.title} · {track.artist}
                        </p>
                        <p className="mt-1 truncate text-[11px] tabular-nums text-ink-subtle">
                          {row.index + 1}/{row.queue.length} · {position} ·{" "}
                          {new Date(row.savedAt).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-md bg-raised px-3 py-2 text-xs font-medium hover:bg-surface disabled:opacity-50"
                        disabled={busy}
                        onClick={() => restore(row)}
                      >
                        <Play size={14} fill="currentColor" />
                        {t("music.snapshots.restore")}
                      </button>
                      <button
                        type="button"
                        className="grid size-9 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-raised hover:text-danger disabled:opacity-50"
                        disabled={busy}
                        aria-label={t("music.snapshots.delete")}
                        onClick={() => remove(row)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </ModalShell>
  );
}
