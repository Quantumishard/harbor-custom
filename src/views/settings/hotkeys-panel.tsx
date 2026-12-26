import { useSubTabs } from "./sub-tabs";
import { Eye, EyeOff, Keyboard, RotateCcw, X } from "./icons";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  HOTKEYS,
  HOTKEY_MAP,
  HOTKEY_OFF,
  bindingsOverlap,
  digitGroup,
  digitModifier,
  effectiveBinding,
  eventToBinding,
  formatHotkeyBinding,
  hasPlayerTooltipHint,
  isBindingSet,
  isModifierOnly,
  isTypingTarget,
  sharesKeys,
  type HotkeyDef,
  type HotkeyId,
  type HotkeyScope,
} from "@/lib/hotkeys";
import { isBackKey } from "@/lib/keyboard-navigation/geometry";
import {
  CLIP_LENGTH_MAX_SEC,
  CLIP_LENGTH_MIN_SEC,
  CLIP_LENGTH_PRESETS,
  HALF_SPEED_MAX,
  HALF_SPEED_MIN,
  SEEK_STEP_MAX_SEC,
  SEEK_STEP_MIN_SEC,
  SPEED_STEP_MAX,
  SPEED_STEP_MIN,
  sanitizeClipLength,
  sanitizeHalfSpeedRate,
  sanitizeSeekStep,
  sanitizeSpeedStep,
} from "@/lib/seek-step";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { Section, ToggleRow } from "./shared";
import { ModalButton, ROW_DESC, SettingRow, SettingsModal } from "./kit";
import { SSection } from "./ui";
import { usePageActions } from "./page-actions";

type Tab = "keys" | "behaviour";

const BADGE =
  "inline-flex h-[22px] shrink-0 items-center rounded-[6px] px-2 text-[13px] font-bold uppercase leading-[17px] tracking-[0.72px]";

const GROUP_LABEL =
  "text-[13px] font-bold uppercase leading-[17px] tracking-[0.72px] text-ink-subtle";

const QUIET_ACTION =
  "flex h-11 shrink-0 items-center gap-1.5 rounded-[8px] px-3 text-[15.5px] font-semibold text-ink-subtle transition-colors hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const BINDING_CHIP =
  "flex h-11 min-w-[128px] shrink-0 items-center justify-center whitespace-nowrap rounded-[8px] border border-edge-soft bg-elevated px-4 text-[15.5px] font-semibold text-ink-muted";

const BINDING_BUTTON =
  "harbor-press-pop flex min-h-11 max-w-full min-w-[128px] items-center justify-center [overflow-wrap:anywhere] rounded-[8px] border border-edge-soft bg-elevated px-4 text-[15.5px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const BINDING_CAPTURING =
  "flex min-h-11 max-w-full min-w-[152px] items-center justify-center gap-2 [overflow-wrap:anywhere] rounded-[8px] border border-accent bg-accent-soft px-4 text-[15.5px] font-semibold text-accent";

const DPAD_KEYCODES = new Set([19, 20, 21, 22, 23]);

