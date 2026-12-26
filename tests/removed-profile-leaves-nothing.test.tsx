import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

type Profiles = {
  deleteProfile: (id: string) => void;
  selectProfile: (id: string) => void;
  updateProfile: (id: string, change: { name: string }) => void;
};

const [FIRST, SECOND] = ["p_mb1x2c3d_k3j4h5", "p_mb7y8z9a_a1b2c3"];

/** Harbor with two profiles, the first one its own, and `open` the one that is in use. */
async function withTwoProfiles(
  open: string,
  run: (page: {
    window: Window;
    secrets: Map<string, string>;
    profiles: () => Profiles;
    act: (work: () => void) => Promise<void>;
  }) => Promise<void>,
) {
  await withDomPage(async ({ window, render, act }) => {
    const g = globalThis as Record<string, unknown>;
    const before = { localStorage: g.localStorage, CustomEvent: g.CustomEvent };
    const secrets = new Map<string, string>();
    Object.assign(g, { localStorage: window.localStorage, CustomEvent: window.CustomEvent });
    try {
      const profile = { avatar: null, color: "#fff", passwordHash: null, createdAt: 1, kid: null };
      window.localStorage.setItem(
        "harbor.profiles.v1",
        JSON.stringify({
          activeId: open,
          profiles: [
            { ...profile, id: FIRST, name: "First", isPrimary: true },
            { ...profile, id: SECOND, name: "Second", isPrimary: false },
          ],
        }),
      );
      const durable = evaluateModule("src/lib/durable-store.ts", quietImports({}));
      const { ProfilesProvider, useProfiles } = evaluateModule(
        "src/lib/profiles.tsx",
        quietImports({
          "./active-profile-id": evaluateModule("src/lib/active-profile-id.ts", {
            "./durable-store": durable,
          }),
          "./durable-store": durable,
          "./nuvio/nuvio-client": { loadNuvioState: () => ({ profiles: [] }) },
          "./secret-store": {
            getAllSecrets: () => Object.fromEntries(secrets),
            setSecret: (key: string, value: string | null) =>
              value == null ? secrets.delete(key) : secrets.set(key, value),
            subscribeSecretsSettled: (run: () => void) => run(),
          },
          "./storage-recovery": {
            persistCritical: (key: string, value: string) =>
              window.localStorage.setItem(key, value),
          },
        }),
      );
      let now: Profiles;
      const Reader = () => {
        now = useProfiles();
        return null;
      };
      await render(
        <ProfilesProvider>
          <Reader />
        </ProfilesProvider>,
      );
      await run({ window, secrets, profiles: () => now, act });
    } finally {
      Object.assign(g, before);
    }
  });
}

test("everything that has the profile's id in its name goes with the profile", async () => {
  await withTwoProfiles(FIRST, async ({ window, secrets, profiles, act }) => {
    const names = (id: string) => [
      `harbor.search.recent.${id}`,
      `harbor.watchlist.v1.${id}.of.a-stremio-account`,
      `harbor.simkl.watched.v1.${id}`,
      `harbor.ratings.of.${id}.one-account`,
      `harbor.ebook.bookmarks.v1.${id}.a%20book`,
      `harbor.music.affinity.${id}.v1`,
      `harbor.games.custom.v1:${id}`,
      `harbor.games.wow.realms:${id}:retail:eu`,
      `harbor:minecraft-folder:${id}`,
    ];
    const everybodys = ["harbor.settings.shared", `harbor.search.recent.${SECOND}x`];
    const all = [...everybodys, ...names(FIRST), ...names(SECOND)];
    for (const name of all) window.localStorage.setItem(name, "[]");
    const secret = (id: string) => `harbor.settings.secrets.${id}`;
    for (const whose of [FIRST, SECOND, "shared"]) secrets.set(secret(whose), "a key");

    await act(() => profiles().deleteProfile(SECOND));
    const left = all.filter((name) => window.localStorage.getItem(name));
    assert.deepEqual(left, [...everybodys, ...names(FIRST)]);
    assert.deepEqual([...secrets.keys()], [secret(FIRST), secret("shared")]);
  });
});

test("Harbor hears once who is open now, also when the open profile was removed", async () => {
  await withTwoProfiles(SECOND, async ({ window, profiles, act }) => {
    const heard: unknown[] = [];
    window.addEventListener("harbor:active-profile-changed", (event) => {
      const stored = JSON.parse(window.localStorage.getItem("harbor.profiles.v1")!).activeId;
      heard.push([(event as CustomEvent).detail.id, stored]);
    });
    await act(() => profiles().selectProfile(FIRST));
    await act(() => profiles().selectProfile(SECOND));
    assert.deepEqual(heard.splice(0), [
      [FIRST, FIRST],
      [SECOND, SECOND],
    ]);
    await act(() => profiles().deleteProfile(SECOND));
    await act(() => profiles().updateProfile(FIRST, { name: "Alone" }));
    assert.deepEqual(heard, [[FIRST, FIRST]]);
  });
});
