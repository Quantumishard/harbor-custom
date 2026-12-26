import { invoke } from "@tauri-apps/api/core";
import { readMpvProp } from "./mpv-properties";

/**
 * The mpv values Smart picture replaced, kept to give them back. This is
 * module state for the reason the RTX filter's is: on Windows the native mpv
 * outlives the player view, so a value remembered inside a hook would be gone
 * while mpv still held Smart's, for the next title and with the switch off.
 */
const held = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();
let generation = 0;
let chained = false;

function write(name: string, value: string): Promise<void> {
  return invoke("mpv_set_property", { name, value }).then(
    () => {},
    () => {},
  );
}

async function applyNow(wanted: Record<string, string>, asked: number): Promise<void> {
  const back = [...held].filter(([name]) => !(name in wanted));
  for (const [name] of back) held.delete(name);
  await Promise.all(back.map(([name, before]) => write(name, before)));
  for (const [name, value] of Object.entries(wanted)) {
    if (!held.has(name)) {
      const before = await readMpvProp(name);
      // The view that asked is gone; its mpv values are being given back.
      if (asked !== generation) return;
      // Without the old value there is nothing to give back later.
      if (before == null) continue;
      held.set(name, before);
    }
    // Written every time: mpv can be started anew under a view that stays.
    await write(name, value);
  }
}

/** What Smart picture wants mpv to hold now; nothing gives every value back. */
export function applySmartPictureProps(wanted: Record<string, string>): Promise<void> {
  const asked = generation;
  queue = queue.then(() => (asked === generation ? applyNow(wanted, asked) : undefined));
  return queue;
}

/**
 * Whether the chain mpv holds is Smart picture's. The chain of the manual
 * choices is the one the next title starts with; Smart's fits one video only.
 */
export function noteSmartPictureChain(own: boolean): void {
  chained = own;
}

/** The player view is going: mpv gets its own values back, whatever was still queued. */
export function resetSmartPictureProps(): Promise<void> {
  generation += 1;
  queue = queue.then(async () => {
    const back = [...held];
    held.clear();
    if (chained) back.push(["glsl-shaders", ""]);
    chained = false;
    // In one go: the next view may start a new mpv right after this one's stop.
    await Promise.all(back.map(([name, before]) => write(name, before)));
  });
  return queue;
}
