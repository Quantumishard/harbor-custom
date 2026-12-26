import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import "./helpers/same-turn.ts";
import { settleWithinSteps } from "./helpers/bounded-wait";
import { nuvioFamily } from "./helpers/nuvio-family";

// One film under two ids: Harbor already knows that they are the same.
localStorage.setItem("harbor.tmdb.imdb.v1", JSON.stringify({ "tmdb:603": "tt0133093" }));

const { transferPrimaryNuvioProfile, markNuvioProfileUnlocked, clearNuvioSessionUnlocks } =
  await import("../src/lib/nuvio/nuvio-profiles.ts");
const { loadNuvioState } = await import("../src/lib/nuvio/nuvio-client.ts");
const { readCachedWatchedItems } = await import("../src/lib/nuvio/nuvio-sync.ts");
const { isSecretKey } = await import("../src/lib/secret-store.ts");

const quiet = (t: TestContext) => {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
};

const finish = (t: TestContext, job: Promise<boolean>) =>
  settleWithinSteps(job, async () => {
    await new Promise(setImmediate);
    t.mock.timers.tick(5000);
  });

test("what both have watched stays with both when another profile becomes the primary one", async () => {
  const family = nuvioFamily();
  for (const place of [1, 2])
    for (const name of ["tt1", "tt5_s1e1"]) family.tick(place, name, place);
  family.tick(1, "tt2", 5);
  family.tick(2, "tt3", 5);
  const [one, two] = [1, 2].map((place) => family.tickedAt(place, "tt1"));

  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual([family.tickedAt(2, "tt1"), family.tickedAt(1, "tt1")], [one, two]);
  assert.deepEqual(family.names, { 1: "Two", 2: "One" });
  assert.deepEqual(family.of(1).watched, ["tt1", "tt3", "tt5_s1e1"]);
  assert.deepEqual(family.of(2).watched, ["tt1", "tt2", "tt5_s1e1"]);
  const onThisPc = readCachedWatchedItems(1).map((row) => row.content_id);
  assert.deepEqual(onThisPc.sort(), ["tt1", "tt3", "tt5"]);
});

test("each takes the own place in a film along that both have begun", async () => {
  const family = nuvioFamily();
  family.stop(1, "tt1", 10, 48);
  family.stop(2, "tt1", 50, 2);
  family.stop(1, "tt2", 20, 3);

  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual(family.of(1).stopped, { tt1: 50 });
  assert.deepEqual(family.of(2).stopped, { tt1: 10, tt2: 20 });
});

test("a place in something that the other one has finished or removed since moves as well", async () => {
  const family = nuvioFamily();
  family.stop(1, "tt8", 30, 47);
  family.remove(2, "tt8", 24);
  family.stop(1, "tt5_s1e2", 10, 48);
  family.tick(2, "tt5_s1e2", 24);

  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual(family.of(2).stopped, { tt5_s1e2: 10, tt8: 30 });
  assert.deepEqual(family.of(1), { watched: ["tt5_s1e2"], stopped: {} });
  // They keep their order, too.
  assert.ok(family.lastWatched(2, "tt5_s1e2")! < family.lastWatched(2, "tt8")!);
});

test("something finished does not look begun again after the move", async () => {
  const family = nuvioFamily();
  for (const name of ["tt5_s1e2", "tt5_s1e3"]) {
    family.stop(1, name, 10, 48);
    family.tick(1, name, 24);
  }
  // Two has finished the one as well, and is in the middle of the other.
  family.tick(2, "tt5_s1e2", 12);
  family.stop(2, "tt5_s1e3", 50, 2);

  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual(family.of(2), { watched: ["tt5_s1e2", "tt5_s1e3"], stopped: {} });
  assert.deepEqual(family.of(1), { watched: ["tt5_s1e2"], stopped: { tt5_s1e3: 50 } });
});

test("a tick keeps its own date next to a finished film", async () => {
  const family = nuvioFamily();
  family.stop(1, "tt9", 95, 3);
  family.tick(1, "tt9", 48);
  const date = family.tickedAt(1, "tt9");

  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual(family.of(2), { watched: ["tt9"], stopped: { tt9: 95 } });
  assert.equal(family.tickedAt(2, "tt9"), date);
});

