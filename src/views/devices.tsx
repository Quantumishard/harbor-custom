import { isTauri } from "@tauri-apps/api/core";
import { useRef, useState } from "react";
import { Check, ChevronRight, Plus, Settings, Server } from "lucide-react";
import { deviceIcon } from "@/components/device-icon";
import { useParental } from "@/lib/parental";
import { ParentalPinModal } from "@/components/parental-pin-modal";
import { useSettings } from "@/lib/settings";
import {
  ExternalServerCard,
  ServerConnection,
} from "./settings/player-panel/remote-server-section";
import { Dropdown } from "@/components/dropdown";
import { DeviceToggle, PairDevice } from "@/components/device-center";
import { supportsAccountPairing } from "@/lib/devices/account-pairing";
import { connectDevice, forgetDevice, useDeviceCards } from "@/lib/devices/device-cards";
import { setDeviceRole, configureDevices, useDevices } from "@/lib/devices/network";
import { useT } from "@/lib/i18n";
import { isTvDevice } from "@/lib/platform";
import { useScrollMemory, useView } from "@/lib/view";

const action =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-raised px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-edge-soft focus-visible:ring-2 focus-visible:ring-accent";

export default function DevicesView({ active }: { active: boolean }) {
  const { locked, unlock } = useParental();
  const { setView } = useView();
  if (locked)
    return active ? (
      <ParentalPinModal
        mode={{ kind: "unlock", onUnlock: () => {}, onCancel: () => setView("home") }}
        verify={unlock}
      />
    ) : null;
  return <DeviceGrid active={active} />;
}

