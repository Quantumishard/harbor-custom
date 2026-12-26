import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom";

const addon = { transportUrl: "https://a.invalid/manifest.json", manifest: { id: "a", name: "a" } };

/** What the picker writes down as the add-ons of the Stremio account, and to the log. */
async function openPicker(account: () => Promise<unknown[]>) {
  const recorded: number[] = [];
  const log: string[] = [];
  const { useAddons } = evaluateModule("src/views/play-picker/use-addons.ts", {
    "@/lib/addon-store": {
      fetchInstalledAddons: async () => [],
      fetchManifestAt: async () => null,
      filterEnabled: (list: unknown[]) => list,
    },
    "@/lib/addons": { cachedUserAddons: account, withDebridKeys: (list: unknown[]) => list },
    "@/lib/auth": { resolveEffectiveStremioAuthKey: () => "made-up" },
    "@/lib/nuvio/nuvio-client": {
      isNuvioSignedIn: () => false,
      isNuvioProviderActive: () => false,
    },
    "@/lib/nuvio/nuvio-sync": { fetchNuvioAddons: async () => [] },
    "@/lib/nuvio/nuvio-addon-registry": {
      recordStremioAddons: (list: unknown[]) => recorded.push(list.length),
      recordNuvioAddons: () => {},
    },
    "@/lib/addons-store/adult-filter": { filterAdultAddons: (list: unknown) => list },
    "@/lib/addons-store/reorder": { applyOrderToItems: () => {}, loadDisplayOrder: () => [] },
    "@/lib/streams/plugins": {
      loadStreamPlugins: async () => {},
      pluginAddons: () => [],
      pluginListKey: () => "",
      setStreamPluginConfig: () => {},
      subscribeStreamPluginList: () => () => {},
    },
  });
  const Picker = () => {
    useAddons("made-up", { tbKey: "a-secret-key", hideContent: {} } as never);
    return null;
  };
  const info = console.info;
  console.info = (...words) => log.push(words.join(" "));
  try {
    await withDomPage(({ render }) => render(createElement(Picker)));
  } finally {
    console.info = info;
  }
  return { recorded, log: log.join("\n") };
}

test("the picker does not remember a missed answer as an account without add-ons", async () => {
  assert.deepEqual((await openPicker(async () => [addon])).recorded, [1]);
  const missed = await openPicker(async () => {
    throw new Error("no answer");
  });
  assert.deepEqual(missed.recorded, []);
});

test("the picker's log says that a debrid key is set, not what it is", async () => {
  const { log } = await openPicker(async () => []);
  assert.match(log, /tbKey=set/);
  assert.doesNotMatch(log, /a-secret/);
});
