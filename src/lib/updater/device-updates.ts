import { invoke } from "@tauri-apps/api/core";
import { useState, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import { isAndroidTvBuild, isWebOsTv, usesAndroidMpv } from "@/lib/platform";
import { safeFetch } from "@/lib/safe-fetch";
import { createDeviceUpdater, deviceRelease } from "./device-release";
import { GITHUB_RELEASES_API_URL } from "./release-links";

export const deviceUpdates = createDeviceUpdater(async () => {
  const webos = isWebOsTv();
  const device = webos
    ? { kind: "webos" as const }
    : !usesAndroidMpv()
      ? { kind: "standalone-tv" as const }
      : {
          kind: "android" as const,
          tv: isAndroidTvBuild(),
          abi: (await invoke<{ abi: string }>("android_system", { request: { action: "abi" } }))
            .abi,
        };
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    const response = await safeFetch(GITHUB_RELEASES_API_URL + "/latest", {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw Error("Release check failed");
    return deviceRelease(await response.json(), __APP_VERSION__, device);
  } finally {
    window.clearTimeout(timeout);
  }
});

export function useDeviceUpdate() {
  const t = useT();
  const { status, update } = useSyncExternalStore(
    deviceUpdates.subscribe,
    deviceUpdates.snapshot,
    deviceUpdates.snapshot,
  );
  const [install, setInstall] = useState<"idle" | "busy" | "failed">("idle");
  const busy = install === "busy" || status === "checking";
  const action =
    install === "busy"
      ? t("Downloading")
      : status === "checking"
        ? t("Checking")
        : update?.kind === "android"
          ? t("Update now")
          : t("Check for updates");
  const label = update
    ? t("Harbor {version} available", { version: update.version })
    : "Harbor " + __APP_VERSION__;
  const description =
    install === "failed"
      ? t("Failed")
      : status === "error"
        ? t("Couldn't reach the update server. Try again in a moment.")
        : status === "checking"
          ? t("Checking GitHub for a newer build.")
          : status === "uptodate"
            ? t("You're on the latest version.")
            : status === "available"
              ? t("A new version is ready to download.")
              : status === "unavailable"
                ? isWebOsTv()
                  ? t("No compatible webOS package available")
                  : t("No compatible APK available")
                : "GitHub · " +
                  (isWebOsTv() ? "webOS" : isAndroidTvBuild() ? "Android TV" : "Android");
  async function activate() {
    if (busy) return;
    if (update?.kind !== "android") return deviceUpdates.check(true);
    setInstall("busy");
    try {
      const { version, url, digest } = update;
      await invoke("android_system", { request: { action: "install", version, url, digest } });
      setInstall("idle");
    } catch {
      setInstall("failed");
    }
  }
  return { label, description, action, activate, busy, update };
}