test("a film that the two know by different ids stays with both", async () => {
  const family = nuvioFamily();
  family.tick(1, "tmdb:603", 5);
  family.stop(1, "tmdb:603", 10, 4);
  family.tick(2, "tt0133093", 3);
  family.stop(2, "tt0133093", 50, 2);

  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual(family.of(1), { watched: ["tt0133093"], stopped: { tt0133093: 50 } });
  assert.deepEqual(family.of(2), { watched: ["tmdb:603"], stopped: { "tmdb:603": 10 } });
});

/** Something of each kind: only One's, only Two's, and what both know. */
function watchedByBoth(pins: { one?: string; two?: string } = {}) {
  clearNuvioSessionUnlocks();
  const family = nuvioFamily(pins);
  for (const place of [1, 2]) {
    family.tick(place, "tt1", 50 + place);
    family.tick(place, `tt${place}0`, 40);
    family.stop(place, "tt2", place * 10, 30 + place);
    family.stop(place, `tt${place}1`, place * 5, 20);
    family.stop(place, `tt6_s1e${place}`, 15, 10);
  }
  family.stop(1, "tt3", 40, 48);
  family.tick(2, "tt3", 24);
  return family;
}

const ALL_PINS = [{}, { one: "1111" }, { two: "2222" }, { one: "1111", two: "2222" }];

test("a failed final refresh keeps the PIN flags confirmed during the exchange", async (t) => {
  quiet(t);
  for (const pins of [{ one: "1111" }, { two: "2222" }]) {
    const family = watchedByBoth(pins);
    family.answers = (_, command) =>
      command !== "sync_pull_profiles" || !family.asked.includes("clear_profile_pin");
    const options = { sourcePin: pins.one, targetPin: pins.two };
    assert.equal(await transferPrimaryNuvioProfile(2, options), true);
    assert.deepEqual(
      loadNuvioState().profiles.map((p) => p.pin_enabled),
      [Boolean(pins.two), Boolean(pins.one)],
    );
  }
});

test("nobody moves when something cannot arrive", async (t) => {
  quiet(t);
  const family = watchedByBoth();
  // The clock of this PC is an hour behind the one of the server.
  family.remove(2, "tt11", -1);
  const before = [family.of(1), family.of(2)];

  assert.equal(await transferPrimaryNuvioProfile(2), false);
  assert.deepEqual([family.of(1), family.of(2)], before);
  assert.deepEqual(family.names, { 1: "One", 2: "Two" });
});

test("a request that fails leaves both profiles whole", async (t) => {
  quiet(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const pins of ALL_PINS) {
    const known = { sourcePin: pins.one, targetPin: pins.two };
    const change = () => finish(t, transferPrimaryNuvioProfile(2, known));
    const person = (family: ReturnType<typeof watchedByBoth>, place: number) => ({
      name: family.names[place],
      pin: family.pin(place),
      ...family.of(place),
    });

    const whole = watchedByBoth(pins);
    const people = [person(whole, 1), person(whole, 2)];
    assert.equal(await change(), true);
    assert.deepEqual([person(whole, 2), person(whole, 1)], people);

    for (const answer of [false, "lost"] as const)
      for (let failing = 1; failing <= whole.asked.length; failing++) {
        const family = watchedByBoth(pins);
        family.answers = (request) => request !== failing || answer;
        const [one, two] = (await change()) ? [2, 1] : [1, 2];
        const at = `${JSON.stringify(pins)}, request ${failing}, ${family.asked[failing - 1]}`;
        assert.deepEqual([person(family, one), person(family, two)], people, `${at}, ${answer}`);
      }
  }
});

