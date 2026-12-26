import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";

test("title pages skip inactive indexes and ignore obsolete media server lookups", async () => {
  const server = { id: "one", enabled: true };
  let connections = [];
  const requests = [];
  let changed;
  const hook = hookHarness("src/hooks/use-title-media-servers.ts", "useTitleMediaServers", {
    "@/lib/who-is-there": { useWhoIsThere: () => "somebody" },
    "@/lib/media-server/connections": {
      mediaServerConnections: () => connections,
      subscribeMediaServerConnections: (fn) => {
        changed = fn;
        return () => {
          changed = undefined;
        };
      },
    },
    "@/lib/media-server/index-store": {
      mediaServerItems: (id) =>
        new Promise((resolve, reject) => requests.push({ id, resolve, reject })),
      identityMatches: (a, b) => a.tmdbId === b.tmdbId,
    },
    "@/lib/media-server/selectors": {
      groupMediaServerTitles: (items) =>
        items.map((item) => ({ ...item, connectionIds: [item.connectionId] })),
    },
  });
  const render = () => hook.render("tmdb:tv:42");
  const none = render();
  assert.equal(requests.length, 0);
  connections = [{ ...server, enabled: false }];
  changed();
  await flushPromises();
  assert.equal(requests.length, 0);
  assert.equal(render(), none);
  connections = [server];
  changed();
  assert.equal(requests[0].id, server.id);
  const found = [{ connectionId: server.id, identity: { tmdbId: 42 } }];
  requests[0].resolve(found);
  await flushPromises();
  assert.deepEqual(render(), [server]);
  changed();
  connections = [];
  changed();
  requests[1].resolve(found);
  await flushPromises();
  assert.equal(render(), none);
  connections = [server];
  changed();
  requests[2].reject(new Error("unavailable"));
  await flushPromises();
  assert.equal(render(), none);
  hook.unmount();
  assert.equal(changed, undefined);
});
