import assert from "node:assert/strict";
import test from "node:test";
import { BLACK, WHITE, logoMemory as open } from "./helpers/logo-memory.ts";

const KEY = "harbor:logo-looks.2";
const DAY = 24 * 60 * 60 * 1000;

test("a logo is measured once, also when two pages ask at the same time", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, read } = open({ a: WHITE });
  assert.equal(memory.peekLogo("a"), undefined);
  const [first, second] = await Promise.all([memory.settleLogo("a"), memory.settleLogo("a")]);
  assert.deepEqual(first, second);
  assert.equal(first.src, "a");
  assert.equal(first.look?.width, 800);
  assert.deepEqual(memory.peekLogo("a"), first);
  await memory.settleLogo("a");
  assert.deepEqual(read, ["a"]);
});

test("the measure is still known at the next start", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, disk } = open({ a: BLACK });
  const { look: measured } = await memory.settleLogo("a");
  t.mock.timers.tick(5000);
  const next = open({}, { disk });
  assert.deepEqual(next.memory.peekLogo("a"), { src: "a", look: measured });
  assert.equal(measured?.repair, "white");
  assert.deepEqual(next.read, []);
});

test("a logo that cannot be measured is not asked for again, but gets a new chance at the next start", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, read, disk } = open({});
  assert.deepEqual(await memory.settleLogo("gone"), { src: "gone", look: null });
  await memory.settleLogo("gone");
  assert.deepEqual(read, ["gone"]);
  t.mock.timers.tick(5000);
  assert.equal(open({}, { disk }).memory.peekLogo("gone"), undefined);
});

test("what is kept on disk has a limit, and the oldest go first", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const pictures = Object.fromEntries(Array.from({ length: 810 }, (_, i) => [`logo-${i}`, WHITE]));
  const { memory, disk } = open(pictures);
  for (const src of Object.keys(pictures)) await memory.settleLogo(src);
  t.mock.timers.tick(5000);
  const next = open({}, { disk }).memory;
  assert.equal(next.peekLogo("logo-0"), undefined);
  assert.ok(next.peekLogo("logo-809"));
  assert.ok((disk.get(KEY)?.length ?? 0) < 100_000);
});

test("a picture written out in its own address stays out of the disk", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const src = "data:image/png;base64,AAAA";
  const { memory, disk } = open({ [src]: WHITE });
  await memory.settleLogo(src);
  t.mock.timers.tick(5000);
  assert.ok(!disk.get(KEY)?.includes("data:"));
});

test("broken notes on disk are thrown away", async () => {
  for (const kept of ["{", "[]", '{"a":"b","c":[1,2]}']) {
    const { memory } = open({ a: WHITE }, { disk: new Map([[KEY, kept]]) });
    assert.equal(memory.peekLogo("a"), undefined);
    assert.equal(memory.peekLogo("c"), undefined);
  }
});

test("a logo that cannot be read gives way to the next one that can", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, read } = open({ dark: BLACK, darker: BLACK, light: WHITE, never: WHITE });
  memory.noteOtherLogos("dark", ["darker", "light", "never"]);
  assert.equal((await memory.settleLogo("dark")).src, "light");
  assert.equal(memory.peekLogo("dark")?.src, "light");
  assert.deepEqual(read, ["dark", "darker", "light"]);
});

test("a logo that can be read stays, and one without a better one is repaired", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory } = open({ good: WHITE, other: WHITE, dark: BLACK, darker: BLACK });
  memory.noteOtherLogos("good", ["other"]);
  assert.equal((await memory.settleLogo("good")).src, "good");
  memory.noteOtherLogos("dark", ["darker", "gone"]);
  const settled = await memory.settleLogo("dark");
  assert.equal(settled.src, "dark");
  assert.equal(settled.look?.repair, "white");
});

test("a logo someone chose for the title is never swapped", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory } = open({ dark: BLACK, light: WHITE }, { pinned: ["dark"] });
  memory.noteOtherLogos("dark", ["light"]);
  assert.equal((await memory.settleLogo("dark")).src, "dark");
});

test("on a light ground a dark logo is neither swapped nor repaired", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory } = open({ dark: BLACK, light: WHITE });
  memory.noteOtherLogos("dark", ["light"]);
  const settled = await memory.settleLogo("dark", false);
  assert.equal(settled.src, "dark");
  assert.equal(settled.look?.repair, undefined);
  assert.equal(settled.look?.left, 0);
  assert.equal(memory.peekLogo("dark", false)?.src, "dark");
  assert.equal(
    memory.peekLogo("dark"),
    undefined,
    "on the dark one the next logo is still to be measured",
  );
});

test("a logo that is slow to come does not hold up the others", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let arrive = () => {};
  const slow = { late: new Promise<void>((done) => (arrive = done)) };
  const { memory } = open({ late: WHITE, a: WHITE }, { slow });
  const late = memory.settleLogo("late");
  const winner = await Promise.race([
    memory.settleLogo("a").then(() => "measured"),
    new Promise((done) => setImmediate(() => done("still waiting"))),
  ]);
  assert.equal(winner, "measured");
  arrive();
  assert.ok((await late).look);
});

test("a full storage takes what is known of logos before it refuses something else", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, disk } = open({ a: WHITE });
  await memory.settleLogo("a");
  t.mock.timers.tick(2000);
  assert.ok(disk.has(KEY));
  disk.set("harbor.profiles.v1", "{}");
  const { freeStorageSpace } = await import("../src/lib/storage-recovery.ts");
  freeStorageSpace();
  assert.deepEqual([...disk.keys()], ["harbor.profiles.v1"]);
});

test("logos that come together are measured one after the other", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, atOnce } = open({ a: WHITE, b: WHITE, c: WHITE });
  await Promise.all(["a", "b", "c"].map((src) => memory.settleLogo(src)));
  assert.equal(atOnce.most, 1);
});