export function HotkeysPanel() {
  const [tab, setTab] = useState<Tab>("keys");
  const t = useT();
  const { settings, update } = useSettings();
  const overrides = settings.hotkeys ?? {};
  const [capturing, setCapturing] = useState<HotkeyId | null>(null);
  const [conflict, setConflict] = useState<{
    target: HotkeyId;
    existing: HotkeyId;
    binding: string;
  } | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const grouped = useMemo(() => {
    const scopes: Record<HotkeyScope, HotkeyDef[]> = { Global: [], Player: [], Manga: [] };
    for (const def of HOTKEYS) scopes[def.scope].push(def);
    return scopes;
  }, []);

  const setBinding = (id: HotkeyId, binding: string | null) => {
    const next = { ...overrides };
    if (binding === null || binding === HOTKEY_MAP[id].defaultBinding) delete next[id];
    else next[id] = binding;
    update({ hotkeys: next });
  };

  // Hidden tooltip keys count as customizations too, so Reset all brings every tooltip back.
  const resetAll = () => {
    setCapturing(null);
    setConflict(null);
    update({ hotkeys: {}, playerHotkeyTooltipHidden: [] });
  };

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      // A capture left running on the other tab must not take the keys typed
      // into its fields.
      if (isTypingTarget(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (isBackKey(e)) {
        setCapturing(null);
        setConflict(null);
        return;
      }
      if (DPAD_KEYCODES.has(e.keyCode)) return;
      if (isModifierOnly(e)) return;
      const binding = digitGroup(capturing) ? digitModifier(e) : eventToBinding(e);
      if (binding == null) return;
      const dupe = HOTKEYS.find(
        (h) =>
          h.id !== capturing &&
          sharesKeys(h.scope, HOTKEY_MAP[capturing].scope) &&
          bindingsOverlap(capturing, binding, h.id, effectiveBinding(h.id, overrides)),
      );
      if (dupe) {
        setConflict({ target: capturing, existing: dupe.id, binding });
        return;
      }
      setBinding(capturing, binding);
      setConflict(null);
      setCapturing(null);
    };
    window.addEventListener("keydown", onKey, true);
    document.documentElement.setAttribute("data-capturing-keys", "");
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.documentElement.removeAttribute("data-capturing-keys");
    };
  }, [capturing, overrides]);

  const bindingCount = Object.keys(overrides).length;
  const hiddenHints = settings.playerHotkeyTooltipHidden ?? [];
  const overrideCount = new Set([...Object.keys(overrides), ...hiddenHints]).size;

  usePageActions(
    tab === "keys" && overrideCount > 0
      ? [
          {
            id: "hotkeys-reset-all",
            label: t("Reset all ({n})", { n: overrideCount }),
            tone: "danger",
            onSelect: () => setResetOpen(true),
            icon: <RotateCcw size={18} strokeWidth={2.2} />,
          },
        ]
      : [],
    tab === "keys" && overrideCount > 0 ? "Resetting cannot be undone." : undefined,
  );

  useSubTabs(
    [
      { id: "keys", label: t("Shortcuts"), count: overrideCount },
      { id: "behaviour", label: t("Behaviour") },
    ],
    tab,
    (id) => setTab(id as Tab),
  );

  return (
    <div key={tab} className="harbor-cascade flex flex-col gap-10">
      <SettingsModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title={t("Reset keyboard shortcuts?")}
        sub={t("settings.hotkeys.resetCounts", {
          bindings: bindingCount,
          hints: hiddenHints.length,
        })}
        actions={
          <>
            <ModalButton ghost onClick={() => setResetOpen(false)}>
              {t("Keep my shortcuts")}
            </ModalButton>
            <ModalButton
              onClick={() => {
                resetAll();
                setResetOpen(false);
              }}
            >
              {t("Reset shortcuts")}
            </ModalButton>
          </>
        }
      >
        <p className={ROW_DESC}>{t("settings.hotkeys.resetEffects")}</p>
      </SettingsModal>
      {tab === "keys" && (
        <>
          <p className={`max-w-[70ch] ${ROW_DESC}`}>
            {t(
              "Click any binding to rebind it. Press Esc while capturing to cancel. Shift counts, so K and Shift+K can do different things.",
            )}
          </p>

          {(Object.keys(grouped) as HotkeyScope[]).map((scope) => {
            const defs = grouped[scope];
            if (defs.length === 0) return null;
            const subgroups = new Map<string, HotkeyDef[]>();
            for (const d of defs) {
              const g = d.group ?? "Other";
              const arr = subgroups.get(g) ?? [];
              arr.push(d);
              subgroups.set(g, arr);
            }
            return (
              <Section
                key={scope}
                title={t(scope)}
                subtitle={
                  scope === "Player"
                    ? t("Inside the playback view.")
                    : scope === "Manga"
                      ? t("In the manga reader.")
                      : t("Anywhere in Harbor.")
                }
              >
                {scope === "Player" && (
                  <ToggleRow
                    label={t("Show player shortcuts in tooltips")}
                    sub={t("Display player shortcuts in tooltips throughout the player.")}
                    value={settings.playerHotkeyTooltipsEnabled}
                    onChange={(value) => update({ playerHotkeyTooltipsEnabled: value })}
                  />
                )}
                {Array.from(subgroups.entries()).map(([groupName, items]) => (
                  <SSection key={groupName} label={t(groupName)}>
                    {items.map((def) => (
                      <HotkeyRow
                        key={def.id}
                        def={def}
                        binding={effectiveBinding(def.id, overrides)}
                        isCustom={def.id in overrides}
                        isTooltipHidden={settings.playerHotkeyTooltipHidden.includes(def.id)}
                        playerTooltipsEnabled={settings.playerHotkeyTooltipsEnabled}
                        isCapturing={capturing === def.id}
                        conflict={
                          conflict?.target === def.id
                            ? t("{key} is used for {action}. Press another key or cancel.", {
                                key: formatHotkeyBinding(conflict.target, conflict.binding),
                                action: t(HOTKEY_MAP[conflict.existing].label),
                              })
                            : undefined
                        }
                        onStartCapture={() => {
                          setConflict(null);
                          setCapturing(def.id);
                        }}
                        onRemove={() => setBinding(def.id, HOTKEY_OFF)}
                        onToggleTooltip={() => {
                          const hidden = settings.playerHotkeyTooltipHidden;
                          update({
                            playerHotkeyTooltipHidden: hidden.includes(def.id)
                              ? hidden.filter((id) => id !== def.id)
                              : [...hidden, def.id],
                          });
                        }}
                        onReset={() => setBinding(def.id, null)}
                        onCancel={() => {
                          setCapturing(null);
                          setConflict(null);
                        }}
                      />
                    ))}
                    {scope === "Global" && groupName === "Interface" && (
                      <ReadOnlyHotkeyRow
                        label={t("Adjust interface scale with wheel")}
                        description={t(
                          "Hold Ctrl or Cmd and scroll to resize Harbor's interface smoothly. This one cannot be changed.",
                        )}
                        binding="Ctrl / ⌘ + Scroll"
                      />
                    )}
                  </SSection>
                ))}
              </Section>
            );
          })}
        </>
      )}
      {tab === "behaviour" && (
        <>
          <Section
            title={t("Navigation")}
            subtitle={t("Move focus with the keyboard, like a TV remote.")}
          >
            <ToggleRow
              label={t("TV navigation")}
              sub={t(
                "Use the arrow keys and Enter to move focus through Harbor. Turn this off to keep arrow keys free and disable focus navigation everywhere.",
              )}
              value={settings.tvNavigation}
              onChange={(v) => update({ tvNavigation: v })}
            />
            <ToggleRow
              label={t("TV navigation in player")}
              sub={t(
                "Use arrows and Select/Space to move focus between player controls. Turn this off to keep arrows for seeking and Space for play/pause.",
              )}
              value={settings.playerTvNavigation}
              onChange={(v) => update({ playerTvNavigation: v })}
              lockReason={
                !settings.tvNavigation
                  ? t("Enable TV navigation above to use focus navigation in the player.")
                  : undefined
              }
            />
          </Section>

          <Section title={t("Behavior")} subtitle={t("How keys behave during playback.")}>
            <ToggleRow
              desktopOnly
              label={t("Esc exits fullscreen first")}
              sub={t(
                "When in fullscreen, Esc leaves fullscreen instead of closing the player. Press Esc again to close. Turn off to make Esc always close.",
              )}
              value={settings.playerEscExitsFullscreen}
              onChange={(v) => update({ playerEscExitsFullscreen: v })}
            />
            <ToggleRow
              label={t("Ask before leaving")}
              sub={t(
                'When Esc would close the player, show a quick confirm first. You can tick "Don\'t ask me again" in that prompt to always leave on Esc.',
              )}
              value={settings.playerConfirmLeave}
              onChange={(v) => update({ playerConfirmLeave: v })}
            />
            <SeekStepRow
              label={t("Seek step")}
              sub={t("Choose how far the keyboard arrows and player seek buttons jump.")}
              back={settings.seekBackStepSec}
              forward={settings.seekForwardStepSec}
              onBack={(seekBackStepSec) => update({ seekBackStepSec })}
              onForward={(seekForwardStepSec) => update({ seekForwardStepSec })}
            />
            <SeekStepRow
              label={t("Short seek (Shift + arrows)")}
              sub={t(
                "A shorter jump on Shift plus the arrow keys, for nudging a few seconds at a time.",
              )}
              back={settings.seekBackStepShortSec}
              forward={settings.seekForwardStepShortSec}
              onBack={(seekBackStepShortSec) => update({ seekBackStepShortSec })}
              onForward={(seekForwardStepShortSec) => update({ seekForwardStepShortSec })}
            />
            <SeekStepRow
              label={t("Long seek")}
              sub={t("The jump of the Long seek back and Long seek forward shortcuts.")}
              back={settings.seekBackStepLongSec}
              forward={settings.seekForwardStepLongSec}
              onBack={(seekBackStepLongSec) => update({ seekBackStepLongSec })}
              onForward={(seekForwardStepLongSec) => update({ seekForwardStepLongSec })}
            />
            <SettingRow
              label={t("Clip length")}
              desc={t("How many seconds Save video clip keeps, counting back from where you are.")}
            >
              <NumberField
                value={settings.clipLengthSec}
                min={CLIP_LENGTH_MIN_SEC}
                max={CLIP_LENGTH_MAX_SEC}
                step={1}
                suffix="s"
                presets={[...CLIP_LENGTH_PRESETS]}
                format={(n) => `${n}s`}
                sanitize={(n) => sanitizeClipLength(n, settings.clipLengthSec)}
                ariaLabel={t("Clip length")}
                onChange={(clipLengthSec) => update({ clipLengthSec })}
              />
            </SettingRow>
            <SettingRow
              label={t("Slow speed")}
              desc={t("The speed the Toggle slow speed shortcut switches to from normal speed.")}
            >
              <NumberField
                value={settings.halfSpeedRate}
                min={HALF_SPEED_MIN}
                max={HALF_SPEED_MAX}
                step={0.01}
                suffix="x"
                presets={[0.4, 0.5, 0.6, 0.75]}
                format={(n) => `${n}x`}
                sanitize={(n) => sanitizeHalfSpeedRate(n, settings.halfSpeedRate)}
                ariaLabel={t("Slow speed")}
                onChange={(halfSpeedRate) => update({ halfSpeedRate })}
              />
            </SettingRow>
            <SettingRow
              label={t("Speed step")}
              desc={t("How much the Speed down and Speed up shortcuts change the speed per press.")}
              wide
            >
              <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
                <SpeedStepPicker
                  label={t("Down step")}
                  value={settings.speedDownStep}
                  onChange={(speedDownStep) => update({ speedDownStep })}
                />
                <SpeedStepPicker
                  label={t("Up step")}
                  value={settings.speedUpStep}
                  onChange={(speedUpStep) => update({ speedUpStep })}
                />
              </div>
            </SettingRow>
            <ToggleRow
              label={t("Scroll over the speed button to change speed")}
              sub={t(
                "Wheel up speeds playback up and wheel down slows it down, by the speed step above.",
              )}
              value={settings.playerSpeedWheel}
              onChange={(v) => update({ playerSpeedWheel: v })}
            />
          </Section>
        </>
      )}
    </div>
  );
}

