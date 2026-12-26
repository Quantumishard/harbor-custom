import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import "./_indexeddb-stub.ts";
import "./helpers/same-turn.ts";
import { settleWithinSteps } from "./helpers/bounded-wait";
import { nuvioFamily } from "./helpers/nuvio-family";

const {
  clearNuvioSessionUnlocks,
  isNuvioProfileUnlocked,
  knownNuvioPin,
  pullNuvioProfiles,
  transferPrimaryNuvioProfile,
  verifyNuvioPin,
  verifyNuvioPinLocally,
} = await import("../src/lib/nuvio/nuvio-profiles.ts");
const { activateNuvioAccountProvider, signInWithEmailPassword, signOutNuvio } =
  await import("../src/lib/nuvio/nuvio-auth.ts");
const { loadNuvioState, updateNuvioState } = await import("../src/lib/nuvio/nuvio-client.ts");
const {
  markWatchedInNuvio,
  pullWatchedItemsFromNuvio,
  readCachedWatchedItems,
  startNuvioMutationRetry,
} = await import("../src/lib/nuvio/nuvio-sync.ts");
const { isMovieWatchedLocal } = await import("../src/lib/movie-watched.ts");
const { buildBackup } = await import("../src/lib/backup.ts");
const { loadSecrets, setSecret } = await import("../src/lib/secret-store.ts");

/** secrets.json, which only the native side of Harbor reads and writes. */
const file = { holds: {} as Record<string, string>, takes: true };
Object.assign(window, {
  __TAURI_INTERNALS__: {
    invoke: async (command: string, { content }: { content: string }) => {
      if (command === "secrets_read") return JSON.stringify(file.holds);
      if (command !== "secrets_write") return null;
      if (!file.takes) throw new Error("used by another program");
      file.holds = JSON.parse(content);
    },
  },
});
await loadSecrets();
/** Harbor starts with this file. */
const readsFile = (holds: Record<string, string>) => {
  for (const name of new Set([...Object.keys(file.holds), ...Object.keys(holds)]))
    setSecret(name, holds[name] ?? null);
  file.holds = holds;
};

type Pins = { one?: string; two?: string };
type Family = ReturnType<typeof family>;

const NO_PINS: Pins = {};
const BOTH: Pins = { one: "1111", two: "2222" };
const ALL_PINS = [NO_PINS, { one: "1111" }, { two: "2222" }, BOTH];
const searches = (place: number) => `harbor.search.recent.nuvio-${place}`;

function begin(t: TestContext) {
  for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return (pins: Pins = {}) =>
    settleWithinSteps(
      transferPrimaryNuvioProfile(2, { sourcePin: pins.one, targetPin: pins.two }),
      () => time(t, 5000, 1),
    );
}

/** Harbor stays open for a while. */
async function time(t: TestContext, ms: number, times = 40) {
  for (let i = 0; i < times; i++) {
    for (let turn = 0; turn < 6; turn++) await new Promise(setImmediate);
    t.mock.timers.tick(ms);
  }
}

/** One and Two know some titles both, each has some alone, and One is open. */
function family(pins: Pins = {}) {
  clearNuvioSessionUnlocks();
  localStorage.clear();
  readsFile({});
  const made = nuvioFamily(pins);
  for (const place of [1, 2]) {
    made.tick(place, "tt1", 50 + place);
    made.tick(place, `tt${place}0`, 40);
    made.stop(place, "tt2", place * 10, 30 + place);
    made.stop(place, `tt${place}1`, place * 5, 20);
    localStorage.setItem(searches(place), JSON.stringify([made.names[place]]));
  }
  // Two finished what One is in the middle of.
  made.stop(1, "tt3", 40, 48);
  made.tick(2, "tt3", 24);
  return made;
}

