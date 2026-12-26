import { HARBOR_BUGS_BASE } from "@/lib/config/endpoints";
import { collectRedactionValues, scrubClient } from "@/lib/diagnostics/collect-runtime";

declare const __APP_VERSION__: string;

const ENDPOINT =
  (import.meta.env.VITE_BUG_REPORT_ENDPOINT as string | undefined) || HARBOR_BUGS_BASE;

export type Severity = "low" | "normal" | "high" | "critical";

export type BugReportInput = {
  summary: string;
  severity: Severity;
  steps: string;
  expected: string;
  actual: string;
  reporterName: string;
  reporterGithub: string;
  reporterContact: string;
  consentCredit: boolean;
  files: File[];
};

/** The WebView engine from a user agent, with its major version where the UA carries a real one (`Edge/131`). */
export function webviewEngine(ua: string): string {
  for (const [name, re] of [
    ["Edge", /\bEdg\/(\d+)/],
    ["Chrome", /\bChrom(?:e|ium)\/(\d+)/],
    ["Firefox", /\bFirefox\/(\d+)/],
  ] as const) {
    const major = re.exec(ua)?.[1];
    if (major) return `${name}/${major}`;
  }
  // WebKit freezes AppleWebKit/605, so only the engine name means anything there.
  return /\bAppleWebKit\//.test(ua) ? "WebKit" : "";
}

export type Diagnostics = {
  appVersion: string;
  os: string;
  osVersion: string;
  webview: string;
  locale: string;
  flags: {
    playerEngine: string;
    region: string;
    hasTmdb: boolean;
    hasRpdb: boolean;
    hasTrakt: boolean;
    hasStremio: boolean;
    debridCount: number;
    addonCount: number | null;
    iptvCount: number;
  };
  mpvProbe: { available: boolean; version: string | null; error: string | null } | null;
  recentErrors: Array<{ ts: number; msg: string; src?: string }>;
};

const ERR_BUFFER: Array<{ ts: number; msg: string; src?: string }> = [];
const MAX_ERRORS = 50;
let installed = false;

export function installBugReportErrorCapture() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => {
    push(
      `${e.message}${e.filename ? ` (${e.filename}:${e.lineno ?? "?"})` : ""}`,
      "window.onerror",
    );
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as unknown;
    const msg = r instanceof Error ? `${r.name}: ${r.message}` : String(r);
    push(msg, "unhandledrejection");
  });
}

function push(msg: string, src?: string) {
  ERR_BUFFER.push({ ts: Date.now(), msg: msg.slice(0, 600), src });
  while (ERR_BUFFER.length > MAX_ERRORS) ERR_BUFFER.shift();
}

// Scrubbed on read: the buffer is only read when a report is built, so capture stays free.
export function getRecentErrors(
  secrets: readonly string[] = collectRedactionValues(),
  limit = MAX_ERRORS,
) {
  return ERR_BUFFER.slice(-limit).map((e) => ({ ...e, msg: scrubClient(e.msg, secrets) }));
}

export async function collectDiagnostics(opts: {
  playerEngine: string;
  region: string;
  hasTmdb: boolean;
  hasRpdb: boolean;
  hasTrakt: boolean;
  hasStremio: boolean;
  debridCount: number;
  addonCount: number | null;
  iptvCount: number;
}): Promise<Diagnostics> {
  let osName = "unknown";
  let osVer = "";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/windows nt 10/i.test(ua)) osName = "Windows";
  else if (/mac os x/i.test(ua)) osName = "macOS";
  else if (/linux/i.test(ua)) osName = "Linux";
  try {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const modName = "@tauri-apps/plugin-os";
      const osMod: { platform?: () => Promise<string>; version?: () => Promise<string> } =
        await import(/* @vite-ignore */ modName).catch(() => ({}));
      try {
        osName = (await osMod.platform?.()) || osName;
      } catch {}
      try {
        osVer = (await osMod.version?.()) || "";
      } catch {}
    }
  } catch {}

  const secrets = collectRedactionValues();
  let mpvProbe: Diagnostics["mpvProbe"] = null;
  try {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const { probeMpv } = await import("@/lib/player/mpv");
      const probe = await probeMpv();
      mpvProbe = {
        available: probe.available,
        version: probe.version,
        error: probe.error ? scrubClient(probe.error, secrets) : null,
      };
    }
  } catch {}

  return {
    appVersion: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
    os: osName,
    osVersion: osVer,
    webview: webviewEngine(ua),
    locale: typeof navigator !== "undefined" ? navigator.language : "",
    flags: opts,
    mpvProbe,
    recentErrors: getRecentErrors(secrets, 20),
  };
}

export async function submitErrorReport(args: {
  code: string;
  title: string;
  message: string;
  detail?: string;
}): Promise<{ id: string }> {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const winMatch = ua.match(/Windows NT ([\d.]+)/i);
  const macMatch = ua.match(/Mac OS X ([\d_.]+)/i);
  let os = "unknown";
  let osVersion = "";
  if (winMatch) {
    os = "Windows";
    osVersion = winMatch[1] === "10.0" ? "10/11" : winMatch[1];
  } else if (macMatch) {
    os = "macOS";
    osVersion = macMatch[1].replace(/_/g, ".");
  } else if (/linux/i.test(ua)) {
    os = "Linux";
  }
  const secrets = collectRedactionValues();
  const title = scrubClient(args.title, secrets);
  const message = scrubClient(args.message, secrets);
  const summary = `[${args.code}] ${title}: ${message}`.slice(0, 240);
  const fd = new FormData();
  fd.set("summary", summary);
  fd.set("severity", "high");
  fd.set("steps", "");
  fd.set("expected", "");
  fd.set("actual", message);
  fd.set("reporter_name", "");
  fd.set("reporter_github", "");
  fd.set("reporter_contact", "");
  fd.set("consent_credit", "0");
  fd.set("app_version", typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev");
  fd.set("os", os);
  fd.set("os_version", osVersion);
  fd.set(
    "diagnostics",
    JSON.stringify({
      source: "auto-error-report",
      code: args.code,
      title,
      detail: args.detail ? scrubClient(args.detail, secrets) : null,
      recentErrors: getRecentErrors(secrets, 20),
    }),
  );
  const res = await fetch(`${ENDPOINT}/v1/reports`, { method: "POST", body: fd });
  if (!res.ok) {
    const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(j.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as { id: string };
}

export async function submitBugReport(
  input: BugReportInput,
  diag: Diagnostics,
): Promise<{ id: string }> {
  const fd = new FormData();
  fd.set("summary", input.summary);
  fd.set("severity", input.severity);
  fd.set("steps", input.steps);
  fd.set("expected", input.expected);
  fd.set("actual", input.actual);
  fd.set("reporter_name", input.reporterName);
  fd.set("reporter_github", input.reporterGithub);
  fd.set("reporter_contact", input.reporterContact);
  fd.set("consent_credit", input.consentCredit ? "1" : "0");
  fd.set("app_version", diag.appVersion);
  fd.set("os", diag.os);
  fd.set("os_version", diag.osVersion);
  fd.set("ua", diag.webview);
  fd.set("locale", diag.locale);
  fd.set(
    "diagnostics",
    JSON.stringify({
      flags: diag.flags,
      mpvProbe: diag.mpvProbe,
      recentErrors: diag.recentErrors,
    }),
  );
  for (const f of input.files) fd.append("files", f, f.name);

  const res = await fetch(`${ENDPOINT}/v1/reports`, { method: "POST", body: fd });
  if (!res.ok) {
    const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(j.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as { id: string };
}
