// LG runs this service on Node 12 on webOS 22. Keep the listener tied to the
// foreground device pairing subscription, including when the OS kills the web app.
const http = require("http");
const os = require("os");
const Service = require("webos-service");
const { WebSocketServer } = require("ws");
const service = new Service("app.harbor.tv.setup");
const port = 11471;
// Desktop Harbor's own pages. A website open on the network must not start a pairing.
const desktopOrigins = ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"];
let active;

function address() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces).sort()) {
    const found = interfaces[name].find(
      (ip) =>
        !ip.internal &&
        ip.family === "IPv4" &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.address),
    );
    if (found) return found.address;
  }
}

function listen(message, pairing) {
  const ip = address();
  if (!ip) {
    message.respond({ returnValue: false, errorText: "noAddress" });
    return;
  }
  const server = http.createServer((_req, res) => res.writeHead(404).end());
  const sockets = new Set();
  const ws = new WebSocketServer({ noServer: true, maxPayload: 32768 });
  let id = 0;
  const send = (event) => message.respond({ returnValue: true, subscribed: true, ...event });
  function close() {
    if (active !== session) return;
    active = null;
    clearInterval(timer);
    if (silence) silence();
    for (const socket of sockets) socket.destroy();
    ws.close();
    server.close();
  }
  let silence;
  const session = { token: message.uniqueToken, close, clients: new Map() };
  active = session;
  const timer = setInterval(() => {
    if (ip !== address()) {
      send({ event: "changed" });
      close();
    }
  }, 10000);
  server.maxConnections = 24;
  server.setTimeout(30000);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("error", () => {
    message.respond({ returnValue: false, errorText: "bind" });
    close();
  });
  server.on("upgrade", (req, socket, head) => {
    if (
      req.headers.host !== ip + ":" + port ||
      !desktopOrigins.includes(req.headers.origin) ||
      req.url !== "/api/remote" ||
      ws.clients.size >= 5
    )
      return socket.destroy();
    ws.handleUpgrade(req, socket, head, (client) => {
      const clientId = ++id;
      session.clients.set(clientId, client);
      send({ event: "join", clientId, host: socket.remoteAddress });
      let last = 0;
      let frames = 0;
      client.on("error", () => client.terminate());
      client.on("close", () => {
        session.clients.delete(clientId);
        if (active === session) send({ event: "leave", clientId });
      });
      client.on("message", (data, binary) => {
        if (Date.now() - last > 1000) {
          last = Date.now();
          frames = 0;
        }
        if (binary || ++frames > 16) return client.terminate();
        const raw = data.toString();
        if (active !== session) return;
        try {
          if (JSON.parse(raw).t === "harborSetup") return;
        } catch {
          return;
        }
        send({ event: "frame", clientId, raw });
      });
    });
  });
  server.listen(port, ip, () => {
    if (active !== session) return server.close();
    silence = require("./discovery.cjs").announce({ ...pairing, port });
    send({ event: "ready", ip });
  });
}

function allowed(message) {
  return message.sender === "app.harbor.tv" || (message.sender || "").startsWith("app.harbor.tv ");
}

// Lets a computer ask this TV for a pairing code while the TV app keeps the subscription.
service.register(
  "pairing",
  (message) => {
    const { id, name } = message.payload || {};
    if (
      !allowed(message) ||
      !message.isSubscription ||
      !/^[a-f0-9]{32}$/.test(id) ||
      typeof name !== "string"
    )
      return message.respond({ returnValue: false, errorText: "forbidden" });
    if (active) active.close();
    listen(message, { id, name: name.slice(0, 64) });
  },
  (message) => {
    if (active && active.token === message.uniqueToken) active.close();
  },
);

service.register("reply", (message) => {
  const { clientId, frame } = message.payload || {};
  const client = allowed(message) && active && active.clients.get(clientId);
  if (!client || client.readyState !== 1) return message.respond({ returnValue: false });
  client.send(JSON.stringify(frame));
  message.respond({ returnValue: true });
});

service.register("discover", async (message) => {
  if (!allowed(message)) return message.respond({ returnValue: false });
  const { discover } = require("./discovery.cjs");
  message.respond({ returnValue: true, devices: await discover() });
});
