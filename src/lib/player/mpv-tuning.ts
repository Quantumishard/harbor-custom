import type { Settings } from "@/lib/settings";
import { isWindowsDesktop } from "@/lib/platform";
import { bufferMpvLines, bufferSizeFor } from "./buffer-profile";

const QUALITY_LINES: Record<Settings["mpvQuality"], string[]> = {
  balanced: [],
  performance: [
    "scale=bilinear",
    "cscale=bilinear",
    "dscale=bilinear",
    "dither=no",
    "deband=no",
    "vd-lavc-fast=yes",
    "interpolation=no",
    "hdr-compute-peak=no",
  ],
  quality: [
    "scale=ewa_lanczossharp",
    "cscale=ewa_lanczossharp",
    "dscale=mitchell",
    "deband=yes",
    "deband-iterations=2",
    "dither-depth=auto",
    "correct-downscaling=yes",
    "linear-downscaling=yes",
    "sigmoid-upscaling=yes",
    "hdr-compute-peak=yes",
  ],
};

export function compileMpvOptions(
  s: Settings,
  opts?: { anime4k?: boolean; totalPhysBytes?: number },
): string {
  const lines: string[] = (QUALITY_LINES[s.mpvQuality] ?? []).filter(
    (line) => s.playerHdrToSdr || !line.startsWith("hdr-compute-peak="),
  );
  if (opts?.anime4k) {
    // mpv runs `scale` after the user shaders, so a bilinear kernel here would
    // undo the upscale Anime4K just performed. Only the bilinear kernels are
    // dropped; the sharp lanczos ones still help and stay on.
    const kept = lines.filter((l) => !/^(scale|cscale|dscale)=bilinear$/.test(l));
    lines.length = 0;
    lines.push(...kept);
  }
  if (s.mpvHwdec === "on") lines.push("hwdec=yes");
  else if (s.mpvHwdec === "off") lines.push("hwdec=no");
  lines.push(...bufferMpvLines(bufferSizeFor(s), opts?.totalPhysBytes));
  if (s.mpvDownmixStereo) lines.push("audio-channels=stereo");
  if (s.audioDevice && s.audioDevice !== "auto") lines.push(`audio-device=${s.audioDevice}`);
  if (s.playerDisplayPanel === "oled" && (s.playerHdrToSdr || isWindowsDesktop()))
    lines.push("target-contrast=inf");
  for (const [k, v] of Object.entries(s.mpvTweaks ?? {})) {
    if (v !== "" && v != null) lines.push(`${k}=${v}`);
  }
  return lines.join("\n");
}

export function svpMpvLines(s: Settings, svpActive: boolean): string {
  if (!svpActive || !s.svpVpyPath) return "";
  const vpy = s.svpVpyPath.replace(/\\/g, "/");
  return [`vf=@harbor-svp:vapoursynth=[${vpy}]`, "hwdec=auto-copy", "hr-seek-framedrop=no"].join(
    "\n",
  );
}

export function customShadersMpvLines(s: Settings): string {
  const enabled = (s.customGlslShaders || []).filter((sh) => sh.enabled && sh.path?.trim());
  if (enabled.length === 0) return "";
  const sep = isWindowsDesktop() ? ";" : ":";
  const paths = enabled.map((sh) => sh.path.replace(/\\/g, "/")).join(sep);
  return `glsl-shaders=${paths}`;
}

export function customScriptsMpvLines(s: Settings): string {
  const enabled = (s.customMpvScripts || []).filter((sc) => sc.enabled && sc.path?.trim());
  if (enabled.length === 0) return "";
  const lines = [
    "load-scripts=yes",
    ...enabled.map((sc) => `load-script=${sc.path.replace(/\\/g, "/")}`),
  ];
  return lines.join("\n");
}

export function mergeMpvOptions(
  s: Settings,
  svpActive: boolean,
  opts?: { anime4k?: boolean; totalPhysBytes?: number },
): string | undefined {
  const merged = [
    compileMpvOptions(s, opts),
    svpMpvLines(s, svpActive),
    customScriptsMpvLines(s),
    s.mpvExtraOptions || "",
  ]
    .filter((p) => p.trim())
    .join("\n");
  return merged.trim() ? merged : undefined;
}

const RISKY =
  /^(scripts?|load-script|input-ipc-server|input-conf|input-cmdlist|ytdl-raw-options)$/i;

export type MpvLineCheck = { valid: number; skipped: number; risky: string[] };

