import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT, hiccups, inNuvio, settled, url, withNuvio } from "./helpers/addon-accounts";

const { installFromUrl, uninstallAddon, setAddonEnabled } =
  await import("../src/lib/addon-store.ts");
const { addAddonToNuvio, pullAddonsFromNuvio } = await import("../src/lib/nuvio/nuvio-sync.ts");
const { loadNuvioState, saveNuvioState } = await import("../src/lib/nuvio/nuvio-client.ts");

const aWhile = async () => {
  for (let i = 0; i < 100; i++) await new Promise((next) => setImmediate(next));
};

/** `inNuvio`, and whose slot each change was sent to. It takes none while `takesChanges` is off. */
function nuvio(held: string[], known: string[]) {
  const account = inNuvio(held, known);
  const more = Object.assign(account, {
    sent: [] as string[],
    silent: () => (account.hiccup = hiccups["an answer 503"]),
    /** The next change arrives late. */
    late: false,
  });
  const answers = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (String(input).includes("/rpc/sync_push_addons")) {
      if (more.late) {
        more.late = false;
        await aWhile();
      }
      if (!account.takesChanges) return new Response("", { status: 503 });
      const { p_profile_id, p_addons } = JSON.parse(String(init?.body));
      const names = p_addons.map((a: { name: string }) => a.name).join(" ");
      const whose = loadNuvioState().session?.user.id === ACCOUNT ? "" : "other ";
      more.sent.push(`${whose}${p_profile_id}: ${names}`);
    }
    return answers(input, init);
  }) as typeof fetch;
  return more;
}
const shown = async (slot?: number) => (await pullAddonsFromNuvio(slot)).map((a) => a.name);
/** Another device puts its list there. */
const otherDevice = (...ids: string[]) =>
  fetch("https://made-up/rest/v1/rpc/sync_push_addons", {
    method: "POST",
    body: JSON.stringify({
      p_profile_id: 1,
      p_addons: ids.map((id) => ({ url: url(id), name: id, enabled: true })),
    }),
  });

for (const missing of ["list", "change"]) {
  test(`an add-on waits while Nuvio does not take the ${missing}, and is handed in once`, async () => {
    const account = nuvio(["a", "phone"], ["a"]);
    if (missing === "list") account.silent();
    else account.takesChanges = false;
    assert.equal((await installFromUrl(url("new"))).syncedToStremio, false);
    assert.ok(account.onThisPc().includes("new"), "it is there meanwhile");

    account.takesChanges = true;
    assert.deepEqual(await shown(), ["a", "phone", "new"]);
    await settled();
    assert.deepEqual(account.ids(), ["a", "phone", "new"]);

    await otherDevice("phone");
    assert.deepEqual(await shown(), ["phone"], "one that was handed in may be removed elsewhere");
    await settled();
    assert.deepEqual(account.ids(), ["phone"]);
  });
}

test("an add-on that is removed while it waits is not handed in", async () => {
  const account = nuvio(["a", "b"], ["a", "b"]);
  account.silent();
  await installFromUrl(url("new"));
  account.silent();
  await uninstallAddon("new", url("new"));
  assert.deepEqual(account.onThisPc(), ["a", "b"]);
  assert.deepEqual(await shown(), ["a", "b"]);

  account.silent();
  await installFromUrl(url("b"));
  account.silent();
  await assert.rejects(uninstallAddon("b", url("b")), "the account may still have this one");
  await settled();
  assert.deepEqual(account.sent, []);
});

test("an add-on that is removed while it is being handed in stays away", async () => {
  const account = nuvio(["a"], ["a"]);
  account.silent();
  await installFromUrl(url("new"));
  account.late = true;
  await shown();
  await uninstallAddon("new", url("new"));
  await aWhile();
  assert.deepEqual(account.sent, ["1: a new", "1: a"]);
  assert.deepEqual(account.ids(), ["a"]);
});

test("an add-on reaches the account when nothing can be stored here", async (t) => {
  const account = nuvio(["a"], ["a"]);
  const { setItem } = Object.getPrototypeOf(localStorage);
  t.mock.method(Object.getPrototypeOf(localStorage), "setItem", (key: string, value: string) => {
    if (key.includes("addons")) throw new DOMException("full", "QuotaExceededError");
    setItem.call(localStorage, key, value);
  });
  assert.equal(await addAddonToNuvio(1, { url: url("new"), name: "new" }), true);
  assert.deepEqual(account.ids(), ["a", "new"]);
});

test("what waits takes nothing away that is added at the same time", async () => {
  const account = nuvio(["a"], ["a"]);
  account.silent();
  await installFromUrl(url("one"));
  await Promise.all([shown(), installFromUrl(url("two")), shown(), installFromUrl(url("three"))]);
  await settled();
  assert.deepEqual(account.ids(), ["a", "one", "two", "three"]);
});

test("an add-on that is switched off while it waits is handed in switched off", async () => {
  const account = nuvio(["a"], ["a"]);
  account.silent();
  await installFromUrl(url("new"));
  account.silent();
  setAddonEnabled(url("new"), false);
  await settled();
  assert.deepEqual(account.onThisPc(), ["a", "new off"]);
  await shown();
  await settled();
  assert.deepEqual(account.ids(), ["a", "new off"]);
});

