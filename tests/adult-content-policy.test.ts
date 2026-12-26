import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { hookHarness } from "./helpers/hook-harness";
import { checkAdultAddonInstall } from "../src/lib/addon-store.ts";
import { adultContentHidden, setActiveAdultFilter } from "../src/lib/addons-store/adult-filter.ts";
import { addonAccepts, contentCatalogs, fetchCatalogRow, type Addon } from "../src/lib/addons.ts";
import { listAddons } from "../src/lib/providers/stremio-addons.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { fetchAddonStreams } from "../src/lib/streams/addons.ts";

const regular: Addon = {
  manifest: {
    id: "fixture.standard",
    name: "Fixture Standard",
    types: ["movie"],
    resources: ["stream"],
    catalogs: [
      { type: "movie", id: "regular", name: "Movies" },
      { type: "movie", id: "nsfw", name: "Adult content" },
    ],
  },
  transportUrl: "https://standard.example/manifest.json",
};
const adult: Addon = {
  manifest: {
    ...regular.manifest,
    id: "fixture.marked",
    name: "Fixture Marked",
    behaviorHints: { adult: true },
  },
  transportUrl: "https://marked.example/manifest.json",
};

test("legacy switches require both permissions and unified settings survive reload", () => {
  assert.equal(adultContentHidden(), true);
  for (const adult of [true, false, undefined]) {
    for (const showAdultAddons of [true, false, undefined]) {
      const raw = JSON.stringify({ hideContent: { adult }, showAdultAddons });
      const { settings } = parseStoredSettings(raw);
      assert.equal(settings.hideContent.adult, adult !== false || showAdultAddons !== true);
      assert.ok(!("showAdultAddons" in settings));
      settings.hideContent.adult = false;
      assert.equal(parseStoredSettings(JSON.stringify(settings)).settings.hideContent.adult, false);
    }
  }
});

test("the active filter hides known adult addons and catalogs and restores them when disabled", async () => {
  const original = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    requested.push(String(input));
    return new Response(
      JSON.stringify({ streams: [{ name: "Fixture", url: "https://media.example/video" }] }),
    );
  };
  const streams = () =>
    fetchAddonStreams(
      [regular, adult],
      { type: "movie", ids: ["tt123"] },
      new AbortController().signal,
    );
  try {
    setActiveAdultFilter(true);
    assert.throws(() => checkAdultAddonInstall(adult.manifest), /Hide adult content/);
    assert.doesNotThrow(() => checkAdultAddonInstall(regular.manifest));
    assert.deepEqual(contentCatalogs(adult), []);
    assert.deepEqual(
      contentCatalogs(regular).map((catalog) => catalog.id),
      ["regular"],
    );
    assert.equal((await streams()).length, 1);
    assert.equal(requested.length, 1);
    assert.ok(requested[0].startsWith("https://standard.example/"));

    setActiveAdultFilter(false);
    assert.doesNotThrow(() => checkAdultAddonInstall(adult.manifest));
    assert.equal(contentCatalogs(adult).length, 2);
    await streams();
    assert.ok(requested.some((url) => url.startsWith("https://marked.example/")));

    requested.length = 0;
    setActiveAdultFilter(true);
    await streams();
    assert.equal(requested.length, 1);
    assert.ok(requested[0].startsWith("https://standard.example/"));
  } finally {
    setActiveAdultFilter(true);
    globalThis.fetch = original;
  }
});

test("switching the filter applies to cached mixed catalog rows", async () => {
  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(
      JSON.stringify({
        metas: [
          { id: "tt1", name: "Regular", type: "movie" },
          { id: "tt2", name: "Flagged", type: "movie", adult: true },
        ],
      }),
    );
  };
  const ids = async () =>
    (await fetchCatalogRow(regular, regular.manifest.catalogs![0])).value?.metas.map((m) => m.id);
  try {
    setActiveAdultFilter(false);
    assert.deepEqual(await ids(), ["tt1", "tt2"]);
    setActiveAdultFilter(true);
    assert.deepEqual(await ids(), ["tt1"]);
    setActiveAdultFilter(false);
    assert.deepEqual(await ids(), ["tt1", "tt2"]);
    assert.equal(requests, 1);
  } finally {
    setActiveAdultFilter(true);
    globalThis.fetch = original;
  }
});

