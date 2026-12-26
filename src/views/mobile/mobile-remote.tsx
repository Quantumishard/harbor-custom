import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, QrCode, TriangleAlert, WifiOff } from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import type { RemoteCommand, RemotePlayback, RemoteSnapshot } from "@/lib/remote/protocol";
import { useRemoteClient, type RefusedCommand } from "@/lib/remote/use-remote-client";
import { isChapterScopedCommand, readingScope } from "@/lib/remote/manga-devices";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";

type PlayOpts = RemotePlayback & { season?: number; episode?: number };

type MobileRemoteValue = {
  connected: boolean;
  snapshot: RemoteSnapshot;
  playOnHost: (meta: Meta, opts?: PlayOpts) => void;
  openOnHost: (meta: Meta) => void;
  sendCommand: ReturnType<typeof useRemoteClient>["sendCommand"];
  /** Set anew when a command did not work: what was shown as done is not. */
  refused: RefusedCommand | null;
};

const Ctx = createContext<MobileRemoteValue | null>(null);

export function MobileRemoteProvider({
  children,
  target,
}: {
  children: ReactNode;
  target?: { host: string; key: string };
}) {
  const client = useRemoteClient(target?.host, target?.key);
  return (
    <RemoteControlsProvider client={client} target={!!target}>
      {children}
    </RemoteControlsProvider>
  );
}

