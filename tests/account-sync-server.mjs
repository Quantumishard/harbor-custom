import { createServer } from "node:http";
import { createRequire } from "node:module";

/** The account sync endpoints in memory. HARBOR_SYNC_ROUTER points at the real server module instead. */
export async function startSyncServer() {
  const routes = new Map();
  const files = new Map();
  const locks = new Map();
  const router = {
    get: (path, handler) => routes.set(`GET ${path}`, handler),
    post: (path, handler) => routes.set(`POST ${path}`, handler),
  };
  const real = process.env.HARBOR_SYNC_ROUTER;
  if (real) {
    createRequire(import.meta.url)(real)({
      express: { Router: () => router },
      now: () => Date.now(),
      rateLimit: () => true,
      sessionFromReq: (req) => ({ userId: req.user }),
      userById: (id) => ({ id, flags: {} }),
      store: {
        ensureSyncUser: async () => {},
        syncKey: (id) => id,
        withKey: async (key, fn) => {
          const next = (locks.get(key) ?? Promise.resolve()).then(fn);
          locks.set(
            key,
            next.catch(() => {}),
          );
          return next;
        },
        readSyncDomain: async (id, domain) => {
          const raw = files.get(`${id}/${domain}`);
          return raw ? JSON.parse(raw.toString("utf8")) : null;
        },
        writeSyncDomain: async (id, domain, buf) => files.set(`${id}/${domain}`, buf),
      },
    });
  } else {
    const docsOf = (user) => files.get(user) ?? files.set(user, new Map()).get(user);
    router.get("/sync/v1/state", (req, res) => {
      const docs = [...docsOf(req.user).values()];
      const rev = docs.reduce((sum, doc) => sum + doc.rev, 0);
      const unchanged = rev > 0 && req.query.since === String(rev);
      res.json({ rev, serverTime: "", unchanged, docs: unchanged ? [] : docs });
    });
    router.post("/sync/v1/push", (req, res) => {
      const docs = docsOf(req.user);
      const results = req.body.writes.map((w) => {
        const current = docs.get(w.key);
        if (current && current.rev !== w.baseRev) return { key: w.key, ok: false, current };
        if (w.clear) {
          docs.delete(w.key);
          return { key: w.key, ok: true, rev: 0 };
        }
        const rev = (current?.rev ?? 0) + 1;
        docs.set(w.key, { key: w.key, rev, at: "", value: w.value });
        return { key: w.key, ok: true, rev };
      });
      res.json({ serverTime: "", results });
    });
  }
  const requests = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname.replace("/themes/api", "");
      const handler = routes.get(`${req.method} ${path}`);
      const user = (req.headers.authorization ?? "").replace("Bearer token-", "");
      requests.push({ path, user, body });
      let status = 200;
      const reply = {
        status: (code) => ((status = code), reply),
        json: (value) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(value));
          return reply;
        },
      };
      if (!handler) return reply.status(404).json({ error: "not_found" });
      const query = Object.fromEntries(url.searchParams);
      const request = { user, query, headers: req.headers, body: body ? JSON.parse(body) : {} };
      await handler(request, reply, (error) => reply.status(500).json({ error: String(error) }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => server.close(),
  };
}
