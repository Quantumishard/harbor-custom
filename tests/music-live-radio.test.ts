import assert from "node:assert/strict";
import test from "node:test";
import { writeLocalJson } from "../src/lib/music/local-store";
import { directory } from "../src/lib/music/radio/directory";
import { radioFavorites, toggleRadioFavorite } from "../src/lib/music/radio/favorites";
import { stationPath, stations, stationTrack } from "../src/lib/music/radio/stations";

const row = {
  stationuuid: "abc-123",
  name: " Jazz FM ",
  country: "France",
  tags: "jazz,soul",
  url: "https://radio.example/fm",
  favicon: "https://radio.example/icon.png",
};

test("popular search encodes station, country and genre independently", () => {
  const path = stationPath({ name: " R&B + ", country: "Côte d’Ivoire", tag: "pop/rock" });
  const url = new URL(path, "https://example.org/json/");
  assert.equal(url.pathname, "/json/stations/search");
  assert.equal(url.searchParams.get("name"), "R&B +");
  assert.equal(url.searchParams.get("country"), "Côte d’Ivoire");
  assert.equal(url.searchParams.get("tag"), "pop/rock");
  assert.equal(url.searchParams.get("hidebroken"), "true");
  assert.equal(url.searchParams.get("order"), "clickcount");
  assert.equal(url.searchParams.get("reverse"), "true");
  assert.ok(!stationPath({ name: " " }).includes("name="));
});

test("station mapping prefers the resolved URL and drops duplicates and broken rows", () => {
  const url = "https://audio.example/live";
  const list = stations([
    null,
    { ...row, lastcheckok: 0 },
    { ...row, name: " " },
    { ...row, stationuuid: null },
    { ...row, url_resolved: url },
    row,
    { ...row, stationuuid: "other", url: url + "#duplicate" },
  ]);
  assert.equal(list.length, 1);
  assert.deepEqual(stationTrack(list[0]), {
    id: "radio:abc-123",
    connectorId: "radio",
    title: "Jazz FM",
    artist: "France · jazz · soul",
    artwork: row.favicon,
    playbackUrl: url,
    durationSeconds: 0,
    durationLabel: "",
  });
});

test("invalid, insecure, local and credentialed links cannot reach the player or cover", () => {
  for (const url of [
    "",
    " ",
    7,
    "http://radio.example/live",
    "file:///etc/passwd",
    "https://user:pass@radio.example/live",
    "https://127.1/live",
    "https://192.168.0.1/live",
    "https://[::1]/live",
    "https://host.local/live",
    "https:///malformed.example",
    "https://broken url.example",
  ]) {
    assert.deepEqual(stations([{ ...row, url }]), []);
    assert.equal(stations([{ ...row, favicon: url }])[0].favicon, "");
  }
});

test("favorites survive malformed stores, deduplicate and stay with their profile", async () => {
  writeLocalJson("radio-first", { invalid: true });
  assert.deepEqual(await radioFavorites("first"), []);
  writeLocalJson("radio-first", [null, row, row, { ...row, url: "" }]);
  const saved = await radioFavorites("first");
  assert.deepEqual(saved, stations([row]));
  toggleRadioFavorite("second", [], saved[0]);
  toggleRadioFavorite("first", saved, saved[0]);
  assert.deepEqual(await radioFavorites("first"), []);
  assert.deepEqual(await radioFavorites("second"), saved);
});

test("directory uses one fallback, caches successes briefly and never caches a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1 });
  const calls: string[] = [];
  const request: typeof fetch = async (url, init) => {
    calls.push(new URL(String(url)).hostname);
    assert.equal(init?.credentials, "omit");
    assert.ok(init?.signal);
    return Response.json(calls.length === 2 ? [row] : { error: true });
  };
  assert.deepEqual(await directory("countries", request), [row]);
  assert.deepEqual(await directory("countries", request), [row]);
  assert.deepEqual(calls, ["de1.api.radio-browser.info", "fi1.api.radio-browser.info"]);
  t.mock.timers.tick(300_000);
  await assert.rejects(directory("countries", request));
  await assert.rejects(directory("countries", request));
  assert.equal(calls.length, 6);
});