test("community categories restrict only the matching installation across resources", async () => {
  const original = globalThis.fetch;
  const addon = {
    transportUrl: "https://community.example/one/manifest.json",
    manifest: { ...regular.manifest, resources: ["meta", "subtitles", "stream"] },
  };
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return Response.json({
      addons: [
        {
          manifest: addon.manifest,
          manifestUrl: addon.transportUrl,
          categories: [{ slug: "nsfw", name: "Restricted" }],
        },
      ],
      pagination: { total: 1 },
    });
  };
  try {
    await listAddons({ search: "fixture" });
    requests.length = 0;
    for (const resource of addon.manifest.resources) {
      assert.equal(addonAccepts(addon, resource, "movie", "tt1"), false);
    }
    assert.throws(() => checkAdultAddonInstall(addon.manifest, addon.transportUrl));
    assert.deepEqual(contentCatalogs(addon), []);
    assert.equal(contentCatalogs(regular).length, 1);
    await fetchAddonStreams([addon], { type: "movie", ids: ["tt1"] }, new AbortController().signal);
    assert.deepEqual(requests, []);
    setActiveAdultFilter(false);
    assert.equal(contentCatalogs(addon).length, 2);
  } finally {
    setActiveAdultFilter(true);
    globalThis.fetch = original;
  }
});

test("a catalog response respects a filter enabled while the request was in flight", async () => {
  const original = globalThis.fetch;
  let finish!: (response: Response) => void;
  let started!: () => void;
  const pendingRequest = new Promise<void>((resolve) => {
    started = resolve;
  });
  globalThis.fetch = () =>
    new Promise<Response>((resolve) => {
      finish = resolve;
      started();
    });
  try {
    setActiveAdultFilter(false);
    const pending = fetchCatalogRow(adult, regular.manifest.catalogs![0]);
    await pendingRequest;
    setActiveAdultFilter(true);
    finish(Response.json({ metas: [{ id: "tt1", name: "Fixture", type: "movie" }] }));
    assert.equal((await pending).value, null);
  } finally {
    setActiveAdultFilter(true);
    globalThis.fetch = original;
  }
});

test("switching profiles dismisses the age check without authorizing either profile", () => {
  let id = "first";
  const settings = { hideContent: { adult: true, anime: false } };
  const fail = () => assert.fail("profile switches must not change content filters");
  const h = hookHarness("src/views/settings/library-panel/library-tab.tsx", "LibraryTab", {
    "react/jsx-runtime": jsxRuntime,
    "@/components/age-gate-modal": { AgeGateModal: "age-gate" },
    "@/components/title-logo": { TitleLogo: "img" },
    "@/assets/category/anime.svg": {},
    "@/assets/category/adult.svg": {},
    "../icons": {},
    "@/lib/profiles": { useProfiles: () => ({ activeProfile: { id }, updateProfile: fail }) },
    "@/lib/settings": { useSettings: () => ({ settings, update: fail }) },
    "@/lib/sample-artwork": {},
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/components/dropdown": {},
    "../shared": { ToggleRow: "toggle", Section: "section" },
    "../kit": {},
  });
  const controls = () => h.render().props.children[0].props.children;
  const gate = () => controls().find((child: { type: string }) => child.type === "age-gate");
  controls()
    .find((child: { props: { label: string } }) => child.props.label === "Hide adult content")
    .props.onChange(false);
  assert.equal(gate().props.open, true);
  id = "second";
  assert.equal(gate().props.open, false);
  id = "first";
  assert.equal(gate().props.open, false);
  h.unmount();
});
