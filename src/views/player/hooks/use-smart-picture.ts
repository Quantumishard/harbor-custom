import { useEffect, useRef, type RefObject } from "react";
import type { PlayerBridge } from "@/lib/player/bridge";
import { readMpvVideoFps } from "@/lib/player/mpv-properties";
import { smartPacksChecked } from "@/lib/player/smart-packs";
import {
  SMART_GUARD,
  SMART_GUARD_START,
  smartGuardStep,
  smartStepKey,
} from "@/lib/player/smart-picture";
import { resetSmartPictureProps } from "@/lib/player/smart-picture-props";
import { useSmartPictureStatus } from "@/lib/player/smart-picture-status";
import { useSettings } from "@/lib/settings";
import { smartPictureOn } from "./use-anime4k";

/**
 * Keeps Smart picture honest while a video plays: its files are where the
 * settings say, a chain the graphics card cannot keep up with is stepped down
 * and remembered, and mpv gets its own values back when the player goes. The
 * shader hook applies the chain; this only watches.
 */
export function useSmartPicture(
  bridgeRef: RefObject<PlayerBridge | null>,
  bridgeKey: string,
  srcKey: string,
  playing: boolean,
  onStepDown: () => void,
) {
  const { settings, update } = useSettings();
  const on = smartPictureOn(settings);
  const plan = useSmartPictureStatus();
  const latest = useRef({ settings, onStepDown });
  latest.current = { settings, onStepDown };

  useEffect(() => {
    if (!on) return;
    let active = true;
    void smartPacksChecked().then(({ dirs }) => {
      if (!active) return;
      const known = latest.current.settings.playerSmartDirs ?? {};
      // A pack that could not be checked keeps the folder it had: offline, a
      // whole pack still plays.
      const next = { ...known, ...dirs };
      if (JSON.stringify(next) !== JSON.stringify(known)) update({ playerSmartDirs: next });
    });
    return () => {
      active = false;
    };
  }, [on, update]);

  // The Windows mpv outlives this view, and what Smart wrote into it would too.
  useEffect(() => () => void resetSmartPictureProps(), [bridgeKey]);

  const stepDown = plan?.stepDown ?? 0;
  const stepKey =
    stepDown > 0 && plan?.tier ? smartStepKey(plan.content === "anime", plan.tier) : "";
  const level = plan?.level ?? 4;

  useEffect(() => {
    if (!stepKey || !playing) return;
    let cancelled = false;
    let state = SMART_GUARD_START;
    let timer = 0;
    const number = async (name: string) => {
      const raw = await bridgeRef.current?.readProp?.(name);
      const value = raw == null ? Number.NaN : Number(raw);
      return Number.isFinite(value) ? value : null;
    };
    const look = async () => {
      const [drops, decoderDrops, pos, speed, screen, fps] = await Promise.all([
        number("frame-drop-count"),
        number("decoder-frame-drop-count"),
        number("time-pos"),
        number("speed"),
        number("display-fps"),
        readMpvVideoFps(),
      ]);
      if (cancelled) return;
      // mpv drops frames on purpose at another speed, and when the video has
      // more frames a second than the screen shows.
      const onPurpose = speed !== 1 || (fps !== null && screen !== null && fps > screen * 1.02);
      const sample =
        drops === null || pos === null || onPurpose
          ? null
          : { at: performance.now() / 1000, pos, drops, decoderDrops: decoderDrops ?? 0 };
      const step = smartGuardStep(state, sample, fps);
      state = step.state;
      if (step.action !== "step-down") {
        const wait = step.action === "rest" ? SMART_GUARD.restMs : SMART_GUARD.sampleMs;
        timer = window.setTimeout(() => void look(), wait);
        return;
      }
      const taken = latest.current.settings.playerSmartStepDown ?? {};
      update({ playerSmartStepDown: { ...taken, [stepKey]: (taken[stepKey] ?? 0) + stepDown } });
      latest.current.onStepDown();
    };
    timer = window.setTimeout(() => void look(), SMART_GUARD.settleMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bridgeRef, srcKey, stepKey, level, stepDown, playing, update]);
}