test("an add-on waits for the slot and the account that it was added for", async () => {
  const account = nuvio(["a"], ["a"]);
  account.silent();
  await installFromUrl(url("new"));
  assert.deepEqual(await shown(2), ["a"]);
  const mine = loadNuvioState();
  const { session } = mine;
  assert.ok(session);
  const user = { ...session.user, id: "22222222-2222-4222-8222-222222222222" };
  saveNuvioState({ ...mine, session: { ...session, user } });
  assert.deepEqual(await shown(), ["a"]);
  await settled();
  assert.deepEqual(account.sent, []);

  withNuvio();
  await shown();
  await settled();
  assert.deepEqual(account.sent, ["1: a new"]);
});

test("nothing is handed in to an account that somebody signs in to meanwhile", async () => {
  const account = nuvio(["a"], ["a"]);
  account.silent();
  await installFromUrl(url("new"));
  const answers = globalThis.fetch;
  let lists = 0;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    // The first list is the one that the page asked for, the second belongs to the handing in.
    if (String(input).includes("/rest/v1/addons?") && ++lists === 2) {
      const mine = loadNuvioState();
      const { session } = mine;
      assert.ok(session);
      saveNuvioState({ ...mine, session: { ...session, user: { ...session.user, id: "other" } } });
    }
    return answers(input, init);
  }) as typeof fetch;
  await shown();
  await settled();
  assert.equal(lists, 2);
  assert.deepEqual(account.sent, []);
});

for (const missing of ["list", "change"]) {
  test(`an add-on is switched off in the account when that did not take the ${missing} at first`, async () => {
    const account = nuvio(["a", "b"], ["a", "b"]);
    const silence = () => {
      if (missing === "list") account.silent();
      else account.takesChanges = false;
    };
    silence();
    setAddonEnabled(url("b"), false);
    await settled();
    assert.deepEqual(account.onThisPc(), ["a", "b off"]);
    assert.deepEqual(account.ids(), ["a", "b"]);

    account.takesChanges = true;
    await otherDevice("b", "phone");
    await shown();
    await settled();
    assert.deepEqual(account.ids(), ["b off", "phone"], "and nothing else of the account changes");

    silence();
    setAddonEnabled(url("b"), true);
    await settled();
    account.takesChanges = true;
    await shown();
    await settled();
    assert.deepEqual(account.ids(), ["b", "phone"]);
    const sent = account.sent.length;
    await shown();
    await settled();
    assert.equal(account.sent.length, sent, "nothing waits any longer");
  });
}

test("a switch that waits does not bring an add-on back that is gone from the account", async () => {
  const account = nuvio(["a", "b"], ["a", "b"]);
  account.silent();
  setAddonEnabled(url("b"), false);
  await settled();
  account.silent();
  setAddonEnabled(url("of-stremio"), false);
  await settled();
  await otherDevice("a");
  account.sent.length = 0;
  assert.deepEqual(await shown(), ["a"]);
  await settled();
  assert.deepEqual(account.sent, []);
  await otherDevice("a", "b");
  await shown();
  await settled();
  assert.deepEqual(account.ids(), ["a", "b"], "it was forgotten with the answer");
});

test("an add-on whose switch waits is not taken for one that never reached the account", async () => {
  const account = nuvio(["a", "b"], ["a"]);
  account.silent();
  setAddonEnabled(url("b"), false);
  await settled();
  account.silent();
  await assert.rejects(uninstallAddon("b", url("b")));
  await settled();
  await uninstallAddon("b", url("b"));
  assert.deepEqual(account.ids(), ["a"]);
});

/** Another address of the same add-on, as its configure page gives it. */
const again = (id: string, how: string) =>
  url(id).replace("/manifest.json", `/${how}/manifest.json`);

test("a new configuration takes the place of the old one in the account", async () => {
  const account = nuvio(["a", "b", "c"], ["a", "b", "c"]);
  await installFromUrl(url("b"));
  await installFromUrl(again("b", "two"), { replaceUrl: url("b") });
  assert.deepEqual(account.urls(), [url("a"), again("b", "two"), url("c")]);

  account.silent();
  await installFromUrl(again("b", "three"), { replaceUrl: again("b", "two") });
  account.silent();
  await installFromUrl(again("b", "four"), { replaceUrl: again("b", "three") });
  assert.deepEqual(await shown(), ["a", "b", "c"]);
  await settled();
  assert.deepEqual(account.urls(), [url("a"), again("b", "four"), url("c")]);

  account.silent();
  await installFromUrl(again("b", "five"), { replaceUrl: again("b", "four") });
  account.silent();
  await installFromUrl(again("b", "four"), { replaceUrl: again("b", "five") });
  await shown();
  await settled();
  assert.deepEqual(account.urls(), [url("a"), again("b", "four"), url("c")], "back to the first");
});

test("a second add-on of the same maker stays beside the first", async () => {
  const account = nuvio(["a", "b"], ["a", "b"]);
  await installFromUrl(url("b"));
  await installFromUrl(again("b", "two"), { newInstance: true });
  assert.deepEqual(account.urls(), [url("a"), url("b"), again("b", "two")]);
});

test("a new configuration that waits is removed together with the old one", async () => {
  const account = nuvio(["a", "b"], ["a", "b"]);
  await installFromUrl(url("b"));
  account.silent();
  await installFromUrl(again("b", "two"), { replaceUrl: url("b") });
  await uninstallAddon("b", again("b", "two"));
  assert.deepEqual(account.urls(), [url("a")]);
});

test("a configuration that the account has already leaves only itself there", async () => {
  const account = nuvio(["a", "b"], ["a", "b"]);
  await installFromUrl(url("b"));
  await installFromUrl(again("b", "two"), { newInstance: true });
  await installFromUrl(again("b", "two"), { replaceUrl: url("b") });
  assert.deepEqual(account.urls(), [url("a"), again("b", "two")]);
});
