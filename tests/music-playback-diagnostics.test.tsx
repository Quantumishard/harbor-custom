import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";

const report = JSON.stringify({ schema: 1, activeEngine: "none", recentEvents: [] });
const compile = (path: string) =>
  ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
const diagnosticCode = compile("src/components/music/music-playback-diagnostics.tsx");
const connectionsCode = compile("src/components/music/music-connections.tsx");

function fixture() {
  const dom = new JSDOM("<main id='root'></main>", { url: "https://fixture.invalid" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.getElementById("root")!);
  const requests: unknown[] = [];
  const copies: string[] = [];
  let player: { phase: string; current: { connectorId: string } | null; error: string | null } = {
    phase: "idle",
    current: null,
    error: null,
  };
  let failClipboard = false;
  let failRequest = false;
  let failConnections = false;
  let pending: (() => void) | undefined;
  let hold = false;
  const noop = () => null;
  const deps: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsx,
    "@tauri-apps/api/core": {
      invoke: async (command: string, args: unknown) => {
        assert.equal(command, "music_playback_diagnostics");
        requests.push(args);
        if (hold)
          await new Promise<void>((resolve) => {
            pending = resolve;
          });
        if (failRequest) throw Error("unavailable");
        return report;
      },
    },
    "@/components/icons/music-icons": {
      Copy: noop,
      Captions: noop,
      ChevronLeft: noop,
      Music2: noop,
    },
    "@/lib/clipboard-text": {
      copyText: async (value: string) => {
        copies.push(value);
        return !failClipboard;
      },
    },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/music/player": { getMusicState: () => player },
    "./music-connections/buttons": { SECONDARY_BUTTON: "button" },
    "@/components/music/music-connections/connection-row": {
      errorText: String,
      MusicConnectionRow: () => React.createElement("li", null, "Provider"),
      SECONDARY_BUTTON: "button",
    },
    "@/lib/music/use-lyrics-provider-settings": { useNeteaseLyricsEnabled: () => false },
    "@/lib/music/lyrics-provider-settings": { setNeteaseLyricsEnabled() {} },
    "@/lib/music/catalog": {
      loadConnections: async () => {
        if (failConnections) throw Error("offline");
        return [{ id: "catalog", kind: "catalog", status: "connected" }];
      },
    },
    "@/lib/music/source-consent": { hydrateMusicSourceConsent: async () => {} },
    "./music-source-consent": { MusicSourceConsent: noop },
  };
  function load(code: string) {
    const exports: Record<string, any> = {};
    new Function("require", "exports", code)((name: string) => {
      assert.ok(name in deps, "Unexpected import: " + name);
      return deps[name];
    }, exports);
    return exports;
  }
  const { MusicPlaybackDiagnostics } = load(diagnosticCode);
  deps["./music-playback-diagnostics"] = { MusicPlaybackDiagnostics };
  const { MusicConnections, MusicConnectionsProvider } = load(connectionsCode);
  const button = () =>
    Array.from(document.querySelectorAll("button")).find(
      (item) => item.textContent?.trim() === "music.recovery.copyDiagnostics",
    )!;
  const status = () => document.querySelector('[role="status"]')?.textContent;
  return {
    requests,
    copies,
    button,
    status,
    setPlayer: (next: typeof player) => {
      player = next;
    },
    setClipboardFailure: () => {
      failClipboard = true;
    },
    setRequestFailure: () => {
      failRequest = true;
    },
    setConnectionsFailure: () => {
      failConnections = true;
    },
    hold: () => {
      hold = true;
    },
    async release() {
      await React.act(async () => pending?.());
    },
    async renderSources() {
      await React.act(async () =>
        root.render(
          React.createElement(
            MusicConnectionsProvider,
            null,
            React.createElement(MusicConnections),
          ),
        ),
      );
    },
    async renderRecovery() {
      await React.act(async () =>
        root.render(
          React.createElement(MusicPlaybackDiagnostics, {
            compact: true,
            context: { failure: "HTTP 403", connector: "youtube" },
          }),
        ),
      );
    },
    async click() {
      assert.ok(button());
      await React.act(async () => button().click());
    },
    async dispose() {
      await React.act(async () => root.unmount());
      dom.window.close();
      delete (globalThis as { window?: Window }).window;
      delete (globalThis as { document?: Document }).document;
    },
  };
}

test("Sources has diagnostics after Catalog even when idle; reads live state on each click", async () => {
  const f = fixture();
  try {
    await f.renderSources();
    const headings = [...document.querySelectorAll("h3")].map((h) => h.textContent);
    assert.deepEqual(headings.slice(-2), ["music.connections.catalog", "Diagnostics"]);
    await f.click();
    assert.deepEqual(f.requests[0], { failure: "", connector: null });
    assert.equal(f.copies[0], report);
    assert.equal(f.status(), "music.recovery.diagnosticsCopied");
    f.setPlayer({ phase: "playing", current: { connectorId: "spotify" }, error: null });
    await f.click();
    assert.deepEqual(f.requests[1], { failure: "", connector: "spotify" });
    f.setPlayer({ phase: "error", current: { connectorId: "tidal" }, error: "HTTP 403" });
    await f.click();
    assert.deepEqual(f.requests[2], { failure: "HTTP 403", connector: "tidal" });
  } finally {
    await f.dispose();
  }
});

test("Sources diagnostics remain accessible when connection loading fails", async () => {
  const f = fixture();
  try {
    f.setConnectionsFailure();
    await f.renderSources();
    await f.click();
    assert.equal(f.copies[0], report);
  } finally {
    await f.dispose();
  }
});

test("diagnostics prevent duplicate collection and offer manual copy if clipboard fails", async () => {
  const f = fixture();
  try {
    f.hold();
    f.setClipboardFailure();
    await f.renderSources();
    await f.click();
    assert.equal(f.button().disabled, true);
    assert.equal(f.status(), "music.recovery.diagnosticsCollecting");
    await f.click();
    assert.equal(f.requests.length, 1);
    await f.release();
    assert.equal(f.button().disabled, false);
    assert.equal(f.status(), "music.recovery.diagnosticsFailed");
    const textarea = document.querySelector("textarea")!;
    assert.equal(textarea.value, report);
    assert.ok(textarea.readOnly);
  } finally {
    await f.dispose();
  }
});

test("failed native collection reports failure, without a bogus report", async () => {
  const f = fixture();
  try {
    f.setRequestFailure();
    await f.renderSources();
    await f.click();
    assert.equal(f.status(), "music.recovery.diagnosticsFailed");
    assert.equal(f.copies.length, 0);
    assert.equal(document.querySelector("textarea"), null);
  } finally {
    await f.dispose();
  }
});

test("recovery still exports the failed source rather than the current player", async () => {
  const f = fixture();
  try {
    f.setPlayer({ phase: "playing", current: { connectorId: "spotify" }, error: null });
    await f.renderRecovery();
    await f.click();
    assert.deepEqual(f.requests[0], { failure: "HTTP 403", connector: "youtube" });
    assert.equal(f.copies[0], report);
  } finally {
    await f.dispose();
  }
});