export function RemoteControlsProvider({
  children,
  target,
  client,
}: {
  children: ReactNode;
  target: boolean;
  client: Pick<
    ReturnType<typeof useRemoteClient>,
    "status" | "snapshot" | "sendCommand" | "unauthorized" | "updateRequired"
  > & { refused?: RefusedCommand | null };
}) {
  const t = useT();
  const {
    status,
    snapshot,
    refused = null,
    sendCommand: sendRawCommand,
    unauthorized,
    updateRequired,
  } = client;
  const scope = snapshot.manga
    ? (snapshot.manga.scope ?? readingScope(snapshot.manga.mangaId, snapshot.manga.chapterId))
    : undefined;
  const sendCommand = useCallback(
    (command: RemoteCommand, onResult?: (ok: boolean) => void) => {
      if (isChapterScopedCommand(command)) {
        if (!scope) return false;
        return sendRawCommand({ ...command, scope: command.scope ?? scope });
      }
      return sendRawCommand(command, onResult);
    },
    [scope, sendRawCommand],
  );
  const { settings, update } = useSettings();
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<number>(0);

  useEffect(() => {
    // A native remote has its own independent library and credentials.
    if (target) return;
    const nextTmdb = snapshot.tmdbKey ?? "";
    const nextRpdb = snapshot.rpdbKey ?? "";
    const nextTvdb = snapshot.tvdbKey ?? "";
    const patch: Parameters<typeof update>[0] = {};
    if (nextTmdb && nextTmdb !== settings.tmdbKey) patch.tmdbKey = nextTmdb;
    if (nextRpdb && nextRpdb !== settings.rpdbKey) patch.rpdbKey = nextRpdb;
    if (nextTvdb && nextTvdb !== settings.tvdbKey) patch.tvdbKey = nextTvdb;
    if (snapshot.tmdbLanguage !== undefined && snapshot.tmdbLanguage !== settings.tmdbLanguage)
      patch.tmdbLanguage = snapshot.tmdbLanguage;
    if (
      snapshot.tmdbImageLangs !== undefined &&
      snapshot.tmdbImageLangs.join("\0") !== settings.tmdbImageLangs.join("\0")
    )
      patch.tmdbImageLangs = snapshot.tmdbImageLangs;
    if (
      snapshot.translateTitles !== undefined &&
      snapshot.translateTitles !== settings.translateTitles
    )
      patch.translateTitles = snapshot.translateTitles;
    if (
      snapshot.translateDescriptions !== undefined &&
      snapshot.translateDescriptions !== settings.translateDescriptions
    )
      patch.translateDescriptions = snapshot.translateDescriptions;
    if (Object.keys(patch).length > 0) update(patch);
  }, [
    target,
    snapshot.tmdbKey,
    snapshot.rpdbKey,
    snapshot.tvdbKey,
    snapshot.tmdbLanguage,
    snapshot.tmdbImageLangs,
    snapshot.translateTitles,
    snapshot.translateDescriptions,
    settings.tmdbKey,
    settings.rpdbKey,
    settings.tvdbKey,
    settings.tmdbLanguage,
    settings.tmdbImageLangs,
    settings.translateTitles,
    settings.translateDescriptions,
    update,
  ]);

  const showFlash = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFlash(null), 2200);
  }, []);

  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!refused) return;
    const { updated = [], left = [] } = refused.library ?? {};
    const names = (of: string[]) => of.map((name) => t(name)).join(", ");
    const lines = updated.length ? [t("Updated: {providers}.", { providers: names(updated) })] : [];
    const text = t(refused.library ? "Could not save changes." : "Something went wrong.");
    lines.push(left.length ? `${names(left)}: ${text}` : text);
    setFailure(lines.join("\n"));
    setFlash(null);
    const shown = window.setTimeout(() => setFailure(null), 6000);
    return () => window.clearTimeout(shown);
  }, [refused, t]);

  const connected = status === "connected";

  const playOnHost = useCallback(
    (meta: Meta, opts?: PlayOpts) => {
      const sent = sendCommand({
        action: "playMeta",
        metaId: meta.id,
        metaType: meta.type,
        name: meta.name,
        poster: meta.poster,
        season: opts?.season,
        episode: opts?.episode,
        resume: opts?.resume ?? true,
        stream: opts?.stream,
      });
      showFlash(
        sent,
        target
          ? sent
            ? t("Sent to remote device")
            : t("Connection failed")
          : sent
            ? `Playing on your computer`
            : "Not connected to a computer",
      );
    },
    [sendCommand, showFlash, target, t],
  );

  const openOnHost = useCallback(
    (meta: Meta) => {
      const sent = sendCommand({
        action: "openMeta",
        metaId: meta.id,
        metaType: meta.type,
        name: meta.name,
        poster: meta.poster,
      });
      showFlash(sent, sent ? `Opened on your computer` : "Not connected to a computer");
    },
    [sendCommand, showFlash],
  );

  const value = useMemo<MobileRemoteValue>(
    () => ({ connected, snapshot, playOnHost, openOnHost, sendCommand, refused }),
    [connected, snapshot, playOnHost, openOnHost, sendCommand, refused],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {target && status === "error" && !unauthorized && (
        <p
          role="status"
          className="fixed inset-x-5 bottom-6 rounded-xl bg-elevated p-4 text-center text-sm text-ink"
        >
          {t("Check Wi-Fi. Retrying…")}
        </p>
      )}
      {updateRequired && (
        <div
          role="alert"
          className="fixed inset-x-4 top-4 z-[100] flex items-center justify-between gap-3 rounded-xl bg-danger px-4 py-3 text-sm text-white"
        >
          <span>{t("Refresh the Harbor remote page to update the reader controls.")}</span>
          <button type="button" className="underline" onClick={() => location.reload()}>
            {t("Refresh")}
          </button>
        </div>
      )}
      {unauthorized && (
        <div
          role="alert"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center px-4"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)" }}
        >
          <div className="flex max-w-[420px] items-center gap-2.5 rounded-2xl bg-danger/90 px-4 py-3 text-[13.5px] font-semibold text-white shadow-[0_8px_28px_-8px_rgba(0,0,0,0.6)] backdrop-blur-xl">
            <QrCode size={18} strokeWidth={2.4} className="shrink-0" />
            {t(
              "This remote isn't paired. Scan the QR code in Harbor's settings on your computer again.",
            )}
          </div>
        </div>
      )}
      {failure && !flash && (
        <div
          role="alert"
          className="pointer-events-none fixed inset-x-0 top-0 z-[80] flex justify-center px-4"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}
        >
          <div className="flex max-w-[420px] items-center gap-2.5 rounded-2xl bg-danger/90 px-4 py-3 text-[13.5px] font-semibold text-white shadow-[0_8px_28px_-8px_rgba(0,0,0,0.6)] backdrop-blur-xl animate-fade-in">
            <TriangleAlert size={16} strokeWidth={2.4} className="shrink-0" />
            <span className="whitespace-pre-line">{failure}</span>
          </div>
        </div>
      )}
      {flash && (
        <div
          className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}
        >
          <div
            className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-[13.5px] font-semibold shadow-[0_8px_28px_-8px_rgba(0,0,0,0.6)] backdrop-blur-xl animate-fade-in ${
              flash.ok ? "bg-ink text-canvas" : "bg-danger/90 text-white"
            }`}
          >
            {flash.ok ? (
              <Check size={16} strokeWidth={2.6} />
            ) : (
              <WifiOff size={16} strokeWidth={2.4} />
            )}
            {flash.text}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useMobileRemote(): MobileRemoteValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMobileRemote must be used within MobileRemoteProvider");
  return v;
}
