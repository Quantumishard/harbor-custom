import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";

const { debridAccounts } = await import("@/lib/debrid/registry");
const { publishResumeStates, resolveResume } = await import("@/lib/hover-preview/resume-index");
const { setActiveNuvioProfile } = await import("@/lib/nuvio/nuvio-profiles");
const { saveResumeMs } = await import("@/lib/resume");
const { buildPickerConfigHash, getPickerCache, peekPickerCache, setPickerCache } =
  await import("@/lib/picker-cache");

/** Two people share one Nuvio account, and One is there. */
async function atOnes(t: TestContext) {
  const { unmount } = await openWithNuvio(null);
  t.after(unmount);
}
const choosesTwo = () => act(() => setActiveNuvioProfile(2, { unlocked: true }));

const inTheMiddle = (id: string) => ({
  _id: id,
  type: "movie",
  name: "A film",
  state: { timeOffset: 60_000, duration: 600_000 },
});

test("a card tells nobody where somebody else is in a film", async (t) => {
  await atOnes(t);
  const film = { id: "tt8400001", type: "movie", name: "A film" } as const;
  publishResumeStates([inTheMiddle(film.id)] as never);
  assert.equal(resolveResume(film)?.fraction, 0.1);
  await choosesTwo();
  assert.equal(resolveResume(film), null);
});

test("so does one for a film that was only begun on this PC", async (t) => {
  await atOnes(t);
  const film = { id: "tt8400003", type: "movie", name: "A film", runtime: "10 min" } as const;
  saveResumeMs(film.id, 60_000);
  assert.equal(resolveResume(film)?.fraction, 0.1);
  await choosesTwo();
  assert.equal(resolveResume(film), null);
});

const found = { picker: { all: [{}] }, rejected: [], debridErrors: [] };
const search = (keys: Parameters<typeof debridAccounts>[0]) =>
  buildPickerConfigHash({
    addonTransportUrls: ["http://add.on"],
    debridAccounts: debridAccounts(keys),
    scraperKeys: [],
    filterMode: "off",
  });

test("what was found with one debrid account is not what another one finds", async (t) => {
  const film = { id: "tt8400002", type: "movie", name: "A film" } as const;
  const keys = { rdKey: "", tbKey: "", adKey: "", pmKey: "", dlKey: "" };
  await atOnes(t);
  setPickerCache(film, undefined, found as never, search({ ...keys, tbKey: "anna" }));
  assert.ok(getPickerCache(film, undefined, search({ ...keys, tbKey: "anna" })));
  assert.equal(getPickerCache(film, undefined, search({ ...keys, tbKey: "ben" })), null);
  setPickerCache(film, undefined, found as never, search({ ...keys, tbKey: "anna" }));
  assert.ok(peekPickerCache(film));
  await choosesTwo();
  assert.equal(peekPickerCache(film), null);
});
