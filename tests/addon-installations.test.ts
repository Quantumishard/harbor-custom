import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import {
  debugMatchAdult,
  isAdultInstallation,
  isAdultText,
} from "../src/lib/addons-store/adult-filter.ts";
import type { Addon } from "../src/lib/addons.ts";

function addon(transportUrl: string, id = "test.streams", adult = false): Addon {
  return {
    transportUrl,
    manifest: {
      id,
      name: id,
      version: "1",
      types: ["movie"],
      resources: ["stream"],
      behaviorHints: { adult },
    },
  } as Addon;
}

/** `account` is what the account answers, null for no answer, and `late` what it says the next time. */
async function catalog(
  local: Addon[],
  account: Addon[] | null,
  adultsAllowed = false,
  late?: Addon[],
) {
  const page = new EventTarget();
  const recorded: number[] = [];
  let asked = 0;
  const states: unknown[] = [];
  let cursor = 0;
  let initialized = false;
  const effects: (() => unknown)[] = [];
  const mocks: Record<string, unknown> = {
    react: {
      useMemo: (compute: () => unknown) => compute(),
      useState: (initial: unknown) => {
        const index = cursor++;
        if (!initialized) states[index] = initial;
        return [
          states[index],
          (value: unknown) => {
            states[index] = typeof value === "function" ? value(states[index]) : value;
          },
        ];
      },
      useEffect: (fn: () => unknown) => {
        effects.push(fn);
      },
    },
    "@/lib/auth": {
      useAuth: () => ({ authKey: "fixture" }),
      resolveEffectiveStremioAuthKey: () => "fixture",
    },
    "@/lib/addons": {
      userAddons: async () => {
        const list = asked++ && late ? late : account;
        if (!list) throw new Error("no answer");
        return list;
      },
    },
    "@/lib/addon-store": { fetchInstalledAddons: async () => local },
    "@/lib/providers/stremio-addons": { listAddons: async () => ({ addons: [] }) },
    "./adult-filter": { isAdultInstallation },
    "./community": { fetchCommunityAddons: async () => [], fetchManifest: async () => null },
    "./curated": { CURATED_ADDONS: [] },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { nuvioAddonMode: "separate", accountProvider: "stremio" },
      }),
    },
    "@/lib/nuvio/nuvio-client": {
      isNuvioSignedIn: () => false,
      isNuvioProviderActive: () => false,
    },
    "@/lib/nuvio/nuvio-sync": { fetchNuvioAddons: async () => [] },
    "@/lib/nuvio/nuvio-addon-registry": {
      recordStremioAddons: (list: Addon[]) => recorded.push(list.length),
      recordNuvioAddons: () => {},
    },
  };
  const exports = {} as typeof import("../src/lib/addons-store/store.ts");
  const compiled = ts.transpileModule(
    readFileSync(new URL("../src/lib/addons-store/store.ts", import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
  new Function("require", "exports", "window", compiled)(
    (id: string) => {
      assert.ok(id in mocks, id);
      return mocks[id];
    },
    exports,
    page,
  );
  const draw = async () => {
    cursor = 0;
    exports.useAddonsCatalog(adultsAllowed);
    initialized = true;
    const stops = effects.splice(0).map((fn) => fn());
    await new Promise((resolve) => setImmediate(resolve));
    return () => stops.forEach((stop) => typeof stop === "function" && stop());
  };
  let leave = await draw();
  if (late) {
    const before = [...states];
    page.dispatchEvent(new Event("harbor:account-addons-arrived"));
    assert.notDeepEqual(states, before, "the page reads its list again");
    leave();
    leave = await draw();
  }
  cursor = 0;
  const result = exports.useAddonsCatalog(adultsAllowed);
  leave();
  assert.equal(result.loading, false);
  return { ...result, recorded };
}

test("same manifest with different configurations remains individually removable", async () => {
  const one = addon("https://addon.invalid/config-one/manifest.json");
  const two = addon("https://addon.invalid/config-two/manifest.json");
  const result = await catalog([one, two], [one]);
  assert.equal(result.byId.size, 1, "discovery still groups by manifest");
  assert.deepEqual(
    result.installedAddons.map((a) => a.transportUrl),
    [one.transportUrl, two.transportUrl],
  );
  assert.equal(result.installedAddons[0].source, "stremio-user");
});

test("the account's add-ons join the installed ones when they come late", async () => {
  const here = addon("https://here.invalid/manifest.json", "here");
  const there = addon("https://there.invalid/manifest.json", "there");
  const result = await catalog([here], null, false, [there]);
  assert.deepEqual(result.recorded, [1], "a missed answer is not remembered as an empty account");
  assert.deepEqual(
    result.installedAddons.map((a) => a.transportUrl),
    [there.transportUrl, here.transportUrl],
  );
});

test("case-sensitive configuration paths remain distinct while host case is normalized", async () => {
  const result = await catalog(
    [
      addon("https://ADDON.invalid/TokenA/manifest.json"),
      addon("https://addon.invalid/tokena/manifest.json"),
    ],
    [addon("https://addon.invalid/TokenA/manifest.json")],
  );
  assert.equal(result.installedAddons.length, 2);
});

test("installed rows retain hidden-provider and adult filtering", async () => {
  const items = [
    addon("https://a.invalid/manifest.json"),
    addon("https://b.invalid/manifest.json", "private.streams", true),
    addon("https://c.invalid/manifest.json", "com.opensubtitles.v3"),
  ];
  assert.equal((await catalog(items, [])).installedAddons.length, 1);
  assert.equal((await catalog(items, [], true)).installedAddons.length, 2);
});

test("catalog filtering preserves distinct fields, whole words, accents and substitutions", () => {
  for (const [fields, expected] of [
    [["p.ø.r.n"], false],
    [["p.ó.r.n"], true],
    [["p0rn"], true],
    [["po", "rn"], false],
    [[undefined, null, "a JAV film"], true],
    [["javascript"], false],
    [["J@V"], true],
    [[""], false],
  ] as const) {
    assert.equal(isAdultText(...fields), expected);
    assert.equal(debugMatchAdult(...fields) !== null, expected);
  }
});
