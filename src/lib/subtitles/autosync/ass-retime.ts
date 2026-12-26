import { transformCues } from "./html5-sync";
import type { SyncTransform } from "./fp-gate";

const EVENT =
  /^((?:Dialogue|Comment):\s*[^,]*,)\s*(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\s*,\s*(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\s*,/i;

export function isAssText(text: string): boolean {
  return /^\s*\[(?:Script Info|V4\+? Styles)\][ \t]*$/im.test(text);
}

function clock(sec: number): string {
  const cs = Math.round(sec * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360000)}:${two(Math.floor(cs / 6000) % 60)}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
}

/** Moves every line of an ASS/SSA script and leaves its styles, positions and effects as they are. */
export function retimeAss(text: string, transform: SyncTransform): string {
  return text
    .split("\n")
    .map((line) => {
      const m = EVENT.exec(line);
      if (!m) return line;
      const seconds = (h: string, min: string, s: string) => +h * 3600 + +min * 60 + +s;
      const [cue] = transformCues(
        [{ start: seconds(m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7]), text: "" }],
        transform,
      );
      return `${m[1]}${clock(cue.start)},${clock(cue.end)},${line.slice(m[0].length)}`;
    })
    .join("\n");
}
