import { androidRelease } from "./android-release";
import { compareVersions } from "./compare-versions";
import { RELEASES_URL } from "./release-links";

type Device =
  | { kind: "webos" }
  | { kind: "android"; tv: boolean; abi: string }
  | { kind: "standalone-tv" };
export type DeviceUpdate =
  | { kind: "webos" | "standalone-tv"; version: string; url: string; name: string }
  | ({ kind: "android" } & NonNullable<ReturnType<typeof androidRelease>>);
type Result =
  | { status: "available"; update: DeviceUpdate }
  | { status: "uptodate" | "unavailable"; update?: never };

export function deviceRelease(raw: unknown, installed: string, device: Device): Result {
  if (!raw || typeof raw !== "object") throw new Error("Invalid release");
  const release = raw as Parameters<typeof androidRelease>[0];
  if (
    typeof release.tag_name !== "string" ||
    typeof release.draft !== "boolean" ||
    typeof release.prerelease !== "boolean" ||
    !Array.isArray(release.assets)
  )
    throw new Error("Invalid release");
  // Harbor's published latest tag can carry -beta even when GitHub marks it as a release.
  const match = /^v?(\d+\.\d+\.\d+)(?:-beta)?$/.exec(release.tag_name);
  if (!match || release.draft || release.prerelease) return { status: "unavailable" };
  const version = match[1];
  if (compareVersions(version, installed) <= 0) return { status: "uptodate" };
  if (device.kind === "android") {
    const update = androidRelease(release, installed, device.tv, device.abi);
    return update
      ? { status: "available", update: { kind: "android", ...update } }
      : { status: "unavailable" };
  }
  const url = RELEASES_URL + "/tag/" + release.tag_name;
  if (device.kind === "standalone-tv") {
    // The older standalone TV shell has no native ABI lookup or installer.
    const apk = androidRelease(release, installed, true, "universal");
    if (!apk) return { status: "unavailable" };
    return {
      status: "available",
      update: {
        kind: device.kind,
        version,
        url,
        name: apk.url.slice(apk.url.lastIndexOf("/") + 1),
      },
    };
  }
  const name = "app.harbor.tv_" + version + "_all.ipk";
  if (
    !release.assets.some(
      (file) => file?.name === name && Number.isSafeInteger(file.size) && file.size > 0,
    )
  )
    return { status: "unavailable" };
  return { status: "available", update: { kind: "webos", version, url, name } };
}

export const DEVICE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;
type State = {
  status: Result["status"] | "checking" | "idle" | "error";
  update?: DeviceUpdate;
  notice: string | null;
};

export function createDeviceUpdater(read: () => Promise<Result>, now = Date.now) {
  let state: State = { status: "idle", notice: null };
  let nextCheck = 0;
  let announced: string | null = null;
  const listeners = new Set<() => void>();
  function set(next: State) {
    state = next;
    for (const listener of listeners) listener();
  }
  async function check(manual: boolean) {
    if (state.status === "checking" || (!manual && now() < nextCheck)) return;
    nextCheck = now() + DEVICE_CHECK_INTERVAL;
    set({ status: "checking", notice: null });
    try {
      const result = await read();
      const version = result.update?.version;
      const notice = version && !manual && announced !== version ? version : null;
      if (version) announced = version;
      set({ ...result, notice });
    } catch {
      nextCheck = now() + 15 * 60 * 1000;
      set({ status: "error", notice: null });
    }
  }
  return {
    check,
    snapshot: () => state,
    hideNotice: () => set({ ...state, notice: null }),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