/** Everybody in the account by name: what they watched, their PIN and what this PC has for them. */
function people(of: Family) {
  const here = loadNuvioState().profiles;
  return Object.fromEntries(
    [1, 2].map((place) => {
      const things = {
        ...of.of(place),
        hoursAgo: Math.round((Date.now() - (of.tickedAt(place, "tt1") ?? 0)) / 3_600_000),
        pin: of.pin(place),
        shown: here.find((p) => p.profile_index === place)?.name === of.names[place],
        searched: JSON.parse(localStorage.getItem(searches(place)) ?? "null"),
      };
      return [of.names[place], things];
    }),
  );
}
/** The same people without what only this PC has for them. */
const inTheAccount = (found: ReturnType<typeof people>) =>
  Object.fromEntries(
    Object.entries(found).map(([name, person]) => [name, { ...person, searched: undefined }]),
  );
const opens = () => {
  const { profiles, activeProfileIndex } = loadNuvioState();
  return profiles.find((p) => p.profile_index === activeProfileIndex)?.name;
};
const kept = () => ({ ...localStorage });
const isUnfinished = () =>
  Object.keys({ ...kept(), ...file.holds }).some((name) => name.includes("exchange"));
/** Whether a PIN stands there in words, for anybody who opens it. */
const saysAPin = (where: object = { ...kept(), ...file.holds }) =>
  /(?<![\w-])(1111|2222)(?![\w-])/.test(JSON.stringify(where));

/** What is on this PC at one moment. */
type Things = { here: Record<string, string>; file: Record<string, string> };

/** The next start of Harbor, or the moment the connection is back. */
async function nextStart(t: TestContext, of: Family, things?: Things) {
  of.answers = () => true;
  if (things) {
    localStorage.clear();
    for (const [name, value] of Object.entries(things.here)) localStorage.setItem(name, value);
    readsFile(things.file);
    window.dispatchEvent(new CustomEvent("harbor:nuvio-state-changed"));
    clearNuvioSessionUnlocks();
  }
  const stop = startNuvioMutationRetry();
  await time(t, 60_000);
  stop();
  for (const place of [1, 2])
    if (of.names[place] && of.pin(place)) await verifyNuvioPin(place, of.pin(place)!);
}

/** The connection goes after a request, or Harbor is closed there. */
async function stopAfter(
  t: TestContext,
  change: (pins: Pins) => Promise<boolean>,
  pins: Pins,
  last: number,
  how: "no connection" | "closed",
) {
  const of = family(pins);
  let things: Things | undefined;
  let said = false;
  of.answers = (request) => {
    said ||= saysAPin(kept());
    if (request > last) things ??= { here: kept(), file: { ...file.holds } };
    return request <= last;
  };
  const says = await change(pins);
  const asked = of.asked[last - 1];
  assert.equal(said, false, `a PIN stands in the storage of the page, after request ${last}`);
  return { of, says, asked, things: how === "closed" ? things : undefined };
}

for (const how of ["no connection", "closed"] as const)
  test(`"Make primary" that stops anywhere is whole after the next start (${how})`, async (t) => {
    const change = begin(t);
    for (const pins of ALL_PINS) {
      const whole = family(pins);
      const before = people(whole);
      assert.equal(await change(pins), true);
      assert.deepEqual(people(whole), before);
      assert.deepEqual(whole.names, { 1: "Two", 2: "One" });
      assert.deepEqual([opens(), saysAPin()], ["One", false]);

      for (let last = 0; last <= whole.asked.length; last++) {
        const { of, says, asked, things } = await stopAfter(t, change, pins, last, how);
        const at = `${JSON.stringify(pins)}, after request ${last}, ${asked}`;
        if (how === "no connection" && says) assert.deepEqual(people(of), before, `done: ${at}`);
        await nextStart(t, of, things);
        assert.deepEqual(people(of), before, at);
        assert.equal(isUnfinished(), false, at);
        assert.deepEqual([opens(), saysAPin(), of.wrongPins], ["One", false, 0], at);
      }
    }
  });

