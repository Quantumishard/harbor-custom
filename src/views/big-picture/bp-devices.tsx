import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { RemoteCommand, RemoteNavKey } from "@/lib/remote/protocol";
import { Server } from "lucide-react";
import { DeviceToggle, PairDevice } from "@/components/device-center";
import { deviceIcon } from "@/components/device-icon";
import { popBigPicture } from "@/lib/big-picture";
import { supportsAccountPairing } from "@/lib/devices/account-pairing";
import {
  connectDevice,
  forgetDevice,
  legacyServerPinned,
  normalizeServerUrl,
  validServerAddress,
  serverHost,
  useDeviceCards,
  type DeviceCard,
} from "@/lib/devices/device-cards";
import { configureDevices, setDeviceRole, useDevices } from "@/lib/devices/network";
import { useTvPairing } from "@/lib/devices/tv-pairing";
import { isWebOsTv } from "@/lib/platform";
import { useParental } from "@/lib/parental";
import { useActiveKid, useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { SFX } from "@/lib/sfx";
import { pushBpBack } from "./bp-back";
import { useBpT } from "./bp-i18n";
import { BpWhoPin } from "./bp-who-is-watching-pin";
import { BP_ROW_FLUSH } from "./onboarding/bp-step-parts";
import { BpOnboardField } from "./onboarding/bp-onboard-field";
import { bpFirstVisible } from "./bp-visible";
import { useBpPageModal } from "./use-bp-page-modal";
import { currentBpFocus, recoverBpFocus, setBpFocus } from "./use-bp-focus";

// Rows get their block margin from a shorthand in the token sheet, so theirs need the ! below.
const PAGE =
  "h-full overflow-y-auto px-[var(--bp-gutter)] pb-[calc(var(--bp-hint-h)+24px)] pt-[var(--bp-page-top)] text-[clamp(15px,2vh,22px)] text-ink [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const GRID = "grid grid-cols-3 gap-[clamp(12px,1.3vw,26px)]";
const PANEL = "rounded-[var(--bp-r-md)] border border-[var(--bp-edge)] bg-[var(--bp-panel)]";
// The shared pairing form is sized for a desktop page.
const PAIR_FORM =
  "[&_button]:!text-[1em] [&_div]:!text-[1em] [&_input]:!text-[1em] [&_p]:!text-[1em] [&_form]:!gap-3 [&_form_button]:!px-[clamp(16px,1.6vw,30px)] [&_form_input]:!px-[clamp(16px,1.6vw,30px)] [&_[data-bp-focus=true]_span]:!text-[color:inherit]";
const HEADING = "font-display text-[clamp(22px,3.2vh,40px)] font-semibold leading-tight";

type Form = "pair" | "harbor" | "stremio";

function Action({
  label,
  onPress,
  pressed,
  autofocus,
  danger,
  disabled,
  name,
}: {
  label: ReactNode;
  onPress: () => void;
  pressed?: boolean;
  autofocus?: boolean;
  danger?: boolean;
  disabled?: boolean;
  name?: string;
}) {
  return (
    <button
      type="button"
      data-bp-focusable
      data-bp-chip
      data-bp-autofocus={autofocus ? "true" : undefined}
      data-device-action={name}
      data-bp-disabled={disabled ? "true" : undefined}
      aria-disabled={disabled}
      aria-pressed={pressed}
      onClick={() => {
        if (disabled) return;
        SFX.click();
        onPress();
      }}
      className={`aria-disabled:opacity-50 flex h-[clamp(46px,6vh,64px)] min-w-0 shrink-0 items-center justify-center rounded-[var(--bp-r-sm)] border px-[clamp(16px,1.6vw,30px)] font-semibold ${
        pressed
          ? "border-transparent bg-[var(--bp-on)]"
          : "border-[var(--bp-edge-2)] bg-[var(--bp-glass)]"
      } ${danger ? "text-danger" : "text-ink"}`}
    >
      <span className="truncate text-[color:inherit]">{label}</span>
    </button>
  );
}

function Card({
  icon: Icon,
  name,
  status,
  on,
  children,
}: {
  icon: typeof Server;
  name: string;
  status: string;
  on: boolean;
  children?: ReactNode;
}) {
  return (
    <article className={`${PANEL} flex min-w-0 flex-col p-[clamp(14px,1.4vw,28px)]`}>
      <div className="flex min-w-0 items-center gap-[clamp(12px,1.2vw,22px)]">
        <Icon
          aria-hidden
          strokeWidth={1.4}
          className={`size-[clamp(44px,6.4vh,76px)] shrink-0 ${on ? "text-accent" : "text-ink-muted"}`}
        />
        <div className="min-w-0">
          <h3 className="truncate text-[clamp(17px,2.4vh,28px)] font-bold">{name}</h3>
          <p className="truncate text-ink-muted">{status}</p>
        </div>
      </div>
      {children}
    </article>
  );
}

export function BpDevices() {
  const t = useBpT();
  const { locked, unlock } = useParental();
  const { activeProfile } = useProfiles();
  if (!locked) return <DevicesPage />;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 pt-[var(--bp-page-top)]">
      <h2 className="sr-only">{t("nav.devices")}</h2>
      {activeProfile && (
        <BpWhoPin
          profile={activeProfile}
          verify={unlock}
          onCancel={popBigPicture}
          onSuccess={() => {}}
        />
      )}
    </div>
  );
}

