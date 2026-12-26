import { WEB_PORT } from "./protocol";

export function parsePairingLink(input: string) {
  try {
    const url = new URL(input.trim());
    const key = url.searchParams.get("k");
    const host = url.hostname;
    if (
      url.protocol !== "http:" ||
      url.port !== String(WEB_PORT) ||
      !["/remote", "/", "/reader"].includes(url.pathname) ||
      url.username ||
      url.password ||
      !key ||
      !/^[a-f0-9]{64}$/.test(key)
    )
      return null;
    if (
      !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
      !/^\d+\.\d+\.\d+\.\d+$/.test(host)
    )
      return null;
    return { host, key };
  } catch {
    return null;
  }
}
