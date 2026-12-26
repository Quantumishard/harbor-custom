import { Bonjour } from "bonjour-service";

// Lets a computer find this TV while its devices page is open. "cmd" stays off:
// the TV can show a pairing code, but nothing can control it through this port.
export function announce({ id, name, port }) {
  const label = "harbor-tv-" + id.slice(0, 6);
  const mdns = new Bonjour({}, () => {});
  mdns.server.mdns.on("error", () => {});
  mdns.publish({
    name: label,
    type: "harbor-app",
    host: label + ".local",
    port,
    disableIPv6: true,
    txt: { id, name, ver: "1", plat: "webos", cmd: "0" },
  });
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    mdns.unpublishAll(() => mdns.destroy());
  };
}

// Only browse Harbor advertisements. No listener remains between requests.
export function discover() {
  return new Promise((resolve) => {
    const devices = [];
    let mdns;
    let browser;
    let done = false;
    const timer = setTimeout(finish, 2200);
    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (browser) browser.stop();
      if (mdns) mdns.destroy();
      resolve(devices);
    }
    try {
      mdns = new Bonjour({}, finish);
      mdns.server.mdns.on("error", finish);
      browser = mdns.find({ type: "harbor-app" }, ({ txt, addresses, port }) => {
        if (devices.length >= 32 || !txt || txt.cmd !== "1" || port !== 11471) return;
        const host = addresses.find((ip) =>
          /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip),
        );
        if (host) devices.push({ id: txt.id, name: txt.name, host, port, commandable: true });
      });
    } catch {
      finish();
    }
  });
}
