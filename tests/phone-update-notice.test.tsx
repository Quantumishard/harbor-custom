import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { later } from "./helpers/window-keys.tsx";

Object.assign(globalThis, { __APP_VERSION__: "1.0.0", self: window, Image: class {} });
globalThis.MutationObserver ??= window.MutationObserver;
Object.assign(window, {
  __TAURI_INTERNALS__: {
    invoke: async (command: string) => (command === "android_system" ? { abi: "arm64" } : null),
    transformCallback: () => 0,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: "android", os_type: "android" },
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
});
const { createRoot } = await import("react-dom/client");
const { inApp } = await import("./helpers/in-app.tsx");
const { usesAndroidMpv } = await import("@/lib/platform");
const { useView } = await import("@/lib/view");
const { deviceUpdates } = await import("@/lib/updater/device-updates");
const { UpdateRoot } = await import("@/components/update/update-root");

const asked: string[] = [];
globalThis.fetch = async (address) => {
  const url = String(address);
  asked.push(url);
  if (!url.endsWith("/releases/latest")) throw new TypeError("Failed to fetch");
  return Response.json({
    tag_name: "v1.1.0",
    draft: false,
    prerelease: false,
    assets: [{ name: "Harbor-1.1.0-phone-arm64.apk", size: 5, digest: "sha256:" + "a".repeat(64) }],
  });
};

const notice = () => document.querySelector<HTMLElement>("[data-device-update-notice]");
let place = "";
function Place() {
  const { topKind, settingsSectionRequest } = useView();
  place = `${topKind} ${settingsSectionRequest.section}`;
  return null;
}

test("an Android phone looks for updates by itself, and its notice opens Updates", async (t) => {
  assert.equal(usesAndroidMpv(), true);
  const root = createRoot(document.getElementById("root")!);
  t.after(() => act(() => root.unmount()));
  await act(() =>
    root.render(
      inApp(
        <>
          <Place />
          <UpdateRoot />
        </>,
      ),
    ),
  );
  await act(() => deviceUpdates.check(false));
  assert.equal(asked.filter((url) => url.endsWith("/releases/latest")).length, 1);
  assert.match(notice()!.textContent!, /Harbor 1\.1\.0/);

  // The bars are away while reading: the notice waits for them.
  await act(async () => void (document.documentElement.dataset.chromeHidden = "true"));
  await later(0);
  assert.equal(notice(), null);
  await act(async () => void delete document.documentElement.dataset.chromeHidden);
  await later(0);

  await act(() => notice()!.querySelector("button")!.click());
  assert.equal(notice(), null);
  assert.equal(place, "settings updates");
});