test("another device that changes the names meanwhile changes nothing else", async (t) => {
  const change = begin(t);
  const whole = family(BOTH);
  const { One, Two } = people(whole);
  await change(BOTH);
  for (const renamed of ["One", "Two"])
    for (let last = 0; last <= whole.asked.length; last++) {
      const { of, asked, things } = await stopAfter(t, change, BOTH, last, "closed");
      const place = Number(Object.keys(of.names).find((p) => of.names[p as never] === renamed));
      of.about(place).name = "New";
      await nextStart(t, of, things);
      await pullNuvioProfiles();
      const wanted = renamed === "One" ? { New: One, Two } : { New: Two, One };
      assert.deepEqual(people(of), wanted, `${renamed}, after request ${last}, ${asked}`);
    }
});

test("another device that makes one of them the first one meanwhile is heard", async (t) => {
  const change = begin(t);
  const whole = family(BOTH);
  const before = people(whole);
  await change(BOTH);
  for (let last = 0; last <= whole.asked.length; last++) {
    const { of, asked, things } = await stopAfter(t, change, BOTH, last, "closed");
    const at = `after request ${last}, ${asked}`;
    of.answers = () => true;
    // The other device knows nothing of the note.
    for (const name of Object.keys(kept()))
      if (/exchange|pin_cache/.test(name)) localStorage.removeItem(name);
    await pullNuvioProfiles();
    const second = of.names[2];
    if (!(await change({ one: of.pin(1)!, two: of.pin(2)! })))
      assert.fail(`the other device, ${at}`);
    await nextStart(t, of, things);
    await pullNuvioProfiles();
    assert.equal(of.names[1], second, at);
    // Without a note this PC does not hear that they are two who changed places.
    const noted = Object.keys(things?.here ?? {}).some((name) => name.includes("exchange"));
    if (noted) assert.deepEqual(people(of), before, at);
    else assert.deepEqual(inTheAccount(people(of)), inTheAccount(before), at);
  }
});

test("what this PC showed of the other one meanwhile goes again", async (t) => {
  const change = begin(t);
  const whole = family();
  await change();
  const pull = async () => {
    const { activeProfileIndex } = loadNuvioState();
    await pullWatchedItemsFromNuvio(activeProfileIndex, { force: true });
    const read = readCachedWatchedItems(activeProfileIndex).map((row) => row.content_id);
    return { read: read.sort(), flag: isMovieWatchedLocal("tt20") };
  };
  let shown = 0;
  for (let last = 1; last <= whole.asked.length; last++) {
    const { of, asked } = await stopAfter(t, change, NO_PINS, last, "no connection");
    of.answers = () => true;
    if ((await pull()).read.includes("tt20")) shown += 1;
    await nextStart(t, of);
    const at = `${opens()}, after request ${last}, ${asked}`;
    assert.deepEqual(await pull(), { read: ["tt1", "tt10"], flag: false }, at);
  }
  assert.ok(shown > 0);
});

test("somebody who was removed meanwhile, and who came instead, are left alone", async (t) => {
  const change = begin(t);
  const whole = family(BOTH);
  const before = people(whole);
  await change(BOTH);
  let movedOnlyHere = 0;
  for (let last = 0; last <= whole.asked.length; last++) {
    const { of, asked, things } = await stopAfter(t, change, BOTH, last, "closed");
    const stays = of.names[1];
    const onlyHere = stays === "One" && things?.here[searches(1)] === '["Two"]';
    of.leave(2);
    of.join(2, "Three");
    of.tick(2, "tt10", 1);
    of.tick(2, "tt20", 1);
    await nextStart(t, of, things);
    const at = `after request ${last}, ${asked}`;
    const { [stays]: first } = people(of);
    const { watched, stopped, pin } = before[stays];
    assert.deepEqual([first.watched, first.stopped, first.pin], [watched, stopped, pin], at);
    assert.deepEqual([of.of(2).watched, of.pin(2)], [["tt10", "tt20"], null], at);
    assert.deepEqual(first.searched, [stays], at);
    // Nobody changed places after all, and what this PC had moved already is not for Three.
    if (onlyHere) assert.equal(localStorage.getItem(searches(2)), null, at);
    movedOnlyHere += Number(onlyHere);
  }
  assert.ok(movedOnlyHere > 0);
});