/**
 * Keys the user set explicitly in Advanced (mpv.conf). Harbor still owns every
 * playback property it writes at runtime, except these: the panel promises the
 * user's values override Harbor's settings, so runtime passes must not reset
 * them.
 */
export function mpvExtraOptionKeys(raw: string | undefined | null): Set<string> {
  const keys = new Set<string>();
  for (const line of (raw ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//")) continue;
    const body = (trimmed.startsWith("--") ? trimmed.slice(2) : trimmed).trim();
    const withValue = body.includes("=") ? body.split("=", 1)[0] : body.split(/\s+/, 1)[0];
    const key = withValue.trim().toLowerCase();
    if (!key || key === "log-file" || key === "terminal") continue;
    keys.add(key);
  }
  return keys;
}

/** Visual subtitle options require libmpv to draw subtitles instead of the HTML overlay. */
export function hasCustomMpvSubtitleStyle(raw: string | undefined | null): boolean {
  return [...mpvExtraOptionKeys(raw)].some((key) =>
    /^(?:sub-(?:font(?:-.*)?|color|border(?:-.*)?|outline(?:-.*)?|shadow(?:-.*)?|back(?:-.*)?|spacing|line-spacing|margin-[xy]|pos|align-[xy]|use-margins|ass-override|scale|bold|italic|blur|justify)|ass-line-spacing)$/.test(
      key,
    ),
  );
}

export function validateMpvOptions(raw: string): MpvLineCheck {
  let valid = 0;
  let skipped = 0;
  const risky: string[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const body = t.replace(/^--/, "");
    const key = body.split("=")[0].trim();
    if (/^[a-z0-9-]+(=.*)?$/i.test(body) && key) {
      valid++;
      if (RISKY.test(key)) risky.push(key);
    } else {
      skipped++;
    }
  }
  return { valid, skipped, risky };
}

export const KNOWN_MPV_COMMANDS = new Set([
  "seek",
  "revert-seek",
  "stop",
  "frame-step",
  "frame-back-step",
  "playlist-next",
  "playlist-prev",
  "sub-step",
  "sub-seek",
  "sub-reload",
  "print-text",
  "show-text",
  "show-progress",
  "rescan-external-files",
  "screenshot",
  "af",
  "vf",
  "set",
  "add",
  "cycle",
  "multiply",
  "cycle-values",
  "ab-loop",
  "drop-buffers",
  "script-binding",
  "script-message",
  "script-message-to",
  "ao-reload",
  "apply-profile",
  "script-reload",
  "change-list",
  "ignore",
]);

export const MPV_KEY_PATTERN =
  /^(?:(?:ctrl|alt|shift|meta)\+)*(?:\p{L}|[0-9_+\-.,/\\`~=[\]';<>?:"{}!@#$%^&*()]|f\d+|kp\d+|kp_[a-z_]+|mbtn_[a-z_]+|wheel_[a-z_]+|space|enter|tab|bs|del|ins|home|end|pgup|pgdwn|esc|right|left|up|down|sharp|playpause|play|pause|next|prev|forward|rewind|volume_up|volume_down|mute)$/iu;

export type InputConfCheck = { valid: number; skipped: number };

function splitUnquotedSemicolons(s: string): string[] | null {
  const parts: string[] = [];
  let quote: string | null = null;
  let escaped = false;
  let atTokenStart = true;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === "\\" && quote === '"') {
        escaped = true;
        continue;
      }
      if (ch === quote) {
        quote = null;
        atTokenStart = false;
      }
      continue;
    }
    if (atTokenStart && ch === "`") {
      return null;
    }
    if (atTokenStart && (ch === '"' || ch === "'")) {
      quote = ch;
      atTokenStart = false;
    } else if (ch === "#") {
      parts.push(s.slice(start, i));
      return parts;
    } else if (ch === ";") {
      parts.push(s.slice(start, i));
      start = i + 1;
      atTokenStart = true;
    } else if (/[ \t\r\n\v\f]/.test(ch)) {
      atTokenStart = true;
    } else {
      atTokenStart = false;
    }
  }
  if (quote || escaped) return null;
  parts.push(s.slice(start));
  return parts;
}

const BLOCKED_INPUT_PROP_PREFIXES = [
  "script",
  "input-",
  "load-scripts",
  "ytdl-raw",
  "screenshot-dir",
  "screenshot-directory",
  "screenshot-template",
  "sub-add",
  "log-file",
  "terminal",
  "vo-image-",
  "record-file",
  "dump-cache-file",
  "ao-pcm-file",
  "watch-later-directory",
];

