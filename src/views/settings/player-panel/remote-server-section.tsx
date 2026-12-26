import { Server } from "lucide-react";
import { legacyServerPinned, normalizeServerUrl, serverHost } from "@/lib/devices/device-cards";
import { configureDevices, useDevices } from "@/lib/devices/network";
import { useView } from "@/lib/view";
import { Check, Loader2, Wifi, X } from "../icons";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@/lib/settings";
import { t as tr } from "@/lib/i18n";
import { useT } from "@/lib/i18n";
import { fetchFromServer, isStreamServerReply } from "@/lib/stremio-server";
import { Section, ToggleRow } from "../shared";
import { ROW_ACTION, ROW_DESC, SettingGroup, SettingRow } from "../kit";
import { BADGE_BASE } from "./choice";

type TestResult = { ok: boolean; message: string };

const FIELD =
  "h-11 w-full max-w-[520px] min-w-0 rounded-[10px] border border-edge-soft bg-elevated px-4 font-mono text-[16.5px] text-ink outline-none placeholder:text-ink-subtle/55 focus-visible:border-edge focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const PILL = {
  off: { label: "Not set", dot: "bg-ink-subtle", chip: "bg-elevated text-ink-subtle" },
  checking: { label: "Checking", dot: "bg-ink-subtle", chip: "bg-elevated text-ink-subtle" },
  connected: { label: "Connected", dot: "bg-success", chip: "bg-elevated text-success" },
  unreachable: { label: "Unreachable", dot: "bg-danger", chip: "bg-elevated text-danger" },
};

const TEST_TIMEOUT_MS = 1500;

