import assert from "node:assert/strict";
import test from "node:test";
import { hiccups, signedIn } from "./helpers/addon-accounts";
import { stopClock, turns } from "./helpers/flaky-service";

const { subscribeInstalledAddons } = await import("../src/lib/addon-store.ts");
const { cachedUserAddons } = await import("../src/lib/addons.ts");
const { startAddonListRepair } = await import("../src/lib/account/late-addon-list.ts");

const MINUTE = 60_000;
const somebodyElse = () =>
  window.dispatchEvent(new window.CustomEvent("harbor:active-profile-changed"));

/** Harbor as it runs: a page has asked for the add-ons, and the answers with these numbers do not come. */
async function started(t: test.TestContext, misses: number[], watchFirst = true) {
  stopClock(t, window);
  somebodyElse();
  const account = signedIn("a");
  const answer = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async (...request: Parameters<typeof fetch>) => {
    asked += 1;
    if (misses.includes(asked)) account.hiccup = hiccups["an answer 503"];
    return answer(...request);
  }) as typeof fetch;
  let heard = 0;
  t.after(subscribeInstalledAddons(() => (heard += 1)));
  const aPageAsks = () => cachedUserAddons("made-up").catch(() => {});
  if (!watchFirst) await aPageAsks();
  const stop = startAddonListRepair();
  t.after(stop);
  if (watchFirst) await aPageAsks();
  return {
    aPageAsks,
    stop,
    after: async (minutes: number) => {
      t.mock.timers.tick(minutes * MINUTE);
      await turns();
      return { asked, heard };
    },
  };
}

for (const watchFirst of [true, false]) {
  const when = watchFirst ? "" : ", also when they were missed before Harbor stood";
  test(`add-ons that did not come are asked for again, and the pages hear of them${when}`, async (t) => {
    const app = await started(t, [1], watchFirst);
    assert.deepEqual(await app.after(0.9), { asked: 1, heard: 0 });
    assert.deepEqual(await app.after(0.2), { asked: 2, heard: 1 });
    assert.equal((await cachedUserAddons("made-up")).length, 1);
    assert.deepEqual(await app.after(60), { asked: 2, heard: 1 }, "and that was all");
  });
}

test("a page that gets them first ends the asking, and the next miss waits a minute again", async (t) => {
  const app = await started(t, [1, 2, 4]);
  await app.after(1);
  await app.aPageAsks();
  assert.deepEqual(await app.after(60), { asked: 3, heard: 1 });
  await app.aPageAsks();
  assert.deepEqual(await app.after(1), { asked: 5, heard: 2 });
});

test("two pages that miss them wait together", async (t) => {
  const app = await started(t, [1, 2, 3]);
  await app.after(0.5);
  await app.aPageAsks();
  assert.deepEqual(await app.after(0.5), { asked: 3, heard: 0 });
  assert.deepEqual(await app.after(4.9), { asked: 3, heard: 0 });
  assert.deepEqual(await app.after(0.1), { asked: 4, heard: 1 });
});

test("an account that stays silent is asked less and less often", async (t) => {
  const app = await started(t, [1, 2, 3, 4]);
  assert.deepEqual(await app.after(1), { asked: 2, heard: 0 });
  assert.deepEqual(await app.after(4), { asked: 2, heard: 0 });
  assert.deepEqual(await app.after(1), { asked: 3, heard: 0 });
  assert.deepEqual(await app.after(14), { asked: 3, heard: 0 });
  assert.deepEqual(await app.after(1), { asked: 4, heard: 0 });
  assert.deepEqual(await app.after(15), { asked: 5, heard: 1 });
});

test("the connection is back: the add-ons are asked for at once", async (t) => {
  const app = await started(t, [1]);
  window.dispatchEvent(new window.Event("online"));
  assert.deepEqual(await app.after(0), { asked: 2, heard: 1 });
  await app.after(2);
  window.dispatchEvent(new window.Event("online"));
  assert.deepEqual(await app.after(0), { asked: 2, heard: 1 }, "nothing is missing any more");
});

test("the add-ons of somebody who left are not asked for", async (t) => {
  const app = await started(t, [1]);
  somebodyElse();
  assert.deepEqual(await app.after(60), { asked: 1, heard: 1 });
  // They come back: every page asks then, and gets the list itself.
  await app.aPageAsks();
  assert.deepEqual(await app.after(0), { asked: 2, heard: 1 });
});

test("nobody hears of a list that came right away", async (t) => {
  const app = await started(t, []);
  await app.after(2);
  await app.aPageAsks();
  assert.deepEqual(await app.after(60), { asked: 2, heard: 0 });
});

test("nothing is asked for when Harbor closes", async (t) => {
  const app = await started(t, [1]);
  app.stop();
  assert.equal((await app.after(60)).asked, 1);
});