test("what somebody watches before the next start stays with them", async (t) => {
  const change = begin(t);
  const whole = family();
  await change();
  for (let last = 0; last <= whole.asked.length; last++) {
    const { of, asked, things } = await stopAfter(t, change, NO_PINS, last, "closed");
    // On another device, and it is what the other one of the two has watched as well.
    const [one, two] = of.names[1] === "One" ? [1, 2] : [2, 1];
    of.tick(one, "tt20", -0.01);
    of.stop(two, "tt11", 77, -0.01);
    // And something that both know.
    of.tick(one, "tt1", -0.01);
    of.stop(two, "tt2", 88, -0.01);
    const date = of.tickedAt(one, "tt1");
    await nextStart(t, of, things);
    const at = `after request ${last}, ${asked}`;
    assert.ok(of.of(one).watched.includes("tt20"), at);
    assert.equal(of.of(two).stopped.tt11, 77, at);
    assert.deepEqual([of.tickedAt(one, "tt1"), of.of(two).stopped.tt2], [date, 88], at);
    assert.equal(isUnfinished(), false, at);
  }
});

test("pressing again after a stop ends with the wish of the person", async (t) => {
  const change = begin(t);
  const whole = family();
  const before = people(whole);
  await change();
  for (let last = 0; last <= whole.asked.length; last++) {
    const { of, says, asked } = await stopAfter(t, change, NO_PINS, last, "no connection");
    if (says) continue;
    of.answers = () => true;
    const at = `after request ${last}, ${asked}`;
    const shown = loadNuvioState().profiles.find((p) => p.profile_index === 2)?.name;
    assert.equal(await change(), true, at);
    assert.equal(of.names[1], shown, `who was at place 2 here is the first now, ${at}`);
    assert.deepEqual(people(of), before, at);
  }
});

test("what waits for the account is not sent to the other one", async (t) => {
  const change = begin(t);
  const whole = family();
  await change();
  const names = whole.asked.indexOf("sync_push_profiles") + 1;
  for (const last of [names - 1, names]) {
    const { of } = await stopAfter(t, change, NO_PINS, last, "no connection");
    updateNuvioState({ activeProfileIndex: 1 });
    const who = opens()!;
    await markWatchedInNuvio(1, "tt77");
    // For a while the account answers everything but who is in it.
    const stop = startNuvioMutationRetry();
    of.answers = (_, command) => command !== "sync_pull_profiles";
    await time(t, 60_000);
    stop();
    of.answers = () => true;
    await nextStart(t, of);
    const { [who]: person, ...others } = people(of);
    assert.ok(person.watched.includes("tt77"), `${who}, after request ${last}`);
    assert.ok(!Object.values(others)[0].watched.includes("tt77"));
  }
});

test("two that look the same change places as well", async (t) => {
  const change = begin(t);
  const of = family(BOTH);
  of.about(1).name = of.about(2).name = "Twin";
  await pullNuvioProfiles();
  const [one, two] = [of.of(1), of.of(2)];
  assert.equal(await change(BOTH), true);
  assert.deepEqual([of.of(2), of.of(1)], [one, two]);
  assert.deepEqual([of.pin(1), of.pin(2)], ["2222", "1111"]);
});