test("a connection that is lost on the way takes nothing out of the account", async (t) => {
  quiet(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const whole = watchedByBoth();
  const both = [whole.of(1), whole.of(2)];
  await transferPrimaryNuvioProfile(2);

  for (let last = 1; last <= whole.asked.length; last++) {
    const family = watchedByBoth();
    family.answers = (request) => request <= last;
    await finish(t, transferPrimaryNuvioProfile(2));
    const left = [family.of(1), family.of(2)];
    const at = `after request ${last}, ${family.asked[last - 1]}`;
    for (const { watched, stopped } of both) {
      for (const name of watched)
        assert.ok(
          left.some((place) => place.watched.includes(name)),
          `${name} is not ticked any more ${at}`,
        );
      for (const name of Object.keys(stopped))
        assert.ok(
          left.some((place) => name in place.stopped),
          `${name} has no resume point any more ${at}`,
        );
    }
  }
});

test("a change of places that the account could not confirm at once is finished", async (t) => {
  quiet(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const family = watchedByBoth();
  const before = [family.of(1), family.of(2)];
  let pushed = 0;
  let silent = 0;
  // Its answer gets lost, and for a while the account does not say either who is where now.
  family.answers = (_, command) => {
    if (command === "sync_push_profiles") return ++pushed > 1 || "lost";
    return command !== "sync_pull_profiles" || pushed !== 1 || ++silent > 2;
  };
  assert.equal(await finish(t, transferPrimaryNuvioProfile(2)), true);
  assert.deepEqual(family.names, { 1: "Two", 2: "One" });
  assert.deepEqual([family.of(2), family.of(1)], before);
});

test("a change of places that fails leaves what another device did meanwhile", async (t) => {
  quiet(t);
  const family = watchedByBoth();
  family.join(3, "Three");
  family.answers = (_, command) => {
    if (!command.startsWith("sync_push_watch")) return true;
    family.about(3).name = "Trois";
    return false;
  };
  assert.equal(await transferPrimaryNuvioProfile(2), false);
  assert.deepEqual(family.names, { 1: "One", 2: "Two", 3: "Trois" });
});

test("nobody is seen under another name while the change of places ends", async () => {
  const family = watchedByBoth();
  let seen: unknown;
  family.answers = (_, command) => {
    const { profiles, activeProfileIndex } = loadNuvioState();
    if (command.startsWith("sync_delete"))
      seen ??= [profiles.map((p) => p.name), activeProfileIndex];
    return true;
  };
  assert.equal(await transferPrimaryNuvioProfile(2), true);
  assert.deepEqual(seen, [["Two", "One"], 2]);
});

test("a storage that is full on this PC leaves the histories where they were", async (t) => {
  quiet(t);
  const family = watchedByBoth();
  const before = [family.of(1), family.of(2)];
  localStorage.setItem("harbor.search.recent.nuvio-2", "[]");
  const { setItem } = window.Storage.prototype;
  t.mock.method(window.Storage.prototype, "setItem", function (this: Storage, name, value) {
    if (name === "harbor.search.recent.nuvio-1") throw new Error("The storage is full");
    setItem.call(this, name, value);
  });

  assert.equal(await transferPrimaryNuvioProfile(2), false);
  assert.deepEqual([family.of(1), family.of(2)], before);
  assert.deepEqual(family.names, { 1: "One", 2: "Two" });
});

test("a PIN that is refused changes nothing in either history", async (t) => {
  quiet(t);
  const family = watchedByBoth({ one: "1111", two: "2222" });
  for (const place of [1, 2]) markNuvioProfileUnlocked(place);
  const before = [family.of(1), family.of(2)];
  const time = family.lastWatched(1, "tt2");

  // The server knows another PIN by now.
  const pins = { sourcePin: "1111", targetPin: "3333" };
  assert.equal(await transferPrimaryNuvioProfile(2, pins), false);
  assert.deepEqual([family.of(1), family.of(2)], before);
  assert.equal(family.lastWatched(1, "tt2"), time);
  assert.deepEqual([family.pin(1), family.pin(2)], ["1111", "2222"]);
});

test("PINs that cannot be read this time are waited for", async (t) => {
  quiet(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pins = { one: "1111", two: "2222" };
  const family = watchedByBoth(pins);
  const change = () =>
    finish(t, transferPrimaryNuvioProfile(2, { sourcePin: pins.one, targetPin: pins.two }));
  family.answers = (_, command) => command !== "set_profile_pin";
  assert.equal(await change(), false);
  family.answers = () => true;
  const isPins = (name: string) => name.startsWith("harbor.nuvio.exchange.pins.");
  const [name] = Object.keys({ ...localStorage }).filter(isPins);
  const kept = localStorage.getItem(name)!;
  // As soon as it can be, it is moved to the file, and no report shows it.
  assert.ok(isSecretKey(name));

  localStorage.removeItem(name);
  assert.equal(await change(), false);
  assert.deepEqual([family.names, family.pin(1)], [{ 1: "Two", 2: "One" }, "1111"]);
  localStorage.setItem(name, kept);
  // The first change is finished. Another one would need the PINs the other way round.
  assert.equal(await change(), false);
  assert.deepEqual(
    [family.names, family.pin(1), family.pin(2)],
    [{ 1: "Two", 2: "One" }, "2222", "1111"],
  );
});
