import { bridgeRows, formatBridgeSection } from "../fetch-bridge-stats";
import { getInstrumentationSupport } from "../memory-profiler";
import { getAllSecrets, isSecretKey } from "../secret-store";
import { scrubText, sortSecrets } from "./scrub";

const CONSOLE_RING_MAX = 400;
const consoleRing: string[] = [];
let patched = false;

function stringifyArg(a: unknown): string {
  if (typeof a === "string") return a;
  if (a instanceof Error) return `${a.name}: ${a.message}`;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

function patchConsole(): void {
  if (patched || typeof window === "undefined") return;
  patched = true;
  const methods: Array<"log" | "info" | "warn" | "error"> = ["log", "info", "warn", "error"];
  for (const m of methods) {
    const orig = console[m].bind(console);
    console[m] = (...args: unknown[]) => {
      try {
        consoleRing.push(`${new Date().toISOString()} [${m}] ${args.map(stringifyArg).join(" ")}`);
        if (consoleRing.length > CONSOLE_RING_MAX) consoleRing.shift();
      } catch {}
      orig(...args);
    };
  }
}

patchConsole();

export function collectRedactionValues(): string[] {
  const out = new Set<string>();
  const pins = new Set<string>();
  const redactKeyRe =
    /token|authkey|apikey|api_key|secret|password|bearer|email|^(?:rd|tb|ad|pm|dl|aiSearch|aiGroq|jina|keenable|songIdAi|audd)Key$|^tvdbPin$/i;
  // A secret-store entry is a credential as a whole, so every string in it counts, whatever its field name.
  for (const raw of Object.values(getAllSecrets())) addSecretEntry(raw, out, pins);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const raw = localStorage.getItem(k) || "";
      if (!raw) continue;
      if (isSecretKey(k) || redactKeyRe.test(k)) {
        addSecretEntry(raw, out, pins);
        continue;
      }
      try {
        walkForRedaction(JSON.parse(raw) as unknown, redactKeyRe, out, pins);
      } catch {}
    }
  } catch {}
  return [...sortSecrets(out), ...sortSecretsShort(pins)];
}

// Descriptive fields that triage needs; anything else in a secret-store entry is treated as a credential.
const SECRET_ENTRY_KEEP =
  /^(?:server|url|baseUrl|host|name|label|kind|type|provider|expiresAt|expires|createdAt|updatedAt|scope)$/i;

function sortSecretsShort(pins: Set<string>): string[] {
  return [...pins].filter((s) => s && s.length < 8).sort((a, b) => b.length - a.length);
}

function addSecretEntry(raw: string, out: Set<string>, pins: Set<string>): void {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {}
  // An all-digit key or PIN parses as a number, so anything but an object or a JSON string counts as written.
  if (typeof parsed === "string" || (parsed && typeof parsed === "object")) {
    walkSecretEntry(parsed, out, pins);
  } else out.add(raw);
}

function walkSecretEntry(node: unknown, out: Set<string>, pins: Set<string>): void {
  if (typeof node === "string") {
    out.add(node);
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (typeof value === "string" && SECRET_ENTRY_KEEP.test(key)) continue;
    if (key === "tvdbPin" && typeof value === "string") pins.add(value);
    walkSecretEntry(value, out, pins);
  }
}

function walkForRedaction(
  node: unknown,
  redactKeyRe: RegExp,
  out: Set<string>,
  pins: Set<string>,
): void {
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "tvdbPin" && typeof value === "string") pins.add(value);
    if (typeof value === "string" && redactKeyRe.test(key) && value.length >= 8) out.add(value);
    else if (value && typeof value === "object") walkForRedaction(value, redactKeyRe, out, pins);
  }
}

export function scrubClient(
  text: string,
  secrets: readonly string[] = collectRedactionValues(),
): string {
  return scrubText(text, secrets);
}

function serializeSupport(): string {
  const support = getInstrumentationSupport();
  return [
    `performance.memory ${support.jsHeap ? "available" : "MISSING"}`,
    `longtask observer ${support.longTasks ? "available" : "MISSING"}`,
    `native rss ${support.nativeRss ? "available" : "MISSING"}`,
  ].join(" | ");
}

function serializeProfiler(): string {
  const api = typeof window !== "undefined" ? window.__harborProfiler : undefined;
  if (!api) return "(profiler unavailable)";
  try {
    const samples = api.getSamples();
    const support = getInstrumentationSupport();
    const heap = support.jsHeap
      ? `heap ${api.getHeapMB()}MB baseline ${api.getBaselineMB()}MB peak ${api.getPeakMB()}MB`
      : "heap not measurable on this webview";
    const head = `${heap} net ${api.getNetworkMB()}MB`;
    const rows = samples.map(
      (s) =>
        `${new Date(s.ts).toISOString()} [${s.kind}] ${s.heapMB}MB dom=${s.domNodes} imgs=${s.imgs} vids=${s.vids} ${s.label}`,
    );
    return [head, ...rows].join("\n");
  } catch (e) {
    return `(profiler serialize failed: ${String(e)})`;
  }
}

export function collectRuntime(): string {
  const sections = [
    "===== INSTRUMENTATION =====",
    serializeSupport(),
    "",
    "===== NETWORK BRIDGES =====",
    formatBridgeSection(bridgeRows()).join("\n"),
    "",
    "===== PROFILER =====",
    serializeProfiler(),
    "",
    "===== APP CONSOLE =====",
    consoleRing.join("\n") || "(no console entries)",
  ];
  return scrubClient(sections.join("\n"));
}