/** Keeps this TV findable while the page is open and shows the code a computer has to type. */
function PairingCode() {
  const t = useBpT();
  const { pending, cancel } = useTvPairing();
  useEffect(
    () =>
      pending
        ? pushBpBack(() => {
            cancel();
            return true;
          })
        : undefined,
    [cancel, pending],
  );
  if (!pending) return null;
  const name = pending.peer.name || t("Another computer");
  return (
    <section
      role="status"
      data-bp-row
      style={BP_ROW_FLUSH}
      className={`${PANEL} !mb-8 flex flex-wrap items-center gap-x-[clamp(24px,3vw,60px)] gap-y-4 !p-[clamp(18px,1.8vw,36px)]`}
    >
      <div className="min-w-0 flex-1">
        <h3 className="text-[clamp(18px,2.6vh,30px)] font-bold">
          {t("Pair {name} with this Harbor?", { name })}
        </h3>
        <p className="mt-1 text-ink-muted">{t("devices.typeCodeOn", { name })}</p>
      </div>
      <p className="font-mono text-[clamp(34px,6vh,68px)] font-bold tracking-[0.12em]">
        {pending.code.slice(0, 4)}-{pending.code.slice(4)}
      </p>
      <Action name="cancel-code" label={t("Cancel")} onPress={cancel} />
    </section>
  );
}