function SeekStepRow({
  label,
  sub,
  back,
  forward,
  onBack,
  onForward,
}: {
  label: string;
  sub: string;
  back: number;
  forward: number;
  onBack: (seconds: number) => void;
  onForward: (seconds: number) => void;
}) {
  const t = useT();
  return (
    <SettingRow label={label} desc={sub} wide>
      <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <SeekStepPicker label={t("Back")} value={back} onChange={onBack} />
        <SeekStepPicker label={t("Forward")} value={forward} onChange={onForward} />
      </div>
    </SettingRow>
  );
}

function SeekStepPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (seconds: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className={GROUP_LABEL}>{label}</span>
      <NumberField
        value={value}
        min={SEEK_STEP_MIN_SEC}
        max={SEEK_STEP_MAX_SEC}
        step={0.1}
        suffix="s"
        presets={[1, 2, 3, 5, 10, 30]}
        format={(n) => (n === 1 ? t("1 second") : t("{n} seconds", { n }))}
        sanitize={(n) => sanitizeSeekStep(n, value)}
        ariaLabel={label}
        onChange={onChange}
      />
    </div>
  );
}

function SpeedStepPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (step: number) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className={GROUP_LABEL}>{label}</span>
      <NumberField
        value={value}
        min={SPEED_STEP_MIN}
        max={SPEED_STEP_MAX}
        step={0.01}
        suffix="x"
        presets={[0.05, 0.1, 0.25, 0.5]}
        format={(n) => `${n}x`}
        sanitize={(n) => sanitizeSpeedStep(n, value)}
        ariaLabel={label}
        onChange={onChange}
      />
    </div>
  );
}