test("a PIN that another device changed is asked for before anything moves", async (t) => {
  const change = begin(t);
  for (const pins of [
    { one: "1111", two: "3333" },
    { one: "3333", two: "2222" },
  ]) {
    const of = family(BOTH);
    const before = people(of);
    assert.equal(await change(pins), false);
    assert.deepEqual(people(of), before);
    assert.ok(!of.asked.some((command) => command.startsWith("sync_push")));
  }
  assert.equal(await transferPrimaryNuvioProfile(2, { sourcePin: "1111" }), false, "no PIN of Two");

  // This PC still knows the one from before.
  const of = family(BOTH);
  for (const [place, pin] of [[1, "1111"] as const, [2, "2222"] as const])
    assert.equal((await verifyNuvioPin(place, pin, { askAccount: true })).unlocked, true);
  of.choosePin(1, "3333");
  assert.equal(await change(BOTH), false);
  assert.ok(!of.asked.some((command) => command.startsWith("sync_push")));
});

test("the former first one still has add-ons afterwards", async (t) => {
  const change = begin(t);
  const of = family();
  of.about(2).uses_primary_addons = true;
  assert.equal(await change(), true);
  const { name, uses_primary_addons, uses_primary_plugins } = of.about(2);
  assert.deepEqual([name, uses_primary_addons, uses_primary_plugins], ["One", true, true]);
});

test("who was unlocked stays so, and nobody else is", async (t) => {
  const change = begin(t);
  family({ one: "1111" });
  assert.equal(await change({ one: "1111" }), true);
  assert.deepEqual([isNuvioProfileUnlocked(1), isNuvioProfileUnlocked(2)], [false, true]);
  assert.deepEqual([knownNuvioPin(1), knownNuvioPin(2)], [undefined, "1111"]);
});

test("a storage that takes nothing for one name loses only that", async (t) => {
  const change = begin(t);
  const of = family(BOTH);
  const book = (place: number) => `harbor.mangaread.v1.nuvio-${place}.bucket.1`;
  for (const place of [1, 2]) localStorage.setItem(book(place), of.names[place]);
  const { One, Two } = people(of);
  const { setItem } = window.Storage.prototype;
  t.mock.method(window.Storage.prototype, "setItem", function (this: Storage, name, value) {
    if (name === searches(1)) throw new Error("The storage is full");
    setItem.call(this, name, value);
  });
  assert.equal(await change(BOTH), false);
  assert.deepEqual(people(of), { One: { ...One, searched: null }, Two });
  assert.deepEqual([localStorage.getItem(book(1)), localStorage.getItem(book(2))], ["One", "Two"]);
  assert.equal(isUnfinished(), false);
});

test("a PIN that somebody chooses meanwhile stays", async (t) => {
  const change = begin(t);
  for (const pins of ALL_PINS)
    for (const place of [1, 2]) {
      const of = family(pins);
      // As soon as the names have changed places, before the PINs do.
      of.answers = (_, command) => command !== "set_profile_pin" && command !== "clear_profile_pin";
      await change(pins);
      const { names } = of;
      of.choosePin(place, "3333");
      await nextStart(t, of);
      const at = `${JSON.stringify(pins)}, place ${place}`;
      assert.deepEqual([of.pin(place), of.names], ["3333", names], at);
      assert.equal(of.pin(3 - place), (names[place] === "One" ? pins.two : pins.one) ?? null, at);
    }
});

test("what another device does while the histories are shared is not taken back", async (t) => {
  const change = begin(t);
  for (const does of ["renames", "exchanges"]) {
    const of = family(BOTH);
    const { One, Two } = people(of);
    let done = false;
    of.answers = (_, command) => {
      if (command === "sync_push_watch_progress" && !done) {
        done = true;
        if (does === "renames") of.about(1).name = "New";
        else of.exchange();
      }
      return true;
    };
    assert.equal(await change(BOTH), true, does);
    assert.deepEqual(of.names, { 1: "Two", 2: does === "renames" ? "New" : "One" });
    const found = people(of);
    assert.deepEqual(found, does === "renames" ? { New: One, Two } : { One, Two }, does);
  }
});

