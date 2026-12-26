import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";
import * as bigPicture from "../src/lib/big-picture";

function mountBridge(player: object | null = null) {
  const host = new EventTarget();
  const calls: string[] = [];
  const bridge = hookHarness(
    "src/lib/remote/remote-open-bridge.tsx",
    "RemoteOpenBridge",
    {
      "@/lib/big-picture": bigPicture,
      "./inject-host-nav": { pressBigPictureKey: (key: string) => calls.push(`key:${key}`) },
      "./phone-playback": {},
      "@/lib/profiles": { useProfiles: () => ({ selectProfile() {} }) },
      "@/lib/view": {
        useView: () => ({
          player,
          setView: (view: string) => calls.push(`view:${view}`),
          openPerson: (id: number) => calls.push(`person:${id}`),
        }),
      },
      "@/lib/local-library/playback": {},
      "@/lib/local-library/player-src": {},
      "@/lib/player/anime-src": {},
      "@/lib/player/local-versions-modal": {},
      "@/lib/media-server/connections": {},
      "@/lib/media-server/index-store": {},
      "@/lib/media-server/selectors": {},
      "@/lib/media-server/playback": {},
      "@/views/big-picture/bp-logic": { BP_NAV_JUMP: { key: "Home" } },
      "@/views/big-picture/bp-play-request": {},
    },
    { window: host },
  );
  bridge.render();
  const send = (detail: object) =>
    host.dispatchEvent(new CustomEvent("harbor:remote-open", { detail }));
  return { calls, send, unmount: () => bridge.unmount() };
}

const home = { action: "goView", view: "home" };
const kinds = () => bigPicture.getBigPictureState().stack.map((route) => route.kind);

test("the paired remote's Home returns Big Picture to Home from any page", (t) => {
  t.after(bigPicture.exitBigPicture);
  bigPicture.enterBigPicture();
  bigPicture.goBigPictureTab("movies");
  bigPicture.pushBigPicture({ kind: "detail", metaId: "movie:tt1" });
  const bridge = mountBridge();
  bridge.send(home);
  assert.deepEqual(kinds(), ["home"]);
  assert.deepEqual(bridge.calls, ["view:home"]);
  bridge.unmount();
});

test("Home on Big Picture's Home jumps to the top bar", (t) => {
  t.after(bigPicture.exitBigPicture);
  bigPicture.enterBigPicture();
  const bridge = mountBridge();
  bridge.send(home);
  assert.deepEqual(bridge.calls, ["view:home", "key:Home"]);
  bridge.unmount();
});

test("Home while playing closes the player without pressing a key in it", (t) => {
  t.after(bigPicture.exitBigPicture);
  bigPicture.enterBigPicture();
  const bridge = mountBridge({ meta: { id: "tt1" } });
  bridge.send(home);
  assert.deepEqual(bridge.calls, ["view:home"]);
  bridge.unmount();
});

test("a person opened from the remote uses the page that is on screen", (t) => {
  t.after(bigPicture.exitBigPicture);
  const bridge = mountBridge();
  const person = { action: "openMeta", metaId: "person:7", metaType: "movie", name: "Ada" };
  bridge.send(person);
  assert.deepEqual(bridge.calls, ["person:7"]);
  bigPicture.enterBigPicture();
  bridge.send(person);
  assert.deepEqual(bridge.calls, ["person:7"]);
  assert.deepEqual(bigPicture.getBigPictureState().stack.at(-1), {
    kind: "person",
    personId: 7,
    name: "Ada",
  });
  bridge.unmount();
});