function isBlockedInputProperty(prop: string): boolean {
  if (prop.includes("$") || prop.includes("\\")) return true;
  const lower = prop.toLowerCase().replace(/^(?:options|file-local-options)\//, "");
  return BLOCKED_INPUT_PROP_PREFIXES.some((b) => lower === b || lower.startsWith(b));
}

export function validateInputConf(raw: string): InputConfCheck {
  let valid = 0;
  let skipped = 0;
  for (const rawLine of raw.split("\n")) {
    const t = rawLine.trim();
    if (!t || t.startsWith("#")) continue;
    // Input conf format: <KEY> [{section}] [repeatable|nonrepeatable] <COMMAND> [ARGS...]
    // Keep any '#' inside quotes so splitUnquotedSemicolons handles comments accurately.
    const m = t.match(/^([^\s#]+)\s+(.+)$/);
    if (!m || !m[1] || !m[2]?.trim()) {
      skipped++;
      continue;
    }

    const keyToken = m[1].trim();
    const commandPart = m[2]
      .trim()
      .replace(/^\{[^}]+\}\s*/, "")
      .replace(/^(?:repeatable|nonrepeatable|non-repeatable)\s+/i, "")
      .trim();

    // Check key format
    if (!MPV_KEY_PATTERN.test(keyToken) || !commandPart) {
      skipped++;
      continue;
    }

    // Validate every compound subcommand separated by unquoted ';'
    const rawParts = splitUnquotedSemicolons(commandPart);
    const parts = rawParts ? rawParts.map((p) => p.trim()).filter(Boolean) : null;
    let allValid = Boolean(parts && parts.length > 0);
    if (parts) {
      for (const part of parts) {
        const tokens = part.split(/[ \t\r\n\v\f]+/).filter(Boolean);
        let cmdIdx = 0;
        while (
          cmdIdx < tokens.length &&
          /^(?:repeatable|nonrepeatable|non-repeatable|nonscalable|no-osd|osd-bar|osd-msg|osd-msg-bar|osd-auto|expand-properties|sync|async|raw)$/i.test(
            tokens[cmdIdx].replace(/^['"]|['"]$/g, "").replace(/_/g, "-"),
          )
        ) {
          cmdIdx++;
        }
        if (cmdIdx >= tokens.length) {
          allValid = false;
          break;
        }
        const cmdName = tokens[cmdIdx].replace(/^['"]|['"]$/g, "").replace(/_/g, "-");
        if (!KNOWN_MPV_COMMANDS.has(cmdName)) {
          allValid = false;
          break;
        }
        if (
          cmdName === "set" ||
          cmdName === "add" ||
          cmdName === "cycle" ||
          cmdName === "cycle-values" ||
          cmdName === "multiply" ||
          cmdName === "change-list"
        ) {
          let argIdx = cmdIdx + 1;
          if (
            cmdName === "cycle-values" &&
            tokens[argIdx]?.replace(/^['"]|['"]$/g, "") === "!reverse"
          ) {
            argIdx++;
          }
          const prop = tokens[argIdx]?.replace(/^['"]|['"]$/g, "");
          if (!prop || isBlockedInputProperty(prop)) {
            allValid = false;
            break;
          }
        }
      }
    }

    if (allValid) {
      valid++;
    } else {
      skipped++;
    }
  }
  return { valid, skipped };
}

const AUDIO_PROFILE_AF: Record<string, string> = {
  bass: "lavfi=[bass=g=7:f=110:w=0.6]",
  voice: "lavfi=[equalizer=f=300:t=q:w=1:g=-3,equalizer=f=2800:t=q:w=1:g=5]",
  "bass-reduce": "lavfi=[bass=g=-8:f=110:w=0.6]",
  night: "lavfi=[acompressor=ratio=3:threshold=-20dB:attack=20:release=300:makeup=4dB]",
};

export function audioFilters(profile: string, normalize: boolean): string {
  const filters = [];
  if (normalize) filters.push("dynaudnorm=f=500:g=31:p=0.9:m=4:b=1");
  const preset = AUDIO_PROFILE_AF[profile];
  if (typeof preset === "string" && preset) filters.push(preset);
  if (filters.length) filters.push("lavfi=[alimiter=limit=0.97]");
  return filters.join(",");
}