const NUMBER_INPUT =
  "h-11 w-[96px] rounded-[8px] border border-edge-soft bg-elevated px-3 text-[15.5px] font-semibold tabular-nums text-ink outline-none transition-colors focus:border-accent";

const PRESET_CHIP =
  "flex h-8 min-w-[44px] items-center justify-center rounded-[6px] px-2 text-[13px] font-semibold tabular-nums transition-colors";

// Any value inside min..max, typed or picked from the presets. Saves on blur
// or Enter, so half-typed values like "0." never reach the player.
function NumberField({
  value,
  min,
  max,
  step,
  suffix,
  presets,
  format,
  sanitize,
  ariaLabel,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  presets: number[];
  format: (n: number) => string;
  sanitize: (n: number) => number;
  ariaLabel: string;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = sanitize(Number(draft.replace(",", ".")));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft}
          aria-label={ariaLabel}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className={NUMBER_INPUT}
        />
        <span className="text-[14px] font-semibold text-ink-subtle">{suffix}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {presets.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={`${PRESET_CHIP} ${
              n === value
                ? "bg-accent-soft text-accent"
                : "bg-elevated text-ink-muted hover:bg-raised hover:text-ink"
            }`}
          >
            {format(n)}
          </button>
        ))}
      </div>
    </div>
  );
}

