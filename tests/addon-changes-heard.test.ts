import assert from "node:assert/strict";
import test from "node:test";
import { hiccups, inNuvio, signedIn, url } from "./helpers/addon-accounts";

const { installAddon, installFromUrl, loadInstalled, subscribeInstalledAddons, uninstallAddon } =
  await import("../src/lib/addon-store.ts");

/** What Home, search and the other pages see at the moment they hear of a change. */
async function heard(account: { ids: () => string[] }, change: () => Promise<unknown>) {
  const seen: string[] = [];
  const details: unknown[] = [];
  let nuvio = false;
  const stop = subscribeInstalledAddons(() =>
    seen.push(`${account.ids()} | ${loadInstalled().map((a) => a.id)}`),
  );
  const keep = (e: Event) => details.push((e as CustomEvent).detail);
  window.addEventListener("harbor:addons-changed", keep);
  window.addEventListener("harbor:nuvio-addons-changed", () => (nuvio = true), { once: true });
  await change().catch(() => {});
  window.removeEventListener("harbor:addons-changed", keep);
  stop();
  return { seen, details, nuvio };
}

for (const [how, install] of Object.entries({
  "a button": () => installAddon("new", url("new")),
  "its address": () => installFromUrl(url("new")),
})) {
  test(`every page hears of an add-on that comes by ${how}`, async () => {
    assert.deepEqual(await heard(signedIn("a"), install), {
      seen: ["a,new | new"],
      details: [{ id: "new", installed: true }],
      nuvio: false,
    });
    const { seen, details, nuvio } = await heard(inNuvio(["a"], []), install);
    assert.ok(nuvio, "the pages that show Nuvio's list hear of it by their own event");
    assert.deepEqual(new Set(seen), new Set(["a,new | new"]));
    assert.deepEqual(details, [{ id: "new", installed: true }]);
  });
}

test("every page hears of an add-on that goes", async () => {
  const account = signedIn("a");
  await installFromUrl(url("new"));
  const { seen, details } = await heard(account, () => uninstallAddon("new", url("new")));
  assert.deepEqual(seen, ["a | "]);
  assert.deepEqual(details, [{ id: "new", installed: false }]);
});

test("nobody hears that an add-on is gone while the account has it", async () => {
  for (const enter of [() => signedIn("a", "new"), () => inNuvio(["a", "new"], [])]) {
    const account = enter();
    account.hiccup = hiccups["an answer 503"];
    const { details } = await heard(account, () => uninstallAddon("new", url("new")));
    assert.deepEqual(details, [{ id: "new", installed: undefined }]);
  }
});