test("a logo seen every day outlives those that were measured after it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const pictures = Object.fromEntries(Array.from({ length: 810 }, (_, i) => [`logo-${i}`, WHITE]));
  const { memory, disk } = open(pictures);
  for (const src of Object.keys(pictures)) {
    await memory.settleLogo(src);
    memory.peekLogo("logo-0");
  }
  t.mock.timers.tick(5000);
  const next = open({}, { disk }).memory;
  assert.ok(next.peekLogo("logo-0"));
  assert.equal(next.peekLogo("logo-5"), undefined);
});

test("a logo is measured again after a month, since its link can get a new picture", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000 * DAY });
  const { memory, disk } = open({ a: BLACK });
  await memory.settleLogo("a");
  t.mock.timers.tick(29 * DAY);
  const later = open({ a: WHITE, b: WHITE }, { disk }).memory;
  assert.equal(later.peekLogo("a")?.look?.repair, "white");
  await later.settleLogo("b");
  t.mock.timers.tick(2 * DAY);
  const month = open({ a: WHITE }, { disk }).memory;
  assert.equal(month.peekLogo("a"), undefined, "seen again on the 29th day is not measured again");
  assert.ok(month.peekLogo("b"));
  assert.equal((await month.settleLogo("a")).look?.repair, undefined);
});

test("what an older version kept is thrown away", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const old = "harbor:logo-looks";
  const disk = new Map([[old, '{"a":[800,320,0,1,0,1,"white"]}']]);
  assert.equal(open({}, { disk }).memory.peekLogo("a"), undefined);
  assert.ok(!disk.has(old));
});

test("the logo that was taken instead is taken again at the next start", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, disk } = open({ dark: BLACK, light: WHITE });
  memory.noteOtherLogos("dark", ["light"]);
  await memory.settleLogo("dark");
  t.mock.timers.tick(5000);
  const next = open({}, { disk });
  assert.equal(next.memory.peekLogo("dark")?.src, "light");
  assert.equal(next.memory.peekLogo("dark")?.look?.repair, undefined);
  assert.equal(next.memory.peekLogo("dark", false)?.src, "dark");
  assert.deepEqual(next.read, []);
  assert.equal(open({}, { disk, pinned: ["dark"] }).memory.peekLogo("dark")?.src, "dark");
});

test("it is also kept when both were measured before somebody said that they belong together", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory, disk } = open({ dark: BLACK, light: WHITE });
  await memory.settleLogo("dark");
  await memory.settleLogo("light");
  t.mock.timers.tick(5000);
  memory.noteOtherLogos("dark", ["light"]);
  t.mock.timers.tick(5000);
  assert.equal(open({}, { disk }).memory.peekLogo("dark")?.src, "light");
});

test("a page full of new logos asks for a few of them at a time, in their order", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const all = Array.from({ length: 40 }, (_, i) => `logo-${i}`);
  let arrive = () => {};
  const first = new Promise<void>((done) => (arrive = done));
  const { memory, read, coming } = open(Object.fromEntries(all.map((src) => [src, WHITE])), {
    slow: Object.fromEntries(all.map((src) => [src, first])),
  });
  const measured = Promise.all(all.map((src) => memory.settleLogo(src)));
  await new Promise((done) => setImmediate(done));
  assert.ok(read.length >= 4 && read.length <= 6, String(read.length));
  arrive();
  const settled = await measured;
  assert.ok(settled.every(({ look }) => look));
  assert.deepEqual(read, all);
  assert.ok(coming.most <= 6, String(coming.most));
});

test("a logo that cannot be fetched makes room for the next one", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const all = Array.from({ length: 12 }, (_, i) => `gone-${i}`);
  const refused = Promise.reject(new Error("refused"));
  refused.catch(() => {});
  const { memory } = open(
    { fine: WHITE },
    { slow: Object.fromEntries(all.map((src) => [src, refused])) },
  );
  const [fine] = await Promise.all([...all, "fine"].map((src) => memory.settleLogo(src))).then(
    (settled) => settled.slice(-1),
  );
  assert.ok(fine.look);
});

test("when the patience is over a logo is shown as it comes, until its measure is there", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let arrive = () => {};
  const slow = { a: new Promise<void>((done) => (arrive = done)) };
  const { memory } = open({ a: BLACK }, { slow });
  const measured = memory.settleLogo("a");
  assert.equal(memory.peekLogo("a"), undefined);
  assert.deepEqual(memory.stopWaiting("a"), { src: "a", look: null });
  assert.deepEqual(memory.peekLogo("a"), { src: "a", look: null }, "nobody waits a second time");
  arrive();
  await measured;
  assert.equal(memory.peekLogo("a")?.look?.repair, "white");
});

test("a black logo is repaired when the others in its language take too long", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let arrive = () => {};
  const slow = { light: new Promise<void>((done) => (arrive = done)) };
  const { memory } = open({ dark: BLACK, light: WHITE, lighter: WHITE }, { slow });
  memory.noteOtherLogos("dark", ["light"]);
  const measured = memory.settleLogo("dark");
  await new Promise((done) => setImmediate(done));
  assert.equal(memory.peekLogo("dark"), undefined);
  assert.equal(memory.stopWaiting("dark").look?.repair, "white");
  assert.equal(memory.stopWaiting("dark", false).look?.repair, undefined);
  assert.equal(memory.peekLogo("dark")?.look?.repair, "white");
  arrive();
  await measured;
  assert.equal(memory.peekLogo("dark")?.src, "light");
  memory.noteOtherLogos("dark", ["lighter"]);
  assert.equal(memory.peekLogo("dark"), undefined, "a new one is waited for again");
});
