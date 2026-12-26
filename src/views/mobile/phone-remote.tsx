import { useCallback, useEffect, useRef, useState } from "react";
import { ambientVideoProps } from "@/lib/ambient-video";
import { createPortal } from "react-dom";
import { ArrowLeft, QrCode, Tv } from "lucide-react";
import { pushBackHandler } from "@/lib/back-intercept";
import { useT } from "@/lib/i18n";
import { parsePairingLink } from "@/lib/remote/pairing";
import { bindPhonePlayback } from "@/lib/remote/phone-playback";
import { MobileRemoteProvider, useMobileRemote } from "./mobile-remote";
import { DpadRemote } from "./dpad-remote";

function Camera({
  onResult,
  onFailure,
  onCancel,
}: {
  onResult: (link: string) => void;
  onFailure: () => void;
  onCancel: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const t = useT();
  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    let timer = 0;
    const view = video.current!;
    const stop = () => {
      closed = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      view.srcObject = null;
    };
    const hide = () => {
      if (document.hidden && stream) {
        stop();
        onCancel();
      }
    };
    document.addEventListener("visibilitychange", hide);
    async function open() {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (closed || document.hidden) {
        stop();
        onCancel();
        return;
      }
      view.srcObject = stream;
      await view.play();
      const { default: decode } = await import("jsqr");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas unavailable");
      const frame = () => {
        if (closed) return;
        const side = Math.min(view.videoWidth, view.videoHeight);
        if (side && view.readyState >= 2) {
          const size = Math.min(side, 600);
          if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
          ctx.drawImage(
            view,
            (view.videoWidth - side) / 2,
            (view.videoHeight - side) / 2,
            side,
            side,
            0,
            0,
            size,
            size,
          );
          const code = decode(ctx.getImageData(0, 0, size, size).data, size, size, {
            inversionAttempts: "dontInvert",
          });
          if (code) {
            stop();
            onResult(code.data);
            return;
          }
        }
        timer = window.setTimeout(frame, 180);
      };
      frame();
    }
    void open().catch(() => {
      if (!closed) {
        stop();
        onFailure();
      }
    });
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [onResult, onCancel, onFailure]);
  return (
    <div className="mx-auto my-auto flex w-full max-w-md flex-col gap-5 px-6 pb-10">
      <h2 className="text-xl font-semibold">{t("Scan QR code")}</h2>
      <div className="relative mx-auto aspect-square w-full max-w-[60dvh] overflow-hidden rounded-3xl bg-black">
        <video
          {...ambientVideoProps}
          ref={video}
          muted
          playsInline
          className="size-full object-cover"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-[10%] rounded-2xl border-2 border-white/80 shadow-[0_0_0_100vmax_rgba(0,0,0,0.26)]"
        />
      </div>
      <button className="min-h-12 rounded-full bg-elevated font-semibold" onClick={onCancel}>
        {t("Cancel")}
      </button>
    </div>
  );
}

function PlaybackDestination({ onDestination }: { onDestination: (name: string) => void }) {
  const { snapshot, playOnHost, connected } = useMobileRemote();
  const t = useT();
  const name = connected ? snapshot.target.label || "Harbor" : t("Connecting...");
  useEffect(() => {
    onDestination(name);
  }, [name, onDestination]);
  useEffect(
    () =>
      bindPhonePlayback((meta, ep, resume, stream) =>
        playOnHost(meta, { season: ep?.season, episode: ep?.episode, resume, stream }),
      ),
    [playOnHost],
  );
  return null;
}

export default function PhoneRemote({
  close,
  open,
  onDestination,
}: {
  close: () => void;
  open: boolean;
  onDestination: (name: string) => void;
}) {
  const t = useT();
  const [input, setInput] = useState("");
  const [target, setTarget] = useState<ReturnType<typeof parsePairingLink>>(null);
  const [error, setError] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [denied, setDenied] = useState(false);
  const cancel = useCallback(() => setScanning(false), []);
  const failed = useCallback(() => {
    setScanning(false);
    setDenied(true);
  }, []);
  useEffect(
    () =>
      !open
        ? undefined
        : pushBackHandler(() => {
            if (scanning) cancel();
            else close();
            return true;
          }),
    [close, scanning, cancel, open],
  );
  const pair = useCallback(
    (value: string) => {
      setScanning(false);
      const next = parsePairingLink(value);
      setError(!next);
      if (next) {
        onDestination(next.host);
        setTarget(next);
        setInput("");
      }
    },
    [onDestination],
  );
  const panel = open
    ? createPortal(
        <section
          role="dialog"
          aria-modal="true"
          aria-label={t("Remote")}
          className="fixed inset-0 z-[500] flex flex-col overflow-y-auto bg-canvas text-ink"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <header className="flex shrink-0 items-center gap-3 p-3">
            <button
              className="grid size-11 place-items-center rounded-full bg-surface"
              aria-label={t("Back")}
              onClick={scanning ? cancel : close}
            >
              <ArrowLeft size={20} />
            </button>
            <h1 className="flex-1 font-semibold">{t("Remote")}</h1>
            {target && (
              <button
                className="rounded-full bg-surface px-4 py-3 text-sm"
                onClick={() => {
                  onDestination("");
                  setTarget(null);
                }}
              >
                {t("Disconnect")}
              </button>
            )}
          </header>
          {scanning ? (
            <Camera onResult={pair} onFailure={failed} onCancel={cancel} />
          ) : target ? (
            <>
              <div className="min-h-[660px] flex-1">
                <DpadRemote />
              </div>
            </>
          ) : (
            <form
              className="mx-auto my-auto flex w-full max-w-md flex-col gap-4 px-6 pb-16"
              onSubmit={(e) => {
                e.preventDefault();
                pair(input);
              }}
            >
              <Tv size={38} />
              <h2 className="text-2xl font-semibold">{t("Connect to Harbor")}</h2>
              <p className="text-sm leading-relaxed text-ink-muted">
                {t(
                  "Use the same trusted Wi-Fi. On your TV or computer, open Settings → Remotes and enable sharing.",
                )}
              </p>
              <button
                type="button"
                className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-ink font-semibold text-canvas"
                onClick={() => {
                  setDenied(false);
                  setError(false);
                  setScanning(true);
                }}
              >
                <QrCode size={20} />
                {t("Scan QR code")}
              </button>
              {denied && (
                <p role="alert" className="text-sm text-danger">
                  {t("Camera unavailable. Allow camera access or paste the link.")}
                </p>
              )}

              <input
                type="password"
                autoComplete="off"
                className="w-full rounded-xl border border-edge bg-surface p-3"
                aria-label={t("Pairing link")}
                placeholder={t("Paste pairing link")}
                value={input}
                onChange={(e) => {
                  setError(false);
                  setInput(e.target.value);
                }}
              />
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {t("Invalid Harbor link or QR code.")}
                </p>
              )}
              <button
                disabled={!input.trim()}
                className="min-h-12 rounded-full bg-surface font-semibold disabled:opacity-50"
              >
                {t("Connect")}
              </button>
            </form>
          )}
        </section>,
        document.body,
      )
    : null;
  return target ? (
    <MobileRemoteProvider target={target}>
      <PlaybackDestination onDestination={onDestination} />
      {panel}
    </MobileRemoteProvider>
  ) : (
    panel
  );
}
