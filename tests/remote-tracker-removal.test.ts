import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";

test("a remote removal waits for its own result and fails once if the connection closes", () => {
  const sent: string[] = [];
  let socket: Socket;
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    onmessage!: (event: { data: string }) => void;
    constructor() {
      socket = this;
    }
    send(data: string) {
      sent.push(data);
    }
    close() {}
  }
  const events = { addEventListener() {}, removeEventListener() {} };
  const hook = hookHarness(
    "src/lib/remote/use-remote-client.ts",
    "useRemoteClient",
    {
      "./protocol": { remoteWsUrl: () => "ws://localhost", idleSnapshot: () => ({}) },
      "./remote-auth": { readRemoteKey: () => null },
    },
    {
      WebSocket: Socket,
      window: { ...events, setInterval: () => 1, clearInterval() {} },
      document: events,
    },
  );
  const render = () => hook.render("localhost");
  const receive = (msg: unknown) => socket.onmessage({ data: JSON.stringify(msg) });
  const command = { action: "libraryAction", op: { kind: "mal", status: null } };
  const results: boolean[] = [];
  const record = (ok: boolean) => results.push(ok);
  render();
  receive({ t: "snapshot", snapshot: {} });
  const client = render();
  try {
    assert.ok(client.sendCommand(command, record));
    const { id } = JSON.parse(sent[0]);
    receive({ t: "ack", id: "unrelated", ok: true });
    assert.deepEqual(results, []);
    receive({ t: "ack", id, ok: false });
    receive({ t: "ack", id, ok: true });
    assert.deepEqual(results, [false]);
    assert.ok(client.sendCommand(command, record));
    receive({ t: "ack", id: JSON.parse(sent[1]).id, ok: true });
    assert.ok(client.sendCommand(command, record));
    client.disconnect();
    render();
    assert.deepEqual(results, [false, true, false]);
  } finally {
    hook.unmount();
  }
});