test("nothing goes to the account of somebody who signs in in the middle", async (t) => {
  const change = begin(t);
  const id = "22222222-2222-4222-8222-222222222222";
  for (const last of [
    "sync_push_watch_progress",
    "set_profile_pin",
    "sync_delete_watch_progress",
  ]) {
    const of = family(BOTH);
    of.answers = (_, command) => {
      const session = { ...loadNuvioState().session!, user: { id } };
      if (command === last) updateNuvioState({ session, accountId: id });
      return true;
    };
    assert.equal(await change(BOTH), false);
    const after = of.asked.slice(of.asked.lastIndexOf(last) + 1);
    const changes = after.filter((name) => /pin|push|delete/.test(name));
    assert.deepEqual(changes, [], last);
  }
});

test("names that somebody changes by hand meanwhile take nothing out of the account", async (t) => {
  const change = begin(t);
  const of = family();
  const both = [of.of(1), of.of(2)];
  // Neither has anything of the other one yet.
  let gone = false;
  of.answers = (_, command) => !(gone ||= command.startsWith("sync_push_watch"));
  assert.equal(await change(), false);
  [of.about(1).name, of.about(2).name] = ["Two", "One"];
  await nextStart(t, of);
  const left = [of.of(1), of.of(2)];
  for (const { watched, stopped } of both) {
    for (const name of watched)
      assert.ok(
        left.some((place) => place.watched.includes(name)),
        name,
      );
    for (const name of Object.keys(stopped))
      assert.ok(
        left.some((place) => name in place.stopped),
        name,
      );
  }
});

test("a tick that Nuvio made of the other one's finished film goes again", async (t) => {
  const change = begin(t);
  const of = family();
  of.stop(1, "tt12", 95, 3);
  let ticked = false;
  of.answers = (_, command) => {
    ticked ||= of.of(2).watched.includes("tt12");
    return command !== "sync_push_watched_items";
  };
  assert.equal(await change(), false);
  await nextStart(t, of);
  assert.equal(ticked, true);
  const { watched, stopped } = of.of(2);
  assert.deepEqual([watched, stopped.tt12], [["tt1", "tt20", "tt3"], undefined]);
});

test("who has a place opens it with the own PIN on this PC as well", async (t) => {
  const change = begin(t);
  const of = family(BOTH);
  assert.equal(await change(BOTH), true);
  const opens = [1, 2].flatMap((place) => ["1111", "2222"].map((pin) => [place, pin] as const));
  const right = await Promise.all(opens.map((asked) => verifyNuvioPinLocally(...asked)));
  assert.deepEqual(right, [false, true, true, false]);
  assert.deepEqual(of.names, { 1: "Two", 2: "One" });
});

test("a PIN that the account does not take leaves both as they were", async (t) => {
  const change = begin(t);
  for (const pins of ALL_PINS.slice(1))
    for (const refusing of [1, 2, "all"]) {
      const of = family(pins);
      const before = people(of);
      let set = 0;
      of.refuses = (command) =>
        command === "set_profile_pin" && (++set === refusing || refusing === "all");
      const says = await change(pins);
      const at = `${JSON.stringify(pins)}, PIN ${refusing}`;
      assert.deepEqual(people(of), before, at);
      assert.deepEqual(of.names, says ? { 1: "Two", 2: "One" } : { 1: "One", 2: "Two" }, at);
      assert.equal(says, refusing === 2 && set < 2, at);
      if (!says) assert.equal(of.about(2).uses_primary_addons, false, "Two has own add-ons");
    }
});