function DevicesPage() {
  const t = useBpT();
  const devices = useDevices();
  const { options } = devices;
  const { settings, update } = useSettings();
  const connectionsOff = !isWebOsTv() && !settings.remoteControlEnabled;
  const cards = useDeviceCards();
  const kid = useActiveKid();
  const page = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<Form>();
  const [confirm, setConfirm] = useState<string>();
  const [address, setAddress] = useState("");
  const server = settings.remoteStreamServerUrl;

  // These presses replace the button under the ring, so name where it lands.
  const focusAction = useCallback((name: string) => {
    requestAnimationFrame(() => {
      const el = page.current?.querySelector<HTMLElement>(
        `[data-device-action="${CSS.escape(name)}"]`,
      );
      if (el) setBpFocus(el, { silent: true });
    });
  }, []);

  const closeForm = useCallback(() => {
    focusAction(form === "pair" ? "pair" : "external");
    setForm(undefined);
    setAddress("");
  }, [focusAction, form]);

  const closeConfirm = useCallback(() => {
    if (confirm !== undefined) focusAction(`forget:${confirm}`);
    setConfirm(undefined);
  }, [confirm, focusAction]);

  useEffect(
    () =>
      pushBpBack(() => {
        if (confirm !== undefined) {
          closeConfirm();
          return true;
        }
        if (form) {
          closeForm();
          return true;
        }
        return false;
      }),
    [closeConfirm, closeForm, confirm, form],
  );

  const askForget = (id: string) => {
    setConfirm(id);
    focusAction("keep");
  };

  const forgetButtons = (
    id: string,
    name: string,
    forget: () => void,
    forgetEverywhere?: () => void,
  ) =>
    confirm === id ? (
      <>
        <Action name="keep" label={t("Cancel")} onPress={closeConfirm} />
        <Action
          danger
          label={forgetEverywhere ? t("devices.forgetHere") : `${t("Forget")} ${name}`}
          onPress={() => {
            forget();
            setConfirm(undefined);
            focusAction("pair");
          }}
        />
        {forgetEverywhere && (
          <Action
            danger
            label={t("devices.forgetEverywhere")}
            onPress={() => {
              forgetEverywhere();
              setConfirm(undefined);
              focusAction("pair");
            }}
          />
        )}
      </>
    ) : (
      <Action name={`forget:${id}`} label={t("Forget")} onPress={() => askForget(id)} />
    );

  const deviceCard = (card: DeviceCard) => {
    const { id, name } = card;
    return (
      <Card
        key={id}
        icon={card.external ? Server : deviceIcon(card.platform)}
        name={name}
        status={
          !id
            ? t("devices.local")
            : card.connected
              ? t("Connected")
              : connectionsOff && !card.external && !card.dials
                ? t("devices.connectionsOff")
                : t(card.unpaired ? "devices.unpaired" : "Offline")
        }
        on={!id || card.connected}
      >
        {card.syncedAt !== undefined && (
          <p className="mt-1 text-[0.85em] text-ink-muted">
            {confirm === id
              ? t("devices.forgetEverywhereHint")
              : t("devices.accountPairedOn", {
                  date: new Date(card.syncedAt).toLocaleDateString(),
                })}
          </p>
        )}
        {(card.showProcessing || card.showP2p) && (
          <div className="mt-3">
            {card.showProcessing && (
              <DeviceToggle
                label={t("devices.useProcessing")}
                value={card.processing}
                change={(on) => setDeviceRole(id, "processing", on)}
              />
            )}
            {card.showP2p && (
              <DeviceToggle
                label={t("devices.useP2p")}
                value={card.p2p}
                disabled={card.processing}
                change={(on) => setDeviceRole(id, "p2p", on)}
              />
            )}
          </div>
        )}
        {id && (
          <div
            // Equal widths, so Left and Right leave the choices for the next card.
            className={`mt-auto flex gap-3 pt-5 ${confirm === id ? "flex-col" : "flex-wrap"}`}
          >
            {!kid && !card.external && card.remote && confirm !== id && (
              <Action
                label={t("Remote")}
                onPress={() =>
                  window.dispatchEvent(new CustomEvent("harbor:paired-remote", { detail: id }))
                }
              />
            )}
            {card.canConnect && confirm !== id && (
              <Action
                label={t("Connect")}
                onPress={() => {
                  connectDevice(id, options);
                  focusAction(`forget:${id}`);
                }}
              />
            )}
            {forgetButtons(
              id,
              name,
              () => forgetDevice(id, devices),
              card.syncedAt === undefined ? undefined : () => forgetDevice(id, devices, true),
            )}
          </div>
        )}
      </Card>
    );
  };

  const url = normalizeServerUrl(address);
  const valid = validServerAddress(address);
  const saveServer = () => {
    if (!valid) return;
    update({ remoteStreamServerUrl: url });
    configureDevices({ useLegacyServer: true });
    closeForm();
  };

  const pinned = legacyServerPinned(options);
  const processorChosen = options.process && options.processingPeers.length > 0;
  const autoEngine = !options.process && options.engine === "auto";
  const external = cards.filter((card) => card.external);

  return (
    <div ref={page} data-bp-scroll-y className={PAGE}>
      {isWebOsTv() && <PairingCode />}
      <header data-bp-row className="!mb-6 flex items-center gap-[clamp(18px,2vw,40px)]">
        <h2 className={HEADING}>{t("nav.devices")}</h2>
        <Action
          name="pair"
          autofocus
          label={form === "pair" ? t("Cancel") : t("Pair device")}
          onPress={() => (form === "pair" ? closeForm() : setForm("pair"))}
        />
      </header>

      {form === "pair" && (
        <div className={`${PANEL} ${PAIR_FORM} mb-6 p-3`}>
          <PairDevice onAdded={closeForm} />
        </div>
      )}

      <div className={GRID}>{cards.filter((card) => !card.external).map(deviceCard)}</div>

      {!processorChosen && (
        <div data-bp-row className="!mt-8 flex flex-wrap items-center gap-3">
          <span className="me-3 font-semibold">{t("devices.engine")}</span>
          <Action
            label={t("devices.prefer")}
            pressed={!autoEngine}
            onPress={() => configureDevices({ engine: "" })}
          />
          <Action
            label={t("devices.autoEngine")}
            pressed={autoEngine}
            onPress={() => configureDevices({ engine: "auto" })}
          />
        </div>
      )}

      {supportsAccountPairing() && (
        <div data-bp-row className="!mt-8">
          {/* Devices paired through the account stay offline while this is off. */}
          {!isWebOsTv() && (
            <>
              <DeviceToggle
                label={t("Connect with other devices")}
                value={settings.remoteControlEnabled}
                change={(remoteControlEnabled) => update({ remoteControlEnabled })}
              />
              <p className="px-4 pb-3 text-ink-muted">
                {t("Pairing, remote control and playing through another device.")}
              </p>
            </>
          )}
          <DeviceToggle
            label={t("devices.syncPairings")}
            value={options.syncPairings}
            change={(syncPairings) => configureDevices({ syncPairings })}
          />
          <p className="px-4 text-ink-muted">{t("devices.syncPairingsHint")}</p>
        </div>
      )}

      <header data-bp-row className="!mb-2 !mt-10 flex items-center gap-[clamp(18px,2vw,40px)]">
        <h2 className={HEADING}>{t("devices.external")}</h2>
        <Action
          name="external"
          label={form && form !== "pair" ? t("Cancel") : t("Add")}
          onPress={() => (form && form !== "pair" ? closeForm() : setForm("harbor"))}
        />
        {/* Beside Cancel, so Down can't step past the choice to the form. */}
        {form && form !== "pair" && !server && (
          <div className="flex gap-3">
            <Action label="Harbor" pressed={form === "harbor"} onPress={() => setForm("harbor")} />
            <Action
              label="Stremio"
              pressed={form === "stremio"}
              onPress={() => setForm("stremio")}
            />
          </div>
        )}
      </header>
      <p className="mb-5 text-ink-muted">{t("devices.streamScope")}</p>

      {form && form !== "pair" && (
        <div className={`${PANEL} mb-6 space-y-4 p-4`}>
          {form === "harbor" ? (
            <div className={PAIR_FORM}>
              <PairDevice external onAdded={closeForm} />
            </div>
          ) : (
            <>
              <BpOnboardField
                label={t("Server address")}
                value={address}
                placeholder="http://192.168.1.50:11470"
                active={address.length > 0}
                onChange={setAddress}
                onSubmit={saveServer}
              />
              {url && !valid && (
                <p role="status" className="text-danger">
                  {t("Enter a valid server address.")}
                </p>
              )}
              <div data-bp-row className="flex">
                <Action label={t("Add")} disabled={!valid} onPress={saveServer} />
              </div>
            </>
          )}
        </div>
      )}

      <div className={GRID}>
        {external.map(deviceCard)}
        {server && (
          <Card icon={Server} name={serverHost(server)} status="Stremio" on={!pinned}>
            <div className="mt-3">
              <DeviceToggle
                label={t("devices.useP2p")}
                value={options.useLegacyServer && !pinned}
                disabled={pinned}
                change={(useLegacyServer) => configureDevices({ useLegacyServer })}
              />
              <DeviceToggle
                label={t("Use exclusively (never fall back to local)")}
                value={settings.remoteStreamServerStrict}
                change={(remoteStreamServerStrict) => update({ remoteStreamServerStrict })}
              />
            </div>
            <div className="mt-auto flex flex-wrap gap-3 pt-5">
              {forgetButtons("stremio", serverHost(server), () =>
                update({ remoteStreamServerUrl: "" }),
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

export function BpRemoteControls({
  name,
  visible,
  setVisible,
  close,
  send,
  playing,
}: {
  name: string;
  visible: boolean;
  setVisible: (visible: boolean) => void;
  close: () => void;
  send: (command: RemoteCommand) => boolean;
  playing: boolean;
}) {
  const t = useBpT();
  const root = bpFirstVisible("[data-bp-root]");
  const modal = useBpPageModal();
  useEffect(() => {
    if (!visible || !root) return;
    const previous = currentBpFocus(root);
    const frame = requestAnimationFrame(() => recoverBpFocus(root));
    const off = pushBpBack(() => {
      setVisible(false);
      return true;
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
      requestAnimationFrame(() => {
        if (previous?.isConnected) setBpFocus(previous, { silent: true });
        else recoverBpFocus(root);
      });
    };
  }, [root, visible, setVisible]);
  if (!root) return null;
  const nav = (key: RemoteNavKey, label: string) => (
    <Action
      label={label}
      autofocus={key === "select"}
      onPress={() => send({ action: "nav", key })}
    />
  );
  return createPortal(
    visible ? (
      <div
        ref={modal}
        role="dialog"
        aria-modal="true"
        aria-label={t("Remote")}
        data-bp-dialog
        className="absolute inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-canvas text-[clamp(16px,2.4vh,28px)] text-ink"
      >
        <h2 className={HEADING}>{name}</h2>
        <div data-bp-row className="flex">
          {nav("up", t("Up"))}
        </div>
        <div data-bp-row className="flex gap-4">
          {nav("left", t("Left"))}
          {nav("select", t("Select"))}
          {nav("right", t("Right"))}
        </div>
        <div data-bp-row className="flex">
          {nav("down", t("Down"))}
        </div>
        <div data-bp-row className="flex gap-4">
          {nav("back", t("Back"))}
          <Action
            label={playing ? t("Pause") : t("Play")}
            onPress={() => send({ action: "togglePlayback" })}
          />
          <Action label={t("chrome.minimize")} onPress={() => setVisible(false)} />
          <Action label={t("Disconnect")} onPress={close} />
        </div>
      </div>
    ) : (
      <div className="absolute bottom-[12vh] end-[var(--bp-gutter)] z-[80]">
        <Action label={name} onPress={() => setVisible(true)} />
      </div>
    ),
    root,
  );
}
