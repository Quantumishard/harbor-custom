import { ProcessorHdrControls } from "./player/processor-hdr-controls";
import { useEffect, useRef, useState, useSyncExternalStore, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import {
  ChevronRight,
  Layers,
  MonitorPlay,
  Settings2,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { LanPairSession, pairFailureText, usePairedHarbors } from "@/lib/lan-trust";
import { hostTrustStore } from "@/lib/lan-trust-host";
import { useTvField } from "@/lib/use-tv-field";
import { WEB_PORT } from "@/lib/remote/protocol";
import {
  bindDeviceSettings,
  configureDevices,
  deviceIdentity,
  discoverDevices,
  reconnectMovedDevices,
  webHost,
  lanAddress,
  processors,
  setDeviceRole,
  runDevices,
  supportsProcessorBuffer,
  useDevices,
} from "@/lib/devices/network";
import {
  choices,
  ranges,
  preferencePatch,
  readPreferences,
  type DevicePreferences,
} from "@/lib/devices/preferences";
import { nearbyDevices, type NearbyDevice } from "@/lib/devices/discovery";
import { showDevices } from "@/lib/devices/processing";
import { useView } from "@/lib/view";
import { isBigPictureActive, pushBigPicture } from "@/lib/big-picture";
import { isTvDevice, isWebOsTv } from "@/lib/platform";
import { BUFFER_SIZE_LABELS, BUFFER_SIZES, bufferSizeFor } from "@/lib/player/buffer-profile";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { BpOptionRow, BpPushRow } from "@/views/big-picture/bp-settings-parts";
import { readBpPosition } from "@/views/big-picture/bp-restore";
import { ShaderMenu } from "./player/transport/shader-menu";
import { ANIME4K_MODES } from "@/lib/player/anime4k-modes";
import { watchOutsideMouseDown } from "@/lib/player/overlay-dismiss";
import { BigButton } from "./player/transport/big-button";

const row =
  "flex min-h-12 w-full items-center justify-between gap-4 rounded-xl px-4 py-3 text-start font-medium transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent";
const action =
  "min-h-11 rounded-xl bg-elevated px-5 py-2.5 text-sm font-semibold hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent";
const group = "rounded-2xl border border-edge-soft bg-canvas/60 p-1";
/** Big Picture has its own devices page; on Android TV there is no other shell to leave to. */
function useOpenDevices() {
  const { setView, player } = useView();
  return () => {
    if (!isBigPictureActive()) {
      setView("devices");
      return;
    }
    if (player) window.dispatchEvent(new Event("harbor:player-devices"));
    else pushBigPicture({ kind: "devices" });
  };
}
export function DeviceToggle({
  label,
  value,
  change,
  disabled,
}: {
  disabled?: boolean;
  label: string;
  value: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <button
      data-bp-focusable
      data-bp-chip
      type="button"
      className={row + (disabled ? " cursor-not-allowed opacity-65" : "")}
      data-bp-disabled={disabled}
      aria-disabled={disabled}
      disabled={disabled}
      role="switch"
      aria-checked={value}
      onClick={() => change(!value)}
    >
      {label}
      <span
        className={`flex h-6 w-11 shrink-0 rounded-full p-1 ${value ? "justify-end bg-accent" : "bg-ink/20"}`}
      >
        <span className={`size-4 rounded-full ${value ? "bg-canvas" : "bg-ink"}`} />
      </span>
    </button>
  );
}
function Preference({
  label,
  name,
  value,
  set,
  bigPicture,
  index,
}: {
  bigPicture: boolean;
  index?: number;
  label: string;
  name: string;
  value: DevicePreferences[string];
  set: (name: string, value: DevicePreferences[string]) => void;
}) {
  if (typeof value === "boolean")
    return <DeviceToggle label={label} value={value} change={(v) => set(name, v)} />;
  if (typeof value === "string") {
    const list = choices[name] ?? [];
    return (
      <button
        data-bp-focusable
        data-bp-chip
        className={row}
        onClick={() => set(name, list[(list.indexOf(value) + 1) % list.length])}
      >
        {label}
        <span className="text-ink-muted">{value}</span>
      </button>
    );
  }
  const limits = ranges[name];
  if (!limits) return null;
  const [min, max, step] = limits;
  if (!bigPicture)
    return (
      <label className="flex flex-col gap-1.5 px-4 py-2.5 text-sm">
        <span className="flex justify-between gap-4">
          {label}
          <span className="tabular-nums text-ink-muted">{value}</span>
        </span>
        <input
          data-bp-focusable
          data-bp-chip
          className="h-2 w-full cursor-pointer accent-accent"
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => set(name, event.currentTarget.valueAsNumber)}
        />
      </label>
    );
  return (
    <div
      data-bp-row
      data-bp-row-key={name}
      data-bp-rail-row={index}
      className="flex shrink-0 items-center justify-between gap-4 text-[clamp(15px,2.1vh,23px)] font-semibold"
    >
      <span>{label}</span>
      <div className="flex items-center gap-2 tabular-nums">
        {[-1, 1].map((n) => (
          <span className="contents" key={n}>
            {n === 1 && <span className="min-w-10 text-center">{value}</span>}
            <button
              data-bp-focusable
              data-bp-chip
              data-bp-restore-key={`picture:${name}:${n}`}
              aria-label={`${label} ${n === 1 ? "+" : "−"}`}
              className="size-[clamp(48px,5.6vh,66px)] rounded-[var(--bp-r-sm)] border border-[var(--bp-edge-2)] bg-[var(--bp-panel)] text-[1.25em]"
              onClick={() =>
                set(name, Math.max(min, Math.min(max, Number((value + n * step).toFixed(3)))))
              }
            >
              {n === 1 ? "+" : "−"}
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
export function PairDevice({
  external = false,
  onAdded,
}: { external?: boolean; onAdded?: () => void } = {}) {
  const t = useT();
  const { options, links } = useDevices();
  const { settings } = useSettings();
  const paired = usePairedHarbors();
  const trust = hostTrustStore();
  const trusted = useSyncExternalStore(trust.subscribe, trust.peers);
  const origin = webHost();
  const hasServer = !!origin && links.some(([l]) => l.host === origin);
  const canScan = !external && (isTauri() || isWebOsTv() || hasServer);
  const session = useRef<LanPairSession | null>(null);
  const [records, setRecords] = useState<unknown[]>([]);
  const [scan, setScan] = useState(0);
  const [searching, setSearching] = useState(false);
  const [manual, setManual] = useState(false);
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [codeFrom, setCodeFrom] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const tvField = useTvField();
  // A TV pairs by connecting here, so this side only holds it as trusted.
  const devices = nearbyDevices(
    records,
    [...paired, ...trusted.map(({ peerId }) => ({ peerId, host: "" }))],
    origin,
  );

  useEffect(() => {
    if (!canScan) {
      setRecords([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    void discoverDevices().then((found) => {
      if (!active) return;
      reconnectMovedDevices(found);
      setRecords(found);
      setSearching(false);
    });
    return () => {
      active = false;
    };
  }, [canScan, scan]);
  useEffect(() => {
    if (manual || waiting) field.current?.focus();
  }, [manual, waiting]);
  useEffect(() => () => session.current?.close(), []);

  function reset() {
    session.current?.close();
    session.current = null;
    setWaiting(false);
    setCode("");
    setManual(false);
    setAddress("");
    setError("");
  }

  async function pair(target?: NearbyDevice) {
    if (target?.tv && !settings.remoteControlEnabled) {
      setError(t("devices.needConnect"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const host = target?.host ?? address.trim();
      if (!session.current) {
        if (!globalThis.crypto || (!lanAddress(host) && host !== origin)) throw "unreachable";
        const s = new LanPairSession(
          { id: target?.id ?? "", host, port: WEB_PORT },
          await deviceIdentity(),
          external,
        );
        session.current = s;
        const opened = await s.open();
        if (!opened.ok) throw opened.code;
        setCodeFrom(target?.name || host);
        setWaiting(true);
      } else {
        const res = await session.current.submit(code);
        if (!res.ok) throw res.code;
        if (res.peer.platform !== "webos")
          configureDevices({ peers: [...new Set([...options.peers, res.peer.peerId])] });
        reset();
        onAdded?.();
        if (res.peer.platform === "webos" && !settings.remoteControlEnabled)
          setError(t("devices.needConnect"));
      }
    } catch (reason) {
      // The other side keeps its code up after a miss, so leave the field open to retype it.
      if (reason === "badCode") setCode("");
      else reset();
      setError(t(typeof reason === "string" ? pairFailureText(reason) : "Connection failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {!external && !waiting && (isWebOsTv() || !isTauri()) && (
        <p className="px-4 py-2 text-sm text-ink-muted">
          {isWebOsTv() ? t("devices.pairFromComputer") : t("devices.pairOutward")}
        </p>
      )}
      {!external && !waiting && isTauri() && (
        <p className="px-4 py-2 text-sm text-ink-muted">{t("devices.pairTvHint")}</p>
      )}
      {waiting && (
        <p className="px-4 pt-3 text-sm text-ink-muted" role="status">
          {t("devices.codeShownOn", { name: codeFrom })}
        </p>
      )}
      {!external && !manual && !waiting ? (
        <>
          <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-ink-muted">
            {t("On your local network")}
            {canScan && (
              <button
                data-bp-focusable
                data-bp-chip
                type="button"
                aria-label={t("Scan again")}
                data-bp-disabled={searching || busy}
                aria-disabled={searching || busy}
                disabled={searching || busy}
                className="rounded-full p-2 hover:bg-raised disabled:opacity-60"
                onClick={() => setScan((n) => n + 1)}
              >
                <RefreshCw size={16} className={searching ? "animate-spin" : undefined} />
              </button>
            )}
          </div>
          {devices.map((device) => (
            <button
              data-bp-focusable
              data-bp-chip
              key={device.host}
              type="button"
              data-bp-disabled={busy}
              aria-disabled={busy}
              disabled={busy}
              className={row + " disabled:opacity-60"}
              onClick={() => void pair(device)}
            >
              <span className="flex min-w-0 items-center gap-3">
                <MonitorPlay size={20} className="shrink-0" />
                <span className="truncate">{device.name || "Harbor"}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-accent">
                {t("Pair device")}
                <ChevronRight size={16} />
              </span>
            </button>
          ))}
          {!devices.length && !paired.length && (
            <p className="px-4 py-2 text-sm text-ink-muted" role="status">
              {searching
                ? t("Searching…")
                : t(
                    "Enable network sharing on your processor. Keep both devices on the same trusted network.",
                  )}
            </p>
          )}
          <button
            data-bp-focusable
            data-bp-chip
            className={row + " text-sm text-ink-muted"}
            data-bp-disabled={busy}
            aria-disabled={busy}
            disabled={busy}
            type="button"
            onClick={() => {
              setManual(true);
              setError("");
            }}
          >
            {t("IP address")}
            <ChevronRight size={16} />
          </button>
        </>
      ) : (
        <form
          data-bp-row
          data-bp-scroll-x
          className="flex flex-wrap gap-2"
          // Inline, because Big Picture gives every row the page gutter.
          style={{ padding: "12px 16px", marginInline: 0, containIntrinsicSize: "auto 80px" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void pair();
          }}
        >
          <input
            data-bp-focusable
            data-bp-chip
            autoComplete={waiting ? "one-time-code" : "off"}
            key={waiting ? "code" : "host"}
            ref={field}
            className={action + " min-w-0 flex-1 max-sm:basis-full"}
            inputMode={waiting ? "text" : "decimal"}
            aria-label={waiting ? t("Pairing code") : t("IP address")}
            placeholder={waiting ? t("Pairing code") : "192.168.1.10"}
            value={waiting ? code : address}
            {...tvField.props}
            onKeyDown={tvField.onKeyDown}
            onChange={(e) => (waiting ? setCode(e.target.value) : setAddress(e.target.value))}
          />
          <button
            data-bp-focusable
            data-bp-chip
            className={action}
            data-bp-disabled={busy}
            aria-disabled={busy}
            disabled={busy}
          >
            {waiting ? t("Connect") : t("Pair device")}
          </button>
          <button
            data-bp-focusable
            data-bp-chip
            type="button"
            className={action}
            data-bp-disabled={busy}
            aria-disabled={busy}
            disabled={busy}
            onClick={() => {
              reset();
              if (external) onAdded?.();
            }}
          >
            {t("Cancel")}
          </button>
        </form>
      )}
      {error && (
        <p className="px-4 pb-3 text-sm text-ink-muted" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export function PictureButton({
  onOpenChange,
  iconUrl,
}: {
  onOpenChange?: (open: boolean) => void;
  iconUrl?: string;
}) {
  const t = useT();
  const { options } = useDevices();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    onOpenChange?.(true);
    const off = watchOutsideMouseDown((e) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    });
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    }
    window.addEventListener("keydown", escape, true);
    return () => {
      off();
      window.removeEventListener("keydown", escape, true);
      onOpenChange?.(false);
    };
  }, [open, onOpenChange]);
  return (
    <div ref={wrap} className="relative">
      <BigButton
        ariaLabel={t("Video processing")}
        tooltip={t("Video processing")}
        iconUrl={iconUrl}
        active={open}
        onClick={() => setOpen(!open)}
      >
        <Layers className={options.process && processors().length ? "" : "opacity-40"} />
      </BigButton>
      {open && (
        <div className="fixed end-4 bottom-[min(140px,22vh)] z-50 max-h-[72vh] w-[min(360px,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-edge-soft bg-elevated p-2 text-sm text-ink shadow-xl animate-menu-pop">
          <ProcessorControls />
        </div>
      )}
    </div>
  );
}
export function CaptionProcessing({ bigPicture = false }: { bigPicture?: boolean }) {
  const t = useT();
  const { options } = useDevices();
  if (bigPicture && !processors().length) return null;
  return (
    <div
      data-bp-row={bigPicture || undefined}
      className={`flex flex-wrap gap-2 border-b border-edge-soft p-2 ${bigPicture ? "text-xl" : "text-xs"}`}
    >
      {!options.process && processors().length > 0 ? (
        <button
          className="rounded-lg bg-raised px-3 py-2"
          data-bp-focusable={bigPicture || undefined}
          data-bp-chip={bigPicture || undefined}
          onClick={() => configureDevices({ process: true })}
        >
          {t("Process HTML5 video")}
        </button>
      ) : (
        (["burn", "sync"] as const).map((name) => (
          <button
            key={name}
            data-bp-focusable={bigPicture || undefined}
            data-bp-chip={bigPicture || undefined}
            aria-pressed={options[name]}
            className={`rounded-lg px-3 py-2 ${options[name] ? "bg-accent text-canvas" : "bg-raised"} ${!processors().length ? "opacity-60" : ""}`}
            onClick={() => {
              if (!processors().length) showDevices("offline");
              else configureDevices({ [name]: !options[name] });
            }}
          >
            {name === "burn" ? t("Burn in ASS subtitles") : t("Auto-sync on processor")}
          </button>
        ))
      )}
    </div>
  );
}
export function DevicePanel({
  bigPicture = false,
  showServer = true,
}: {
  bigPicture?: boolean;
  showServer?: boolean;
}) {
  const t = useT();
  const { settings, update } = useSettings();
  const { options: o } = useDevices();
  const openDevices = useOpenDevices();

  return (
    <div className={bigPicture ? "min-w-0 space-y-4 text-xl" : "min-w-0 space-y-4"}>
      <h3 className="flex items-center gap-2 text-lg font-semibold">
        <MonitorPlay size={19} />
        {t("Devices and video processing")}
      </h3>
      <div className={group}>
        {isTauri() && (
          <>
            {showServer && (
              <>
                <DeviceToggle
                  label={t("Connect with other devices")}
                  value={settings.remoteControlEnabled}
                  change={(remoteControlEnabled) => update({ remoteControlEnabled })}
                />
                <DeviceToggle
                  label={t("Harbor in a browser")}
                  value={settings.serveWebUi}
                  change={(serveWebUi) => update({ serveWebUi })}
                />
              </>
            )}
            <DeviceToggle
              label={t("Process video for paired devices")}
              value={o.serve}
              change={(serve) => configureDevices({ serve })}
            />
            {o.serve && (
              <DeviceToggle
                label={t("CPU encoding")}
                value={o.hostCpu}
                change={(hostCpu) => configureDevices({ hostCpu })}
              />
            )}
          </>
        )}
        <DeviceToggle
          label={t("devices.allowRemote")}
          value={o.remote}
          change={(remote) => configureDevices({ remote })}
        />
        {isTauri() && (
          <DeviceToggle
            label={t("devices.shareEngine")}
            disabled={o.serve}
            value={o.shareEngine || o.serve}
            change={(shareEngine) => configureDevices({ shareEngine })}
          />
        )}
        <DeviceToggle
          label={t("Let paired devices edit settings")}
          value={o.manage}
          change={(manage) => configureDevices({ manage })}
        />
      </div>
      <div className={group}>
        <button data-bp-focusable data-bp-chip className={row} onClick={openDevices}>
          {t("nav.devices")}
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}

type TvProcessor = NonNullable<PlayerSnapshot["processor"]> & {
  routeKey: string;
  openDevices: () => void;
};

function ProcessorSwitch({
  label,
  value,
  change,
  restoreKey = "process",
  index = 0,
  detail,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
  restoreKey?: string;
  index?: number;
  detail?: string;
}) {
  return (
    <div data-bp-row data-bp-rail-row={index} className="shrink-0">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        data-bp-focusable
        data-bp-chip
        data-bp-restore-key={restoreKey}
        onClick={() => change(!value)}
        className="flex min-h-[clamp(52px,6.6vh,76px)] w-full items-center justify-between gap-4 rounded-[var(--bp-r-sm)] bg-[var(--bp-panel)] px-[clamp(12px,1.2vw,22px)] py-3 text-start text-[clamp(15px,2.1vh,23px)] font-semibold"
      >
        <span className="min-w-0">
          {label}
          {detail && <span className="block truncate text-[0.88em] opacity-80">{detail}</span>}
        </span>
        <span
          className={`flex h-7 w-13 shrink-0 rounded-full border-2 border-current p-1 ${value ? "justify-end" : "opacity-70"}`}
        >
          <span className="size-4 rounded-full bg-current" />
        </span>
      </button>
    </div>
  );
}

export function ProcessorSetup({
  openDevices,
  native = false,
}: { native?: false; openDevices: () => void } | { native: true; openDevices?: never }) {
  const t = useT();
  const { options, links } = useDevices();
  const paired = usePairedHarbors();
  const computers = paired.filter(
    (p) =>
      options.processingPeers.includes(p.peerId) ||
      /windows|mac|linux|desktop|laptop|pc/i.test(p.platform) ||
      links.some(([link, caps]) => link.host && link.id === p.peerId && caps.processor),
  );
  const ready = computers.filter((p) =>
    links.some(([link, caps]) => link.host && link.id === p.peerId && caps.processor),
  );
  const selected = ready.find((p) => options.processingPeers.includes(p.peerId));
  const showSwitch = options.process || !!selected;
  const choices = native ? [] : ready.filter((p) => !options.processingPeers.includes(p.peerId));
  return (
    <>
      <p className="text-[clamp(16px,2.2vh,25px)] leading-snug text-ink-muted">
        {t("devices.processingIntro")}
      </p>
      {!computers.length && (
        <p role="status" className="text-[clamp(16px,2.2vh,25px)] font-semibold">
          {t("devices.processingPair", { devices: t("nav.devices") })}
        </p>
      )}
      {computers.map((p) => {
        if (ready.includes(p) || (native && !options.processingPeers.includes(p.peerId)))
          return null;
        const connected = links.some(([link]) => link.host && link.id === p.peerId);
        const name = p.name || "Harbor";
        return (
          <p key={p.peerId} role="status" className="text-[clamp(15px,2.1vh,23px)] leading-snug">
            {connected
              ? t("devices.processingSharing", {
                  name,
                  setting: t("Process video for paired devices"),
                })
              : t("devices.processingOffline", { name })}
          </p>
        );
      })}
      {showSwitch && (
        <ProcessorSwitch
          label={native ? t("Process HTML5 video") : t("Video processing")}
          detail={native ? undefined : selected?.name}
          value={options.process}
          change={(process) => configureDevices({ process })}
        />
      )}
      {choices.map(({ peerId, name }, i) => (
        <BpPushRow
          key={peerId}
          restoreKey={`processor:${peerId}`}
          index={i + Number(showSwitch)}
          label={name || "Harbor"}
          detail={t("devices.useProcessing")}
          autofocus={!showSwitch && i === 0}
          onPress={() => setDeviceRole(peerId, "processing", true)}
        />
      ))}
      {openDevices && !showSwitch && !choices.length && (
        <BpPushRow
          index={0}
          restoreKey="devices"
          autofocus
          label={t("nav.devices")}
          detail={t("Pair device")}
          onPress={openDevices}
        />
      )}
    </>
  );
}

export function ProcessorControls({ tv }: { tv?: TvProcessor }) {
  const bigPicture = !!tv;
  const openDevices = useOpenDevices();
  const t = useT();
  const { settings, update } = useSettings();
  const { options: o } = useDevices();
  const host = tv ? processors().find((p) => p.id === tv.hostId) : processors()[0];
  const buffer = bufferSizeFor(settings);
  const prefs = readPreferences(settings);
  const [selectedTab, setTab] = useState(() => {
    const key = tv && readBpPosition(tv.routeKey)?.key;
    return key?.split(":")[key.startsWith("tab:") ? 1 : 0] ?? "picture";
  });
  const mode = ANIME4K_MODES.find((m) => m.id === settings.playerAnime4kMode)?.id ?? "A";
  const set = (key: string, value: DevicePreferences[string]) =>
    update(preferencePatch(settings, key, value) ?? {});
  if (tv && (!host || !o.process)) return <ProcessorSetup openDevices={tv.openDevices} />;
  if (!host || !o.process)
    return (
      <div className="space-y-2 p-2">
        {host ? (
          <DeviceToggle
            label={t("Process HTML5 video")}
            value={false}
            change={() => configureDevices({ process: true })}
          />
        ) : (
          <>
            {o.processingPeers.length > 0 && (
              <p role="status" className="px-4 py-2">
                {t("Processor offline")}
              </p>
            )}
            <p className="px-4 text-sm text-ink-muted">
              {t(
                "Enable network sharing on your processor. Keep both devices on the same trusted network.",
              )}
            </p>
            <button
              data-bp-focusable
              data-bp-chip
              type="button"
              className={row}
              onClick={openDevices}
            >
              {t("nav.devices")}
              <ChevronRight size={18} />
            </button>
          </>
        )}
      </div>
    );
  const sections = [
    ["picture", t("Picture adjustments"), SlidersHorizontal],
    ["shaders", t("Shaders"), Layers],
    ["hdr", tv && !tv.hevc ? t("RTX Video Super Resolution") : "HDR10", MonitorPlay],
    ["output", t("Video processing"), Settings2],
  ] as const;
  const options = sections
    .filter(([key]) => key !== "output" && (key !== "hdr" || tv?.hevc || tv?.rtx))
    .map(([value, label]) => ({ value, label }));
  const tab = !tv || options.some((o) => o.value === selectedTab) ? selectedTab : "picture";
  const tabs = tv ? (
    <>
      <ProcessorSwitch
        label={t("Video processing")}
        detail={host.name}
        value={o.process}
        change={(process) => configureDevices({ process })}
      />
      <BpOptionRow
        index={1}
        restoreKey="tab"
        label=""
        value={tab}
        autofocus
        options={options}
        onCellFocus={setTab}
        onPick={setTab}
      />
    </>
  ) : (
    <div className="flex flex-wrap items-center justify-center gap-1 p-1.5">
      {sections.map(([key, label, Icon]) => (
        <button
          data-bp-focusable
          data-bp-chip
          type="button"
          key={key}
          aria-label={label}
          title={label}
          aria-pressed={tab === key}
          className={`flex min-h-10 min-w-12 items-center justify-center gap-2 rounded-full px-3 font-semibold transition-colors ${tab === key ? "bg-accent text-canvas" : "text-ink-muted hover:bg-raised"}`}
          onClick={() => setTab(key)}
        >
          <Icon size={18} />
        </button>
      ))}
    </div>
  );
  const controls = (
    <>
      {tab === "output" && (
        <>
          <h4 className="truncate px-4 py-2 font-semibold">{host.name || t("Video processing")}</h4>
          <DeviceToggle
            label={t("Process HTML5 video")}
            value={o.process}
            change={(process) => configureDevices({ process })}
          />
          {supportsProcessorBuffer(host) && (
            <button
              data-bp-focusable
              data-bp-chip
              type="button"
              className={row}
              onClick={() =>
                update({
                  mpvBufferSize:
                    BUFFER_SIZES[(BUFFER_SIZES.indexOf(buffer) + 1) % BUFFER_SIZES.length],
                })
              }
            >
              {t("Buffer size")}
              <span className="text-ink-muted">{t(BUFFER_SIZE_LABELS[buffer])}</span>
            </button>
          )}
        </>
      )}
      {tab === "picture" && (
        <>
          {!tv && <h4 className="px-4 py-2 font-semibold">{t("Picture adjustments")}</h4>}
          {(
            [
              ["contrast", t("Contrast")],
              ["saturation", t("Saturation")],
              ["brightness", t("Brightness")],
              ["gamma", t("Gamma")],
              ["hue", t("Hue")],
            ] as const
          ).map(([key, label], index) => (
            <Preference
              index={index + 2}
              key={key}
              bigPicture={bigPicture}
              name={key}
              label={label}
              value={prefs[key] ?? 0}
              set={set}
            />
          ))}
        </>
      )}
      {tv && tab === "picture" && supportsProcessorBuffer(host) && (
        <BpOptionRow
          index={7}
          label={t("Buffer size")}
          restoreKey="buffer"
          autofocus={false}
          value={buffer}
          options={BUFFER_SIZES.map((value) => ({ value, label: t(BUFFER_SIZE_LABELS[value]) }))}
          onPick={(value) => update({ mpvBufferSize: value as typeof buffer })}
        />
      )}
      {tab === "shaders" && (
        <>
          {!tv && (
            <Preference
              bigPicture={false}
              name="playerAnime4kTier"
              label={t("Quality")}
              value={settings.playerAnime4kTier}
              set={set}
            />
          )}
          <ShaderMenu
            bigPicture={bigPicture}
            processor
            anime4kAvailable
            mode={settings.playerAnime4k ? mode : "off"}
            onMode={(choice) =>
              update({
                playerAnime4k: choice !== "off",
                ...(choice !== "off" && choice !== "auto" ? { playerAnime4kMode: choice } : {}),
              })
            }
          />
        </>
      )}
      {tab === "hdr" && (
        <ProcessorHdrControls Toggle={tv ? ProcessorSwitch : DeviceToggle} tv={tv} />
      )}
    </>
  );
  return tv ? (
    <>
      {tabs}
      {controls}
    </>
  ) : (
    <div className="flex flex-col gap-3">
      {tabs}
      <div className={group}>{controls}</div>
    </div>
  );
}

const PairedRemote = lazy(() => import("@/views/mobile/paired-remote"));
export function PairedDestination() {
  const { links } = useDevices();
  const [id, setId] = useState("");
  const link = links.find(([peer, c]) => peer.id === id && c.remote)?.[0];
  useEffect(() => {
    const open = (e: Event) => setId((e as CustomEvent<string>).detail);
    window.addEventListener("harbor:paired-remote", open);
    return () => window.removeEventListener("harbor:paired-remote", open);
  }, []);
  useEffect(() => {
    if (id && !link) setId("");
  }, [id, link]);
  return link ? (
    <Suspense fallback={null}>
      <PairedRemote key={id} link={link} close={() => setId("")} />
    </Suspense>
  ) : null;
}

export function DeviceRoot() {
  const openDevices = useOpenDevices();
  const t = useT();
  const { settings, update } = useSettings();
  const [problem, setProblem] = useState<string>();
  const [dolby, setDolby] = useState<(accept: boolean) => void>();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => bindDeviceSettings(settings, update), [settings, update]);
  useEffect(runDevices, []);
  useEffect(() => {
    const open = (e: Event) => setProblem((e as CustomEvent<string>).detail || "offline");
    const ask = (e: Event) => setDolby(() => (e as CustomEvent).detail);
    window.addEventListener("harbor:devices", open);
    window.addEventListener("harbor:dolby", ask);
    return () => {
      window.removeEventListener("harbor:devices", open);
      window.removeEventListener("harbor:dolby", ask);
    };
  }, []);
  const visible = problem !== undefined || !!dolby;
  useEffect(() => {
    const el = ref.current;
    if (!el || !visible) return;
    el.showModal();
    function key(e: KeyboardEvent) {
      if (!el) return;
      if (e.key === "Escape" || e.key === "BrowserBack" || e.keyCode === 461) {
        e.preventDefault();
        e.stopImmediatePropagation();
        el.close();
        return;
      }
      if (e.key === "Enter" && document.activeElement instanceof HTMLButtonElement) {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (!e.repeat) document.activeElement.click();
        return;
      }
      if (!e.key.startsWith("Arrow")) return;
      if (
        document.activeElement instanceof HTMLInputElement &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight")
      )
        return;
      const list = Array.from(el.querySelectorAll<HTMLElement>("button:enabled,input:enabled"));
      const idx = list.indexOf(document.activeElement as HTMLElement);
      const next = list[idx + (e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1)];
      e.stopImmediatePropagation();
      e.preventDefault();
      next?.focus();
    }
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      if (el.open) el.close();
    };
  }, [visible]);
  if (!visible) return null;
  return createPortal(
    <dialog
      ref={ref}
      data-bp-overlay
      style={isTvDevice() ? { fontSize: "1.3rem", width: "min(90vw,46rem)" } : undefined}
      aria-label={t("Devices and video processing")}
      onClose={() => {
        dolby?.(false);
        setDolby(undefined);
        setProblem(undefined);
      }}
      className="[&_button:focus-visible]:!bg-ink/15 [&_button:focus-visible]:!outline-none [&_button:focus-visible]:!shadow-[inset_0_0_0_3px_var(--color-accent)] [&_input:focus]:!outline-none [&_input:focus]:!shadow-[inset_0_0_0_3px_var(--color-accent)] m-auto max-h-[85vh] w-[min(94vw,38rem)] overflow-y-auto rounded-3xl border border-edge bg-surface px-5 pb-5 text-ink shadow-2xl backdrop:bg-black/70"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-surface py-4">
        <h2 className="text-xl font-bold">
          {dolby ? "Dolby Vision" : t("Devices and video processing")}
        </h2>
        <button aria-label={t("Close")} className={action} onClick={() => ref.current?.close()}>
          <X size={18} />
        </button>
      </header>
      {dolby ? (
        <div className="space-y-4">
          <p>{t("Processing converts Dolby Vision to HDR10 for this video.")}</p>
          <div className="flex flex-wrap gap-3">
            <button className={action} onClick={() => ref.current?.close()}>
              {t("Keep Dolby Vision")}
            </button>
            <button
              className={action}
              onClick={() => {
                dolby(true);
                ref.current?.close();
              }}
            >
              HDR10
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p role="alert">
            {problem === "offline"
              ? t("Processor offline")
              : problem === "sync"
                ? t("No reliable subtitle match")
                : t("Video processing failed")}
          </p>
          {problem === "offline" && !isBigPictureActive() && (
            <p className="text-ink-muted">
              {t(
                "Enable network sharing on your processor. Keep both devices on the same trusted network.",
              )}
            </p>
          )}
          <button
            className={action}
            onClick={() => {
              ref.current?.close();
              openDevices();
            }}
          >
            {t("nav.devices")}
          </button>
        </div>
      )}
    </dialog>,
    document.body,
  );
}
