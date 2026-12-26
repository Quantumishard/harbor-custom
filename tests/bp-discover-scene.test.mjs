import assert from "node:assert/strict";
import test from "node:test";
import { lightningHost } from "../src/lib/scene/lightning-host.ts";
import { hookHarness } from "./helpers/hook-harness.ts";
import { lightningFlexbox, sceneFlexbox } from "../src/lib/scene/lightning-flexbox.ts";

test("concurrent and returning canvases share a single Yoga initialization", async () => {
  const first = lightningFlexbox.init();
  assert.equal(lightningFlexbox.init(), first);
  await first;
  assert.equal(lightningFlexbox.init(), first);
});

test("the scene translator registers just the flex subtree with Yoga", (t) => {
  const create = t.mock.method(lightningFlexbox, "onCreateInstance", () => {});
  const update = t.mock.method(lightningFlexbox, "transformProps", (_, props) => props);
  const render = lightningHost(
    {},
    1920,
    new Map(),
    {},
    () => ({}),
    () => ({}),
  );
  const fixed = render({ tag: "div", style: { width: 300, top: 50 } });
  const root = render({ tag: "div", style: { display: "flex", gap: 10 } });
  const child = root.props.children.props.value;
  const nested = child({ tag: "div", style: { display: "flex", flexGrow: 1 } });
  const poster = child({ tag: "img", style: { width: 220, height: 330 } });
  assert.equal(nested.type, "lng-view");
  const nodes = [fixed, root, nested, poster].map((element) => {
    const instance = {};
    sceneFlexbox.onCreateInstance(instance, element.props);
    const next = { style: { w: 180 } };
    assert.equal(sceneFlexbox.transformProps(instance, next), next);
    return instance;
  });
  for (const hook of [create, update]) {
    assert.equal(hook.mock.callCount(), 3);
    hook.mock.calls.forEach((call, index) => assert.equal(call.arguments[0], nodes[index + 1]));
  }
});

test("Discover prepares offscreen cards for D-pad, pointer and return navigation", (t) => {
  function mount(tv, saved) {
    const hook = hookHarness("src/views/big-picture/use-bp-band-window.ts", "useBpBandWindow", {
      "@/lib/platform": { isWebOsTv: () => tv, isTvBuild: () => tv },
      "./bp-restore": {
        readBpPosition: () => ({ rowKey: saved }),
        readBpRowPosition: () => "first",
      },
    });
    t.after(() => hook.unmount());
    return () => hook.render({ row: "people", page: 10, count: 24 });
  }
  const render = mount(true, "awards");
  const initial = render();
  assert.ok(initial.end > 10 && initial.end < 24);
  const children = Array.from({ length: 24 }, () => ({}));
  initial.track.onFocusCapture({ currentTarget: { children }, target: children[3] });
  const next = render();
  assert.ok(next.end > initial.end);
  next.track.onScroll({ currentTarget: { clientWidth: 1920, scrollLeft: -1920 } });
  assert.ok(render().end >= 24);
  assert.equal(render().track, undefined);
  assert.equal(mount(true, "people")().track, undefined);
  assert.equal(mount(false, "awards")().track, undefined);
});

test("Discover preserves shelf order, actions and heading across its canvas boundary", (t) => {
  const rails = ["movie", "series", "movie"].map((type, index) => ({
    key: "shelf-" + index,
    name: "title-" + index,
    metas: [{ type, id: String(index) }],
  }));
  let activeRow = 0;
  const jsx = (_, props) => props;
  const translate = (value) => value;
  const hook = hookHarness("src/views/big-picture/bp-discover.tsx", "BpDiscover", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
    "./bp-anime-awards": {},
    "./bp-award": {},
    "./bp-award-tiles": { useAwardShelf: () => undefined },
    "./bp-back": {},
    "./bp-collections-band": {},
    "../home/scene-home": { supportsSceneTheme: () => true, sceneHomeEnabled: () => true },
    "./use-bp-collection-feed": { useBpCuratedRow: () => ({ entries: [] }) },
    "./bp-discover-wash": {},
    "./bp-genre-grid": {},
    "./use-bp-genre-grid": {},
    "./bp-genre-tiles": { useGenreShelf: () => undefined },
    "./bp-i18n": { useBpT: () => translate },
    "./bp-people-band": {},
    "./bp-rail": {},
    "./bp-restore": { readBpPosition: () => ({ rowKey: rails[2].key }) },
    "./bp-view-state": { useBpEntryState: () => [null, () => {}] },
    "./bp-row": {},
    "./bp-scene-catalog": {},
    "./queue/bp-queue": {},
    "./queue/bp-queue-band": { useQueueShelf: () => undefined },
    "./use-bp-rail": { useBpRail: () => ({ activeRow }) },
    "./use-bp-row-layout": { bpRailSignature() {}, useBpLayoutReflow() {} },
    "./use-bp-focus": {},
    "./use-bp-discover": {
      BP_GENRES: [],
      useBpAwardsOverview: () => ({}),
      useBpDiscoverRails: () => rails,
      useBpTopPeople: () => [],
    },
  });
  t.after(() => hook.unmount());
  const onSelect = () => {};
  const render = () => hook.render({ onSelect }).children;
  const [initial, , catalog] = render();
  const fallback = catalog.children;
  const surface = {};
  const combined = catalog.embedded.wrap(surface);
  const start = combined.entries.length - 1;
  assert.equal(combined.entries[start].node, surface);
  assert.deepEqual(combined.entries.slice(0, start), fallback.entries.slice(0, start));
  assert.equal(combined.restoreIndex, start);
  assert.equal(fallback.restoreIndex, start + 2);
  assert.equal(catalog.onSelect, onSelect);
  for (const entry of fallback.entries.slice(start)) {
    assert.equal(catalog.leads.get(entry.key), entry.node.lead);
    assert.equal(entry.node.onSelect, onSelect);
  }
  activeRow = start;
  for (const row of rails) {
    catalog.embedded.onShelfChange(row.key);
    assert.equal(render()[0].bandId, row.key);
  }
  activeRow = 0;
  assert.equal(render()[0].bandId, initial.bandId);
  catalog.embedded.onShelfChange(null);
  activeRow = start + 1;
  assert.equal(render()[0].bandId, rails[1].key);
});
