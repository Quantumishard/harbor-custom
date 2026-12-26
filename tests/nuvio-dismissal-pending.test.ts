import "./_localstorage-stub.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  dismissNextUpInNuvioCloud,
  pullDismissedNextUpKeysFromNuvio,
  undismissNextUpInNuvioCloud,
} from "../src/lib/nuvio/nuvio-sync";

test("a failed dismissal push survives the next cloud pull", async () => {
  localStorage.clear();
  localStorage.setItem("harbor.account-provider", "nuvio");
  localStorage.setItem(
    "harbor.nuvio.state.v1",
    JSON.stringify({
      session: { access_token: "token", user: { id: "acc-dismiss" } },
      profiles: [{ profile_index: 1, name: "Profile 1", pin_enabled: false }],
      activeProfileIndex: 1,
    }),
  );

  const cloudDismissals: string[] = [];
  let failPush = true;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: any, opts?: any) => {
    const u = String(url);
    if (u.includes("sync_pull_profile_settings_blob")) {
      return new Response(
        JSON.stringify([
          {
            settings_json: {
              version: 4,
              features: {
                continue_watching_settings_payload: JSON.stringify({
                  dismissedNextUpKeys: [...cloudDismissals],
                }),
              },
            },
          },
        ]),
        { status: 200 },
      );
    }
    if (u.includes("sync_push_profile_settings_blob")) {
      if (failPush) return new Response("offline", { status: 503 });
      const body = JSON.parse(opts?.body ?? "{}");
      const raw = body?.p_settings_json?.features?.continue_watching_settings_payload;
      if (raw) {
        const payload = JSON.parse(raw) as { dismissedNextUpKeys?: string[] };
        cloudDismissals.splice(
          0,
          cloudDismissals.length,
          ...(Array.isArray(payload.dismissedNextUpKeys) ? payload.dismissedNextUpKeys : []),
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    const dismissed = await dismissNextUpInNuvioCloud(1, "tt1234567", 1, 2);
    assert.equal(dismissed, false, "a failed push must report failure");

    const pulled = await pullDismissedNextUpKeysFromNuvio(1);
    assert.ok(
      pulled.has("tt1234567|-1|-1"),
      "an unacknowledged dismissal must survive a pull that omits it",
    );

    failPush = false;
    const retried = await dismissNextUpInNuvioCloud(1, "tt1234567", 1, 2);
    assert.equal(retried, true, "the retried push must succeed");

    // Another device un-dismisses after the push was acknowledged.
    cloudDismissals.length = 0;
    const afterAck = await pullDismissedNextUpKeysFromNuvio(1);
    assert.equal(
      afterAck.has("tt1234567|-1|-1"),
      false,
      "an acknowledged dismissal must follow the cloud again",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("concurrent dismissal pulls share one request and return independent sets", async () => {
  localStorage.clear();
  localStorage.setItem("harbor.account-provider", "nuvio");
  localStorage.setItem(
    "harbor.nuvio.state.v1",
    JSON.stringify({
      session: { access_token: "token", user: { id: "acc-dismiss" } },
      profiles: [{ profile_index: 1, name: "Profile 1", pin_enabled: false }],
      activeProfileIndex: 1,
    }),
  );

  let pulls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: any) => {
    if (String(url).includes("sync_pull_profile_settings_blob")) {
      pulls++;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(
        JSON.stringify([
          {
            settings_json: {
              version: 4,
              features: {
                continue_watching_settings_payload: JSON.stringify({
                  dismissedNextUpKeys: ["tt123|-1|-1"],
                }),
              },
            },
          },
        ]),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    const [left, right] = await Promise.all([
      pullDismissedNextUpKeysFromNuvio(1),
      pullDismissedNextUpKeysFromNuvio(1),
    ]);
    assert.equal(pulls, 1, "concurrent pulls must share one request");
    assert.notEqual(left, right, "each caller must receive its own set");
    left.delete("tt123|-1|-1");
    assert.equal(right.has("tt123|-1|-1"), true);

    await pullDismissedNextUpKeysFromNuvio(1);
    assert.equal(pulls, 2, "a later pull must start a new request");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

const SHOW = "tt1234567";
const PUT_AWAY = `${SHOW}|-1|-1`;
const aWhile = async () => {
  for (let i = 0; i < 60; i++) await new Promise((next) => setImmediate(next));
};

/** The settings that the phones of the account share. */
function nuvio(t: { mock: typeof import("node:test").mock }, ...away: string[]) {
  localStorage.clear();
  localStorage.setItem("harbor.account-provider", "nuvio");
  localStorage.setItem(
    "harbor.nuvio.state.v1",
    JSON.stringify({
      session: { access_token: "token", user: { id: "acc-dismiss" } },
      profiles: [{ profile_index: 1, name: "Profile 1", pin_enabled: false }],
      activeProfileIndex: 1,
    }),
  );
  const account = {
    away,
    /** The rest of the settings, as a text or as it is. */
    rest: {} as Record<string, unknown>,
    asText: true,
    silent: false,
    refuses: false,
    pushes: 0,
    /** So many pushes, and no more. */
    takes: Infinity,
    late: null as null | Promise<void>,
  };
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (account.silent) return new Response("", { status: 503 });
    if (url.includes("sync_pull_profile_settings_blob")) {
      const payload = { ...account.rest, dismissedNextUpKeys: account.away };
      const features = {
        look: "dark",
        continue_watching_settings_payload: account.asText ? JSON.stringify(payload) : payload,
      };
      const answer = Response.json([{ settings_json: { version: 4, features } }]);
      const late = account.late;
      account.late = null;
      await late;
      return answer;
    }
    if (url.includes("sync_push_profile_settings_blob")) {
      if (account.refuses || account.pushes >= account.takes)
        return new Response("", { status: 503 });
      const { features } = JSON.parse(String(init?.body)).p_settings_json;
      assert.equal(features.look, "dark");
      const raw = features.continue_watching_settings_payload;
      assert.equal(typeof raw, account.asText ? "string" : "object");
      const payload = account.asText ? JSON.parse(raw) : raw;
      ({ dismissedNextUpKeys: account.away, ...account.rest } = payload);
      account.pushes += 1;
    }
    return Response.json([]);
  });
  return account;
}
const isAway = async () => (await pullDismissedNextUpKeysFromNuvio(1)).has(PUT_AWAY);

for (const fault of ["silent", "refuses"] as const) {
  test(`what is put away while Nuvio is ${fault} goes there with the next answer`, async (t) => {
    const account = nuvio(t, "tt9|-1|-1");
    account[fault] = true;
    assert.equal(await dismissNextUpInNuvioCloud(1, SHOW, 1, 2), false);
    assert.equal(await isAway(), true);
    account[fault] = false;
    assert.equal(await isAway(), true);
    await aWhile();
    assert.equal(account.away.includes(PUT_AWAY), true);
    assert.equal(account.away.includes("tt9|-1|-1"), true);
    account.away = [];
    assert.equal(await isAway(), false, "another device showed it again");
    await aWhile();
    assert.equal(account.pushes, 1, "it was handed in once");
  });

  test(`what is shown again while Nuvio is ${fault} stays, and goes there too`, async (t) => {
    const account = nuvio(t, PUT_AWAY, "tt9|-1|-1");
    assert.equal(await isAway(), true);
    account[fault] = true;
    assert.equal(await undismissNextUpInNuvioCloud(1, SHOW), false);
    account[fault] = false;
    assert.equal(await isAway(), false);
    await aWhile();
    assert.deepEqual(account.away, ["tt9|-1|-1"]);
    account.away = [PUT_AWAY];
    assert.equal(await isAway(), true, "another device put it away again");
    await aWhile();
    assert.equal(account.pushes, 1);
  });
}

test("the last word counts when a title is put away and shown again without Nuvio", async (t) => {
  const account = nuvio(t, PUT_AWAY);
  account.silent = true;
  await undismissNextUpInNuvioCloud(1, SHOW);
  await dismissNextUpInNuvioCloud(1, SHOW);
  account.silent = false;
  assert.equal(await isAway(), true);
  await aWhile();
  assert.equal(account.away.includes(PUT_AWAY), true);
  account.silent = true;
  await dismissNextUpInNuvioCloud(1, SHOW);
  await undismissNextUpInNuvioCloud(1, SHOW);
  account.silent = false;
  assert.equal(await isAway(), false);
  await aWhile();
  assert.deepEqual(account.away, []);
});

test("an answer from before the change does not take it back", async (t) => {
  const account = nuvio(t, PUT_AWAY);
  let arrive = () => {};
  account.late = new Promise((done) => (arrive = done));
  const old = isAway();
  assert.equal(await undismissNextUpInNuvioCloud(1, SHOW), true);
  arrive();
  assert.equal(await old, false);
});

test("two changes at the same time are both kept, and so are the other settings", async (t) => {
  const account = nuvio(t);
  account.rest = { sort: "newest" };
  account.asText = false;
  await Promise.all(["tt1", "tt2", "tt3"].map((id) => dismissNextUpInNuvioCloud(1, id)));
  for (const id of ["tt1", "tt2", "tt3"])
    assert.equal(account.away.includes(`${id}|-1|-1`), true, id);
  assert.deepEqual(account.rest, { sort: "newest" });
});

test("a change waits for the one before it, and the settings of that one do not undo it", async (t) => {
  const account = nuvio(t, PUT_AWAY);
  let arrive = () => {};
  account.late = new Promise((done) => (arrive = done));
  const one = dismissNextUpInNuvioCloud(1, "tt1");
  await aWhile();
  const two = undismissNextUpInNuvioCloud(1, SHOW);
  await aWhile();
  arrive();
  assert.deepEqual(await Promise.all([one, two]), [true, true]);
  assert.equal(account.away.includes("tt1|-1|-1"), true);
  assert.equal(account.away.includes(PUT_AWAY), false);
});

test("the last of several quick changes of one title counts", async (t) => {
  const account = nuvio(t);
  let arrive = () => {};
  account.late = new Promise((done) => (arrive = done));
  const all = [dismissNextUpInNuvioCloud(1, SHOW)];
  await aWhile();
  all.push(undismissNextUpInNuvioCloud(1, SHOW), dismissNextUpInNuvioCloud(1, SHOW));
  arrive();
  assert.deepEqual(await Promise.all(all), [true, true, true]);
  assert.equal(account.away.includes(PUT_AWAY), true);

  account.takes = account.pushes;
  const more = [
    undismissNextUpInNuvioCloud(1, "tt9"),
    dismissNextUpInNuvioCloud(1, SHOW),
    undismissNextUpInNuvioCloud(1, SHOW),
  ];
  assert.deepEqual(await Promise.all(more), [false, false, false]);
  account.takes = Infinity;
  assert.equal(await isAway(), false);
  await aWhile();
  assert.equal(account.away.includes(PUT_AWAY), false);
});

test("a change reaches the account when nothing can be stored here", async (t) => {
  const account = nuvio(t, "tt9|-1|-1");
  const setItem = localStorage.setItem.bind(localStorage);
  t.mock.method(localStorage, "setItem", (key: string, value: string) => {
    if (key.includes("NextUp")) throw new DOMException("full", "QuotaExceededError");
    setItem(key, value);
  });
  assert.equal(await dismissNextUpInNuvioCloud(1, SHOW), true);
  assert.equal(await undismissNextUpInNuvioCloud(1, "tt9"), true);
  assert.equal(account.away.includes(PUT_AWAY), true);
  assert.equal(account.away.includes("tt9|-1|-1"), false);
});