function ReadOnlyHotkeyRow({
  label,
  description,
  binding,
}: {
  label: string;
  description: string;
  binding: string;
}) {
  return (
    <SettingRow label={label} desc={description}>
      <span className={BINDING_CHIP}>{binding}</span>
    </SettingRow>
  );
}

function HotkeyRow({
  def,
  binding,
  isCustom,
  isTooltipHidden,
  playerTooltipsEnabled,
  isCapturing,
  conflict,
  onStartCapture,
  onRemove,
  onToggleTooltip,
  onReset,
  onCancel,
}: {
  def: HotkeyDef;
  binding: string;
  isCustom: boolean;
  isTooltipHidden: boolean;
  playerTooltipsEnabled: boolean;
  isCapturing: boolean;
  conflict?: string;
  onStartCapture: () => void;
  onRemove: () => void;
  onToggleTooltip: () => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const pillRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isCapturing) pillRef.current?.scrollIntoView({ block: "nearest" });
  }, [isCapturing]);
  return (
    <SettingRow
      desktopOnly={["globalWindowFullscreen", "playerRtxHdrToggle", "playerRtxVsrToggle"].includes(
        def.id,
      )}
      label={
        <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0">{t(def.label)}</span>
          {isCustom && !isCapturing && (
            <span className={`${BADGE} bg-accent-soft text-accent`}>{t("Custom")}</span>
          )}
        </span>
      }
      desc={t(def.description)}
      warn={conflict}
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2.5">
        {isCapturing && (
          <button type="button" onClick={onCancel} className={QUIET_ACTION}>
            {t("Cancel")}
          </button>
        )}
        {isCustom && !isCapturing && (
          <button type="button" onClick={onReset} className={QUIET_ACTION}>
            <RotateCcw size={17} strokeWidth={2.2} />
            {t("Default")}
          </button>
        )}
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2.5">
          <button
            ref={pillRef}
            type="button"
            onClick={onStartCapture}
            aria-label={t("Change the shortcut for {name}", { name: t(def.label) })}
            className={isCapturing ? BINDING_CAPTURING : BINDING_BUTTON}
          >
            {isCapturing ? (
              <>
                <Keyboard size={18} strokeWidth={2.2} />
                {digitGroup(def.id) ? t("Press a modifier + digit…") : t("Press a key…")}
              </>
            ) : binding === HOTKEY_OFF ? (
              t("Off")
            ) : (
              formatHotkeyBinding(def.id, binding)
            )}
          </button>
          {playerTooltipsEnabled &&
            isBindingSet(binding) &&
            def.scope === "Player" &&
            (hasPlayerTooltipHint(def.id) ? (
              <button
                type="button"
                onClick={onToggleTooltip}
                aria-label={t(
                  isTooltipHidden ? "Show shortcut in tooltip" : "Hide shortcut in tooltip",
                )}
                title={t(isTooltipHidden ? "Show shortcut in tooltip" : "Hide shortcut in tooltip")}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] text-ink-muted transition-colors hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {isTooltipHidden ? (
                  <EyeOff size={18} strokeWidth={2.2} />
                ) : (
                  <Eye size={18} strokeWidth={2.2} />
                )}
              </button>
            ) : (
              <span className="h-11 w-11 shrink-0" aria-hidden="true" />
            ))}
        </div>
        {!isCapturing && isBindingSet(binding) && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={t("Remove")}
            title={t("Remove")}
            className={QUIET_ACTION}
          >
            <X size={17} strokeWidth={2.2} />
          </button>
        )}
      </div>
    </SettingRow>
  );
}