test("somebody else who signs in meanwhile is not touched, and the first account is finished later", async (t) => {
  const change = begin(t);
  const whole = family(BOTH);
  const before = people(whole);
  await change(BOTH);
  const names = whole.asked.indexOf("sync_push_profiles") + 1;
  for (const last of [names - 1, names, names + 2]) {
    const { of } = await stopAfter(t, change, BOTH, last, "no connection");
    of.answers = () => true;
    const own = loadNuvioState().accountId!;
    await signOutNuvio();
    of.changeAccount("22222222-2222-4222-8222-222222222222");
    const [there, asked] = [[of.of(1), of.of(2), of.pin(1), of.pin(2)], of.asked.length];
    await signInWithEmailPassword("two@example.test", "made up");
    activateNuvioAccountProvider();
    await nextStart(t, of);
    const changes = of.asked
      .slice(asked)
      .filter((name) => /^(sync_(push|delete)|set|clear)/.test(name));
    assert.deepEqual(changes, [], `after request ${last}`);
    assert.deepEqual([of.of(1), of.of(2), of.pin(1), of.pin(2)], there);

    await signOutNuvio();
    of.changeAccount(own);
    await signInWithEmailPassword("one@example.test", "made up");
    activateNuvioAccountProvider();
    await nextStart(t, of);
    assert.deepEqual(inTheAccount(people(of)), inTheAccount(before), `after request ${last}`);
  }
});

test("the PINs that are needed to finish are in no backup", async (t) => {
  const change = begin(t);
  const of = family(BOTH);
  of.answers = (_, command) => command !== "set_profile_pin";
  assert.equal(await change(BOTH), false);
  assert.deepEqual([isUnfinished(), saysAPin(kept()), saysAPin(file.holds)], [true, false, true]);
  const { data } = await buildBackup();
  assert.ok(data[searches(1)]);
  assert.equal(saysAPin(data), false);
  assert.ok(!Object.keys(data).some((name) => name.includes("exchange")));
  await nextStart(t, of);
  assert.deepEqual([of.pin(1), of.pin(2), saysAPin()], ["2222", "1111", false]);
});

test("nothing is sent when this PC cannot keep the PINs", async (t) => {
  const change = begin(t);
  const of = family(BOTH);
  const before = people(of);
  file.takes = false;
  try {
    assert.equal(await change(BOTH), false);
  } finally {
    file.takes = true;
  }
  assert.equal(isUnfinished(), false);
  assert.deepEqual([people(of), of.names], [before, { 1: "One", 2: "Two" }]);
  assert.ok(!of.asked.some((command) => command.startsWith("sync_push")));
  assert.equal(await change(BOTH), true);
  assert.deepEqual([isUnfinished(), saysAPin()], [false, false]);
});

test("PINs that are gone from this PC leave everybody with the own one", async (t) => {
  const change = begin(t);
  const whole = family(BOTH);
  const before = people(whole);
  await change(BOTH);
  const firstPin = whole.asked.indexOf("set_profile_pin") + 1;
  const secondPin = whole.asked.lastIndexOf("set_profile_pin") + 1;
  for (let last = 0; last <= whole.asked.length; last++) {
    // Between the two PINs nobody can tell any more which one belongs where.
    if (last >= firstPin && last < secondPin) continue;
    const { of, asked, things } = await stopAfter(t, change, BOTH, last, "closed");
    await nextStart(t, of, things && { ...things, file: {} });
    assert.deepEqual(people(of), before, `after request ${last}, ${asked}`);
    assert.equal(isUnfinished(), false);
  }
});

test("PINs that were left without a note go as well", async (t) => {
  const change = begin(t);
  const of = family(BOTH);
  const left: Record<string, string>[] = [];
  of.answers = () => {
    left.push(file.holds);
    return true;
  };
  assert.equal(await change(BOTH), true);
  // Harbor was closed right after the note went, before the file was written.
  const pins = left.find((holds) => saysAPin(holds))!;
  await nextStart(t, of, { here: kept(), file: pins });
  assert.deepEqual([isUnfinished(), saysAPin(), of.names], [false, false, { 1: "Two", 2: "One" }]);
});
