import type { ReactNode } from "react";
import {
  effectiveBinding,
  formatHotkeyBinding,
  isBindingSet,
  showsHotkeyInTooltip,
  type HotkeyId,
} from "@/lib/hotkeys";
import { isMobilePhoneLayout } from "@/lib/platform";
import { useSettings } from "@/lib/settings";

function useHotkeyCombos(ids: HotkeyId[], omitHiddenTooltips = false): string[] {
  const { settings } = useSettings();
  return ids.flatMap((id) => {
    if (omitHiddenTooltips && !showsHotkeyInTooltip(settings, id)) return [];
    const binding = effectiveBinding(id, settings.hotkeys ?? {});
    return isBindingSet(binding) ? [formatHotkeyBinding(id, binding)] : [];
  });
}

/** The current keys of one or more actions as chips, one per modifier or key, so "Shift + [" reads as two. */
export function KeyChips({
  ids = [],
  keys = [],
  tone = "menu",
}: {
  ids?: HotkeyId[];
  keys?: string[];
  tone?: "menu" | "tip";
}) {
  // A tip is a tooltip, so its keys follow the tooltip settings; menu chips always show.
  const combos = [...useHotkeyCombos(ids, tone === "tip"), ...keys];
  if (!combos.length || isMobilePhoneLayout()) return null;
  const chip =
    tone === "tip"
      ? "border-white/15 bg-white/10 text-white/90"
      : "border-edge-soft bg-canvas/60 text-ink-muted";
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {combos.map((combo, i) => (
        <span key={combo} className="inline-flex items-center gap-1">
          {i > 0 && <span className="text-[10px] opacity-60">/</span>}
          {combo.split(" + ").map((part) => (
            <kbd
              key={part}
              className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border px-1 font-sans text-[11px] font-semibold leading-none ${chip}`}
            >
              {part}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

function HotkeyTip({ label, ids }: { label: string; ids: HotkeyId[] }) {
  const combos = useHotkeyCombos(ids, true);
  if (!combos.length) return <>{label}</>;
  return (
    <span className="inline-flex items-center gap-2">
      <span>{label}</span>
      <KeyChips keys={combos} tone="tip" />
    </span>
  );
}

/** A tooltip label followed by the action's current keys, so rebinding a shortcut updates the tip. */
export function withHotkey(label: string, ...ids: HotkeyId[]): ReactNode {
  return <HotkeyTip label={label} ids={ids} />;
}
