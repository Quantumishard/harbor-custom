import { useCallback, useState, useEffect, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, MonitorPlay, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useBigPictureActive } from "@/lib/big-picture";
import { pushBackHandler } from "@/lib/back-intercept";
import type { DeviceLink } from "@/lib/devices/channel";
import { bindPhonePlayback } from "@/lib/remote/phone-playback";
import { idleSnapshot, type RemoteSnapshot, type RemoteCommand } from "@/lib/remote/protocol";
import { RemoteControlsProvider } from "./mobile-remote";
import { SheetLockProvider } from "./mobile-sheet-lock";
import { DpadRemote } from "./dpad-remote";
import { setMobileRemoteStyle, useMobileRemoteStyle } from "./remote-style";
const BpRemoteControls = lazy(() =>
  import("../big-picture/bp-devices").then((m) => ({ default: m.BpRemoteControls })),
);
const Touchpad = lazy(() =>
  import("@/views/remote-app").then((m) => ({ default: m.RemoteSurface })),
);
const Reader = lazy(() =>
  import("./manga-remote/manga-remote").then((m) => ({ default: m.MangaRemote })),
);

export default function PairedRemote({ link, close }: { link: DeviceLink; close: () => void }) {
  const t = useT();
  const bigPicture = useBigPictureActive();
  const style = useMobileRemoteStyle();
  const [visible, setVisible] = useState(true);
  const [snapshot, setSnapshot] = useState<RemoteSnapshot>(() => idleSnapshot());
  const [connected, setConnected] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(
    () => () => {
      void link.request("remote", "release").catch(() => {});
    },
    [link],
  );
  const refresh = useRef(() => {});
  useEffect(() => {
    let stopped = false,
      pending = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (stopped || pending) return;
      clearTimeout(timer);
      pending = true;
      try {
        const next = (await link.request("remote", null, 4000)) as RemoteSnapshot;
        if (next?.proto !== 1) throw Error("remote");
        if (!stopped) {
          setSnapshot(next);
          setConnected(true);
        }
      } catch {
        if (!stopped) setConnected(false);
      } finally {
        pending = false;
        if (!stopped) timer = setTimeout(poll, visible ? 450 : 4000);
      }
    }
    refresh.current = () => void poll();
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [link, visible]);
  const sendCommand = useCallback(
    (cmd: RemoteCommand, onResult?: (ok: boolean) => void) => {
      if (!connected) return false;
      setFailed(false);
      void link.request("remote", cmd).then(
        () => {
          onResult?.(true);
          refresh.current();
        },
        () => {
          onResult?.(false);
          setFailed(true);
        },
      );
      return true;
    },
    [link, connected],
  );
  useEffect(
    () =>
      bindPhonePlayback((meta, ep, resume, stream, positionMs) => {
        if (
          !sendCommand({
            action: "playMeta",
            metaId: meta.id,
            metaType: meta.type,
            name: meta.name,
            poster: meta.poster,
            season: ep?.season,
            episode: ep?.episode,
            resume,
            stream,
            positionMs,
          })
        )
          setFailed(true);
      }),
    [sendCommand],
  );
  useEffect(() => {
    if (!visible) {
      const reopen = (e: Event) => {
        if ((e as CustomEvent<string>).detail === link.id) setVisible(true);
      };
      window.addEventListener("harbor:paired-remote", reopen);
      return () => window.removeEventListener("harbor:paired-remote", reopen);
    }
    if (bigPicture) return;
    function minimize() {
      setVisible(false);
      return true;
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        minimize();
      }
    }
    const off = pushBackHandler(minimize);
    window.addEventListener("keydown", escape, true);
    return () => {
      off();
      window.removeEventListener("keydown", escape, true);
    };
  }, [visible, bigPicture, link.id]);
  const name = link.name || "Harbor";
  if (bigPicture)
    return (
      <Suspense fallback={null}>
        <BpRemoteControls
          name={failed ? t("Connection failed") : connected ? name : t("Connecting...")}
          visible={visible}
          setVisible={setVisible}
          close={close}
          send={sendCommand}
          playing={snapshot.playing}
        />
      </Suspense>
    );
  return createPortal(
    visible ? (
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t("Remote")}
        className="fixed inset-0 z-[500] flex flex-col overflow-y-auto bg-canvas text-ink pt-[env(safe-area-inset-top)]"
      >
        <header className="mx-auto flex w-full max-w-xl items-center gap-3 p-3">
          <button
            className="grid size-11 place-items-center rounded-full bg-surface"
            aria-label={t("Back")}
            onClick={() => setVisible(false)}
          >
            <ArrowLeft size={20} />
          </button>
          <h1 className="min-w-0 flex-1 truncate font-semibold">{name}</h1>
          {!snapshot.manga?.open && (
            <button
              className="rounded-full bg-raised px-4 py-3 text-sm"
              onClick={() => setMobileRemoteStyle(style === "dpad" ? "minimal" : "dpad")}
            >
              {style === "dpad" ? t("Touchpad") : t("D-pad")}
            </button>
          )}
          <button className="rounded-full bg-raised px-4 py-3 text-sm" onClick={close}>
            {t("Disconnect")}
          </button>
        </header>
        {failed && (
          <p role="alert" className="text-center text-danger">
            {t("Connection failed")}
          </p>
        )}
        <RemoteControlsProvider
          target
          client={{
            status: connected ? "connected" : "connecting",
            snapshot,
            sendCommand,
            unauthorized: false,
            updateRequired: false,
          }}
        >
          <SheetLockProvider>
            <div className="relative mx-auto flex min-h-[740px] w-full max-w-xl flex-1 flex-col">
              {snapshot.manga?.open ? (
                <Suspense fallback={null}>
                  <Reader />
                </Suspense>
              ) : style === "minimal" ? (
                <Suspense fallback={null}>
                  <Touchpad
                    client={{
                      status: connected ? "connected" : "connecting",
                      snapshot,
                      sendCommand,
                    }}
                    onLeave={() => setVisible(false)}
                  />
                </Suspense>
              ) : (
                <DpadRemote onMore={() => setMobileRemoteStyle("minimal")} />
              )}
            </div>
          </SheetLockProvider>
        </RemoteControlsProvider>
      </section>
    ) : (
      <div className="fixed bottom-24 end-4 z-[200] flex items-center gap-1 rounded-full border border-edge bg-elevated px-2 text-ink shadow-xl">
        <button
          className="flex h-11 max-w-[65vw] items-center gap-2 px-3"
          onClick={() => setVisible(true)}
        >
          <MonitorPlay size={18} className="text-accent" />
          <span className="truncate">
            {failed ? t("Connection failed") : connected ? name : t("Connecting...")}
          </span>
        </button>
        <button
          className="grid size-11 place-items-center"
          aria-label={t("Disconnect")}
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
    ),
    document.body,
  );
}