function DeviceGrid({ active }: { active: boolean }) {
  const t = useT();
  const pairedOn = (at: number) => new Date(at).toLocaleDateString();
  const scrollRef = useRef<HTMLElement>(null);
  useScrollMemory("devices", scrollRef, active);
  const { openSettings } = useView();
  const devices = useDevices();
  const { options } = devices;
  const cards = useDeviceCards();
  const [externalForm, setExternalForm] = useState<"harbor" | "stremio">();
  const { settings, update } = useSettings();
  const connectionsOff = isTauri() && !settings.remoteControlEnabled;
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  return (
    <main
      ref={scrollRef}
      className="min-w-0 flex-1 overflow-y-auto bg-canvas px-5 pb-32 pt-[max(6rem,var(--harbor-floating-back-space,0px))] text-ink sm:px-8 lg:px-12 lg:pt-[max(7rem,var(--harbor-floating-back-space,0px))]"
    >
      <div className="mx-auto max-w-6xl">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-[28px] font-semibold tracking-tight">{t("nav.devices")}</h1>
          <button
            aria-expanded={adding}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-canvas transition-opacity hover:opacity-85"
            onClick={() => setAdding(!adding)}
          >
            <Plus size={18} className={adding ? "rotate-45" : ""} />
            {adding ? t("Cancel") : t("Pair device")}
          </button>
        </header>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-edge-soft bg-surface px-5 py-3 font-medium">
          {t("devices.engine")}
          <Dropdown
            ariaLabel={t("devices.engine")}
            value={!options.process && options.engine === "auto" ? "auto" : ""}
            disabled={options.process && options.processingPeers.length > 0}
            onChange={(engine) => configureDevices({ engine })}
            options={[
              { value: "", label: t("devices.prefer") },
              { value: "auto", label: t("devices.autoEngine") },
            ]}
            className="w-full sm:w-72"
          />
        </div>
        {supportsAccountPairing() && (
          <div className="mb-6 rounded-2xl border border-edge-soft bg-surface px-1 py-1">
            {/* Devices paired through the account stay offline while this is off. */}
            {isTauri() && (
              <>
                <DeviceToggle
                  label={t("Connect with other devices")}
                  value={settings.remoteControlEnabled}
                  change={(remoteControlEnabled) => update({ remoteControlEnabled })}
                />
                <p className="px-4 pb-3 text-sm text-ink-muted">
                  {t("Pairing, remote control and playing through another device.")}
                </p>
              </>
            )}
            <DeviceToggle
              label={t("devices.syncPairings")}
              value={options.syncPairings}
              change={(syncPairings) => configureDevices({ syncPairings })}
            />
            <p className="px-4 pb-3 text-sm text-ink-muted">{t("devices.syncPairingsHint")}</p>
          </div>
        )}
        {adding && active && (
          <div className="mb-6 rounded-2xl border border-edge-soft bg-surface p-2">
            <PairDevice onAdded={() => setAdding(false)} />
          </div>
        )}
        {[false, true].map((external) => (
          <section key={String(external)}>
            {external && (
              <>
                <header className="mb-4 mt-10 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-2xl font-semibold">{t("devices.external")}</h2>
                  <button
                    className={action}
                    aria-expanded={!!externalForm}
                    onClick={() => setExternalForm(externalForm ? undefined : "harbor")}
                  >
                    <Plus size={18} className={externalForm ? "rotate-45" : ""} />
                    {externalForm ? t("Cancel") : t("Add")}
                  </button>
                </header>
                <p className="mb-4 text-ink-muted">{t("devices.streamScope")}</p>
                {externalForm && active && (
                  <div className="mb-5 rounded-2xl bg-surface p-2">
                    {!settings.remoteStreamServerUrl && (
                      <div className="mx-3 my-2 inline-flex rounded-full bg-raised p-1">
                        {(["harbor", "stremio"] as const).map((kind) => (
                          <button
                            className="min-h-11 rounded-full px-5 text-sm font-semibold aria-pressed:bg-accent aria-pressed:text-canvas"
                            key={kind}
                            aria-pressed={externalForm === kind}
                            onClick={() => setExternalForm(kind)}
                          >
                            {kind === "harbor" ? "Harbor" : "Stremio"}
                          </button>
                        ))}
                      </div>
                    )}
                    {externalForm === "harbor" ? (
                      <PairDevice external onAdded={() => setExternalForm(undefined)} />
                    ) : (
                      <div className="p-3">
                        <ServerConnection onAdded={() => setExternalForm(undefined)} />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22.5rem),1fr))] gap-5">
              {cards
                .filter((card) => card.external === external)
                .map((card) => {
                  const { id, name, connected, processing, p2p, manageHost } = card;
                  const local = !id;
                  const Icon = external ? Server : deviceIcon(card.platform);
                  return (
                    <article
                      key={id}
                      className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-edge-soft bg-surface"
                    >
                      <div className="relative grid h-40 place-items-center bg-gradient-to-b from-raised/70 to-transparent">
                        <div
                          className="absolute inset-0"
                          style={{
                            background:
                              "radial-gradient(ellipse at center,var(--color-accent-soft),transparent 68%)",
                          }}
                        />
                        <Icon
                          aria-hidden
                          size={84}
                          strokeWidth={1.25}
                          className={
                            local || connected ? "relative text-accent" : "relative text-ink-muted"
                          }
                        />
                      </div>
                      <div className="flex flex-1 flex-col px-5 pb-5">
                        <h2 className="truncate text-lg font-semibold" title={name}>
                          {name}
                        </h2>
                        <p className="mt-1 flex items-center gap-2 text-sm text-ink-muted">
                          {local ? (
                            <Check size={16} className="text-accent" />
                          ) : (
                            <span
                              className={`size-2 rounded-full ${connected ? "bg-emerald-400" : "bg-ink-subtle"}`}
                            />
                          )}
                          {local
                            ? t("devices.local")
                            : connected
                              ? t("Connected")
                              : connectionsOff && !external && !card.dials
                                ? t("devices.connectionsOff")
                                : t(card.unpaired ? "devices.unpaired" : "Offline")}
                        </p>
                        {card.syncedAt !== undefined && (
                          <p className="mt-1 text-sm text-ink-subtle">
                            {confirm === id
                              ? t("devices.forgetEverywhereHint")
                              : t("devices.accountPairedOn", { date: pairedOn(card.syncedAt) })}
                          </p>
                        )}
                        {(card.showProcessing || card.showP2p) && (
                          <div className="mt-3 border-t border-edge-soft">
                            {card.showProcessing && (
                              <DeviceToggle
                                label={t("devices.useProcessing")}
                                value={processing}
                                change={(v) => setDeviceRole(id, "processing", v)}
                              />
                            )}
                            {card.showP2p && (
                              <DeviceToggle
                                label={t("devices.useP2p")}
                                value={p2p}
                                disabled={processing}
                                change={(v) => setDeviceRole(id, "p2p", v)}
                              />
                            )}
                          </div>
                        )}
                        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                          {local ? (
                            <button className={action} onClick={() => openSettings("remotes")}>
                              <Settings size={16} />
                              {t("Devices and video processing")}
                            </button>
                          ) : confirm === id ? (
                            <>
                              <button className={action} onClick={() => setConfirm(undefined)}>
                                {t("Cancel")}
                              </button>
                              <button
                                className={action + " text-danger"}
                                onClick={() => {
                                  forgetDevice(id, devices);
                                  setConfirm(undefined);
                                }}
                              >
                                {card.syncedAt !== undefined ? (
                                  t("devices.forgetHere")
                                ) : (
                                  <>
                                    {t("Forget")} <span className="max-w-32 truncate">{name}</span>
                                  </>
                                )}
                              </button>
                              {card.syncedAt !== undefined && (
                                <button
                                  className={action + " text-danger"}
                                  onClick={() => {
                                    forgetDevice(id, devices, true);
                                    setConfirm(undefined);
                                  }}
                                >
                                  {t("devices.forgetEverywhere")}
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              {!external && card.remote && (
                                <button
                                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-canvas hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent"
                                  onClick={() =>
                                    window.dispatchEvent(
                                      new CustomEvent("harbor:paired-remote", { detail: id }),
                                    )
                                  }
                                >
                                  {t("Remote")}
                                </button>
                              )}
                              {!external && manageHost !== undefined && !isTvDevice() && (
                                <button
                                  className={action}
                                  onClick={() =>
                                    openSettings(undefined, undefined, undefined, {
                                      id,
                                      host: manageHost,
                                      name,
                                    })
                                  }
                                >
                                  {t("Settings")}
                                  <ChevronRight size={15} />
                                </button>
                              )}
                              {card.canConnect && (
                                <button
                                  className={action}
                                  onClick={() => connectDevice(id, options)}
                                >
                                  {t("Connect")}
                                </button>
                              )}
                              <button
                                className={action + " text-ink-muted hover:text-ink"}
                                onClick={() => setConfirm(id)}
                              >
                                {t("Forget")}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              {external && settings.remoteStreamServerUrl && <ExternalServerCard />}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
