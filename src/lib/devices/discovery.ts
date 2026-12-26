import { WEB_PORT } from "@/lib/remote/protocol";
import type { PairedHarbor } from "@/lib/lan-trust";

/** `tv` marks an LG TV waiting to show a code: only desktop Harbor can pair with it. */
export type NearbyDevice = { id: string; host: string; name: string; tv?: boolean };

export function lanAddress(host: string) {
  const p = host.split(".");
  return (
    p.length === 4 &&
    p.every((s) => /^(0|[1-9]\d{0,2})$/.test(s) && Number(s) < 256) &&
    (p[0] === "10" ||
      (p[0] === "192" && p[1] === "168") ||
      (p[0] === "172" && Number(p[1]) >= 16 && Number(p[1]) <= 31))
  );
}

// The browser can offer the Harbor serving this page before any trust
// exists. Never use a query parameter or a forwarded hostname for pairing.
export function servingHost(page: Pick<Location, "hostname" | "port" | "protocol">) {
  if (page.protocol !== "http:" || page.port !== String(WEB_PORT)) return;
  const host = page.hostname;
  if (
    lanAddress(host) ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    /^[a-z0-9][a-z0-9-]{0,62}\.local$/i.test(host)
  )
    return host;
}

export function nearbyDevices(
  records: unknown[],
  paired: Pick<PairedHarbor, "peerId" | "host">[],
  origin?: string,
): NearbyDevice[] {
  const ids = new Set(paired.map((p) => p.peerId));
  const hosts = new Set(paired.map((p) => p.host));
  const devices: NearbyDevice[] = [];
  for (const item of records) {
    if (!item || typeof item !== "object") continue;
    const { id, name, host, port, commandable, isSelf, tv } = item as Record<string, unknown>;
    if (
      isSelf ||
      (commandable !== true && tv !== true) ||
      port !== WEB_PORT ||
      typeof host !== "string" ||
      !lanAddress(host) ||
      hosts.has(host) ||
      typeof id !== "string" ||
      !id ||
      id.length > 128 ||
      ids.has(id) ||
      typeof name !== "string" ||
      !name.trim()
    )
      continue;
    ids.add(id);
    hosts.add(host);
    devices.push({
      id,
      host,
      name: name.trim().slice(0, 128),
      ...(tv === true ? { tv: true } : {}),
    });
  }
  if (origin && !hosts.has(origin)) devices.unshift({ id: "", name: "", host: origin });
  return devices;
}

/** The TV stops its helper service when idle; starting it again and browsing takes over 6 seconds. */
const WEBOS_DISCOVERY_MS = 15_000;

export function webOsDiscovery(): Promise<unknown[]> {
  return new Promise((resolve) => {
    type Service = {
      onservicecallback: (body: string) => void;
      call: (url: string, args: string) => void;
      cancel: () => void;
    };
    let service: Service | undefined;
    const timeout = setTimeout(() => {
      resolve([]);
      service?.cancel();
    }, WEBOS_DISCOVERY_MS);
    try {
      service = new (
        window as unknown as { PalmServiceBridge: new () => Service }
      ).PalmServiceBridge();
      service.onservicecallback = (raw) => {
        clearTimeout(timeout);
        try {
          const result = JSON.parse(raw);
          resolve(result.returnValue && Array.isArray(result.devices) ? result.devices : []);
        } catch {
          resolve([]);
        }
      };
      service.call("luna://app.harbor.tv.setup/discover", "{}");
    } catch {
      clearTimeout(timeout);
      resolve([]);
    }
  });
}

let recent: { time: number; result: Promise<unknown[]> } | undefined;
export function nativeDiscovery() {
  if (!recent || Date.now() - recent.time > 5000) {
    recent = {
      time: Date.now(),
      result: import("@/components/play-on-lan")
        .then((m) => m.discoverHarborInstances())
        .then((peers) =>
          peers
            .filter((p) => !p.isSelf && (p.commandable || p.platform === "webos"))
            .map(({ id, name, host, port, commandable, platform }) => ({
              id,
              name,
              host,
              port,
              commandable,
              ...(platform === "webos" ? { tv: true } : {}),
            })),
        )
        .catch(() => []),
    };
  }
  return recent.result;
}
