import { DevicePanel } from "@/components/device-center";
import { usesAndroidMpv } from "@/lib/platform";
import { ensureDesktopNotifyPermission } from "@/lib/calendar";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RotateCw } from "./icons";
import { invoke } from "@tauri-apps/api/core";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { WEB_PORT, webUiUrl } from "@/lib/remote/protocol";
import { ROW_ACTION, ROW_DESC } from "./kit";
import { Section, ToggleRow } from "./shared";
import { isTauri } from "./player-panel/internals";
import { RemoteCard } from "./remotes-panel/remote-card";
import { PairedComputersSection } from "./remotes-panel/paired-computers";
import type { DeviceKind } from "./remotes-panel/device-art";

export function RemotesPanel() {
  const t = useT();
  const { settings, update } = useSettings();
  const [lanIp, setLanIp] = useState<string | null | undefined>(undefined);
  const [denied, setDenied] = useState(false);
  const [webError, setWebError] = useState(false);
  const [retry, setRetry] = useState(0);
  const aliveRef = useRef(true);

  const enabled = settings.serveWebUi || settings.remoteControlEnabled;

  useEffect(() => {
    if (!isTauri) return;
    aliveRef.current = true;
    void invoke<string | null>("lan_ip")
      .then((ip) => {
        if (aliveRef.current) setLanIp(ip ?? null);
      })
      .catch(() => {
        if (aliveRef.current) setLanIp(null);
      });
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!isTauri || !enabled) {
      setWebError(false);
      return;
    }
    setWebError(false);
    const timer = window.setTimeout(() => {
      void invoke<boolean>("web_serve_status")
        .then((ok) => {
          if (!cancelled) setWebError(!ok);
        })
        .catch(() => {
          if (!cancelled) setWebError(true);
        });
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, retry]);

  if (!isTauri) {
    return <DevicePanel />;
  }

  const lan = (path: string) => (lanIp ? webUiUrl(lanIp, path, null) : null);
  const local = (path: string) => webUiUrl("127.0.0.1", path, null);
  const probed = lanIp !== undefined;

  const cards: Array<{ kind: DeviceKind; title: string; blurb: string; path: string }> = [
    {
      kind: "web",
      title: t("Harbor in a browser"),
      blurb: t(
        "This exact install, served as a web app. Open it on a phone, laptop or TV browser and it streams through this computer.",
      ),
      path: "",
    },
  ];

  return (
    <>
      <DevicePanel showServer={false} />
      <Section
        title={t("Harbor on other devices")}
        subtitle={t(
          "Connect this Harbor with your phone, TV and other computers on the same Wi-Fi.",
        )}
      >
        <ToggleRow
          label={t("Connect with other devices")}
          sub={t("Pairing, remote control and playing through another device.")}
          value={settings.remoteControlEnabled}
          onChange={(remoteControlEnabled) => update({ remoteControlEnabled })}
        />

        {usesAndroidMpv() && (
          <ToggleRow
            label={t("Run in the background")}
            sub={denied ? t("Allow notifications") : t("Remote access, recording and alerts")}
            value={settings.androidBackground}
            onChange={async (v) => {
              const granted = !v || (await ensureDesktopNotifyPermission());
              setDenied(!granted);
              if (granted) update({ androidBackground: v });
            }}
          />
        )}
        <ToggleRow
          label={t("Harbor in a browser")}
          sub={t("Lets any device on your Wi-Fi open this Harbor as a web page.")}
          value={settings.serveWebUi}
          onChange={(serveWebUi) => update({ serveWebUi })}
        />
        {webError && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-[10px] bg-elevated px-4 py-3"
          >
            <AlertTriangle size={18} strokeWidth={2.2} className="mt-[2px] shrink-0 text-danger" />
            <p className="min-w-0 flex-1 text-[15.5px] font-normal leading-[22px] text-danger">
              {t(
                "Harbor's remote server isn't responding on port {WEB_PORT}. Check that the desktop server is running, or turn this setting off and on to restart it.",
                { WEB_PORT: String(WEB_PORT) },
              )}
            </p>
            <button type="button" onClick={() => setRetry((v) => v + 1)} className={ROW_ACTION}>
              <RotateCw size={17} />
              {t("Check again")}
            </button>
          </div>
        )}

        {!settings.serveWebUi && (
          <p className={`max-w-[70ch] ${ROW_DESC}`}>
            {t("Flip the switch above and the addresses and scan codes appear here.")}
          </p>
        )}
      </Section>

      {settings.serveWebUi &&
        cards.map((c) => (
          <RemoteCard
            key={c.path}
            kind={c.kind}
            title={c.title}
            blurb={c.blurb}
            lanUrl={lan(c.path)}
            localUrl={local(c.path)}
            probed={probed}
          />
        ))}

      <PairedComputersSection />
    </>
  );
}