async function probeServer(url: string): Promise<TestResult> {
  const started = performance.now();
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), TEST_TIMEOUT_MS);
  try {
    const res = await fetchFromServer(
      `${url}/settings`,
      { method: "GET", signal: ctrl.signal },
      TEST_TIMEOUT_MS,
    );
    if (!(await isStreamServerReply(res)))
      return {
        ok: false,
        message: tr("The server answered with status {status}. Is that a streaming server?", {
          status: res.status,
        }),
      };
    const ms = Math.max(1, Math.round(performance.now() - started));
    return { ok: true, message: tr("The server responded in {ms} ms.", { ms }) };
  } catch {
    return {
      ok: false,
      message: tr(
        "Could not reach the server within 1.5 seconds. Check the address and that the server machine is online.",
      ),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function RemoteServerSection() {
  const { setView } = useView();
  const t = useT();
  return (
    <Section title={t("Remote streaming server")}>
      <button className={ROW_ACTION} onClick={() => setView("devices")}>
        {t("nav.devices")}
      </button>
    </Section>
  );
}

export function ExternalServerCard() {
  const { settings } = useSettings();
  const { options } = useDevices();
  const t = useT();
  const [editing, setEditing] = useState(false);
  const saved = settings.remoteStreamServerUrl;
  if (!saved) return null;
  const pinned = legacyServerPinned(options);
  const name = serverHost(saved);
  return (
    <article
      className={`flex min-w-0 flex-col overflow-hidden rounded-3xl border border-edge-soft bg-surface ${editing ? "col-span-full" : ""}`}
    >
      <div className="grid h-40 place-items-center bg-gradient-to-b from-raised/70 to-transparent">
        <Server aria-hidden size={84} strokeWidth={1.25} className="text-accent" />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5">
        <h2 className="truncate text-lg font-semibold">{name}</h2>
        <p className="mb-3 mt-1 text-sm text-ink-muted">Stremio</p>
        <ToggleRow
          label={t("devices.useP2p")}
          value={options.useLegacyServer && !pinned}
          lockReason={pinned ? t("devices.prefer") : undefined}
          onChange={(useLegacyServer) => configureDevices({ useLegacyServer })}
        />
        <div className="mt-auto pt-5">
          <button
            type="button"
            className={ROW_ACTION}
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? t("Close") : t("Settings")}
          </button>
        </div>
        {editing && (
          <div className="mt-5">
            <ServerConnection />
          </div>
        )}
      </div>
    </article>
  );
}
export function ServerConnection({ onAdded }: { onAdded?: () => void } = {}) {
  const { settings, update } = useSettings();
  const t = useT();
  const saved = settings.remoteStreamServerUrl;
  const [draft, setDraft] = useState(saved);
  const [reach, setReach] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const requestRef = useRef(0);

  useEffect(() => setDraft(saved), [saved]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    setReach(null);
    setResult(null);
    setTesting(false);
    if (saved) {
      void probeServer(saved).then((r) => {
        if (requestRef.current === requestId) setReach(r.ok);
      });
    }
    return () => {
      requestRef.current++;
    };
  }, [saved]);

  const commit = () => {
    const normalized = normalizeServerUrl(draft);
    setDraft(normalized);
    if (normalized !== saved) update({ remoteStreamServerUrl: normalized });
    if (onAdded && normalized) {
      configureDevices({ useLegacyServer: true });
      onAdded();
    }
  };

  const test = async () => {
    if (!saved || testing) return;
    const requestId = ++requestRef.current;
    setTesting(true);
    setResult(null);
    try {
      const r = await probeServer(saved);
      if (requestRef.current !== requestId) return;
      setResult(r);
      setReach(r.ok);
    } finally {
      if (requestRef.current === requestId) setTesting(false);
    }
  };

  const pill = !saved
    ? PILL.off
    : reach === null
      ? PILL.checking
      : reach
        ? PILL.connected
        : PILL.unreachable;

  return (
    <Section
      title="Stremio"
      subtitle={t(
        "Point Harbor at a streaming server on another machine, like the Stremio service on a home server. P2P streams download and play from that machine instead of this one.",
      )}
    >
      <SettingGroup label={t("Connection")}>
        <SettingRow
          wide
          label={
            <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0">{t("Server address")}</span>
              <span className={`${BADGE_BASE} gap-1.5 ${pill.chip}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${pill.dot}`} />
                {t(pill.label)}
              </span>
            </span>
          }
          desc={t("The address of the streaming server, including its port.")}
        >
          <span className="flex w-full flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
              }}
              onBlur={onAdded ? undefined : commit}
              placeholder="http://192.168.1.50:11470"
              spellCheck={false}
              autoComplete="off"
              aria-label={t("Server address")}
              className={FIELD}
            />
            {onAdded && (
              <button
                className={ROW_ACTION}
                type="button"
                disabled={!draft.trim()}
                onClick={commit}
              >
                {t("Add")}
              </button>
            )}
            {saved && (
              <button
                type="button"
                aria-label={t("Forget remote streaming server")}
                onClick={() => update({ remoteStreamServerUrl: "" })}
                className={ROW_ACTION}
              >
                {t("Forget")}
              </button>
            )}
          </span>
        </SettingRow>

        {saved && (
          <ToggleRow
            label={t("Use exclusively (never fall back to local)")}
            sub={t(
              "If the remote server is unavailable, stop playback instead of streaming over P2P from this device.",
            )}
            value={settings.remoteStreamServerStrict}
            onChange={(v) => update({ remoteStreamServerStrict: v })}
          />
        )}

        {saved && (
          <SettingRow
            label={t("Test connection")}
            desc={t("Check whether this device can reach the saved server address.")}
          >
            <button
              type="button"
              aria-label={
                testing ? t("Testing remote streaming server") : t("Test remote streaming server")
              }
              onClick={testing ? undefined : () => void test()}
              disabled={testing}
              aria-disabled={testing}
              className={`${ROW_ACTION}${testing ? " pointer-events-none opacity-45" : ""}`}
            >
              {testing ? (
                <Loader2 size={16} strokeWidth={1.9} className="animate-spin" />
              ) : (
                <Wifi size={16} strokeWidth={1.9} />
              )}
              {testing ? t("Testing") : t("Run test")}
            </button>
          </SettingRow>
        )}

        {saved && result && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2.5 rounded-[10px] bg-elevated px-4 py-3"
          >
            <span className={`mt-[2px] shrink-0 ${result.ok ? "text-success" : "text-danger"}`}>
              {result.ok ? (
                <Check size={18} strokeWidth={2.4} />
              ) : (
                <X size={18} strokeWidth={2.4} />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span
                className={`text-[16.5px] font-medium leading-[24px] ${
                  result.ok ? "text-ink" : "text-danger"
                }`}
              >
                {result.ok ? t("Server reachable") : t("Test failed")}
              </span>
              <span className={`max-w-[66ch] ${ROW_DESC}`}>{result.message}</span>
            </span>
          </div>
        )}
      </SettingGroup>
    </Section>
  );
}
