import { measureLogo, type LogoLook, type LogoRepair } from "@/lib/logo-look";
import { logoBytes, readLogoPixels } from "@/lib/logo-pixels";
import { isPinnedLogo } from "@/lib/title-logo";

/** The number goes up when what is measured changes. */
const STORAGE_KEY = "harbor:logo-looks.2";
const OLD_KEY = "harbor:logo-looks";
const KEPT = 800;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A link can get a new picture. */
const GOOD_FOR_DAYS = 30;
const SAVE_AFTER_MS = 2000;
const OTHERS_TRIED = 4;
const FETCHED_AT_ONCE = 6;

/** width, height, left, right, top, bottom, the day it was measured, repair, the logo that is shown instead */
type Kept = [number, number, number, number, number, number, number, LogoRepair?, string?];

/** Which picture to show for a logo, and what is known of it. `look` is null when it cannot be measured. */
export type SettledLogo = { src: string; look: LogoLook | null };

/** The one that was asked for last stands at the end. */
let looks: Map<string, LogoLook | null> | null = null;
const measuredOn = new Map<string, number>();
const others = new Map<string, string[]>();
const running = new Map<string, Promise<LogoLook | null>>();
/** Logos nobody waits for any more, though something is still being measured. */
const late = new Set<string>();
let queue: Promise<unknown> = Promise.resolve();
let fetching = 0;
const nextToFetch: (() => void)[] = [];
let saving = false;

const today = () => Math.floor(Date.now() / DAY_MS);

function unpack(kept: unknown): LogoLook | null {
  if (!Array.isArray(kept) || kept.length < 7 || !kept.slice(0, 7).every(Number.isFinite)) {
    return null;
  }
  const [width, height, left, right, top, bottom, day, repair] = kept as Kept;
  if (Math.abs(today() - day) > GOOD_FOR_DAYS) return null;
  return { width, height, left, right, top, bottom, ...(repair ? { repair } : {}) };
}

function known(): Map<string, LogoLook | null> {
  if (looks) return looks;
  looks = new Map();
  try {
    localStorage.removeItem(OLD_KEY);
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    for (const [src, value] of Object.entries(kept)) {
      const look = unpack(value);
      if (!look) continue;
      const [, , , , , , day, , instead] = value as Kept;
      looks.set(src, look);
      measuredOn.set(src, day);
      if (instead && !others.has(src)) others.set(src, [instead]);
    }
  } catch {
    looks.clear();
  }
  return looks;
}

function save(): void {
  if (saving) return;
  saving = true;
  setTimeout(() => {
    saving = false;
    const share = (value: number) => Math.round(value * 1e4) / 1e4;
    const rows = [...known()].flatMap(([src, l]): [string, Kept][] => {
      if (!l || /^(data|blob):/.test(src)) return [];
      const row: Kept = [
        l.width,
        l.height,
        share(l.left),
        share(l.right),
        share(l.top),
        share(l.bottom),
        measuredOn.get(src) ?? today(),
      ];
      if (l.repair) row.push(l.repair);
      const instead = readable(src)?.src;
      if (instead && !/^(data|blob):/.test(instead)) row.push(instead);
      return [[src, row]];
    });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(rows.slice(-KEPT))));
    } catch {
      /* full: it is measured again next time */
    }
  }, SAVE_AFTER_MS);
}

/** A few at a time: each is a second download beside the pictures of the page. */
async function fetched(src: string): Promise<Blob> {
  if (fetching < FETCHED_AT_ONCE) fetching++;
  else await new Promise<void>((go) => nextToFetch.push(go));
  try {
    return await logoBytes(src);
  } finally {
    const next = nextToFetch.shift();
    if (next) next();
    else fetching--;
  }
}

/** They come side by side but are measured one after the other, so that a page full of logos never does two in a frame. */
async function measure(src: string): Promise<LogoLook | null> {
  let look: LogoLook | null = null;
  try {
    const bytes = await fetched(src);
    const turn = queue.then(async () => {
      const pixels = await readLogoPixels(bytes);
      return pixels && measureLogo(pixels.data, pixels.width, pixels.height, pixels.natural);
    });
    queue = turn.catch(() => {});
    look = await turn;
  } catch {
    /* it is shown as it comes */
  }
  known().set(src, look);
  measuredOn.set(src, today());
  if (look) save();
  return look;
}

/** What is known of a logo, which makes it the last one to be forgotten. */
function recall(src: string): LogoLook | null | undefined {
  const all = known();
  const look = all.get(src);
  if (look !== undefined) {
    all.delete(src);
    all.set(src, look);
  }
  return look;
}

function lookOf(src: string): LogoLook | null | Promise<LogoLook | null> {
  const look = recall(src);
  if (look !== undefined) return look;
  let job = running.get(src);
  if (!job) {
    job = measure(src).finally(() => running.delete(src));
    running.set(src, job);
  }
  return job;
}

function candidates(src: string): string[] {
  return isPinnedLogo(src) ? [] : (others.get(src) ?? []).slice(0, OTHERS_TRIED);
}

/** Other logos of the same title in the same language, best first, for when `src` cannot be read. */
export function noteOtherLogos(src: string, next: string[]): void {
  if (!next.length) return;
  others.set(src, next);
  if (known().get(src)?.repair !== undefined) save();
}

/** The first other logo that is known to read; undefined when one before it is still to be measured. */
function readable(src: string): SettledLogo | null | undefined {
  for (const other of candidates(src)) {
    const look = known().get(other);
    if (look === undefined) return undefined;
    if (look && look.repair === undefined) return { src: other, look };
  }
  return null;
}

/** On a light ground only the place of the drawing counts: dark is what reads there. */
const placesOnly = new WeakMap<LogoLook, LogoLook>();
function placeOnly(src: string, look: LogoLook | null): SettledLogo {
  if (look?.repair === undefined) return { src, look };
  let place = placesOnly.get(look);
  if (!place) placesOnly.set(look, (place = { ...look, repair: undefined }));
  return { src, look: place };
}

/** What is known without waiting; undefined while something still has to be measured. */
export function peekLogo(src: string, onDark = true): SettledLogo | undefined {
  const look = recall(src);
  if (look !== undefined && (!onDark || look?.repair === undefined)) return ownLogo(src, onDark);
  const other = look && readable(src);
  if (other) {
    recall(other.src);
    return other;
  }
  return other === null || late.has(src) ? ownLogo(src, onDark) : undefined;
}

/** This very logo with what is known of it, whatever else there is. */
export function ownLogo(src: string, onDark = true): SettledLogo {
  const look = known().get(src) ?? null;
  return onDark ? { src, look } : placeOnly(src, look);
}

/** The patience with a logo is over: it is shown with what is known of it, here and wherever it stands next. */
export function stopWaiting(src: string, onDark = true): SettledLogo {
  late.add(src);
  return ownLogo(src, onDark);
}

export function settleLogo(src: string, onDark = true): Promise<SettledLogo> {
  return settle(src, onDark).finally(() => late.delete(src));
}

async function settle(src: string, onDark: boolean): Promise<SettledLogo> {
  const look = await lookOf(src);
  if (!onDark) return placeOnly(src, look);
  if (look?.repair === undefined) return { src, look };
  for (const other of candidates(src)) {
    const next = await lookOf(other);
    if (next && next.repair === undefined) return { src: other, look: next };
  }
  return { src, look };
}
