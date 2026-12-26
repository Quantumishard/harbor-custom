import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";
import { openWithNuvio, said } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";

const { AnilistAvatarSync } = await import("@/components/anilist/anilist-avatar-sync");
const { MalAvatarSync } = await import("@/components/mal/mal-avatar-sync");
const anilist = await import("@/lib/anilist/session");
const mal = await import("@/lib/mal/session");
const simkl = await import("@/lib/simkl/session");
const trakt = await import("@/lib/trakt/session");
const { loadNuvioState, saveNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { pullNuvioProfiles } = await import("@/lib/nuvio/nuvio-profiles");
const { ProfilePickerModal } = await import("@/components/profile-picker/picker-modal");
const { useProfiles } = await import("@/lib/profiles");
const { AnilistPanel } = await import("@/views/settings/anilist-panel");
const { MalPanel } = await import("@/views/settings/mal-panel");
const { SimklPanel } = await import("@/views/settings/simkl-panel");
const { TraktPanel } = await import("@/views/settings/trakt-panel");

const HOUR = 3_600_000;
const signIn = { accessToken: "made-up", refreshToken: "made-up", createdAt: Date.now() };
const until = { expiresAt: Date.now() + HOUR, expiresIn: HOUR };
const SERVICES = {
  AniList: {
    Page: AnilistPanel,
    wish: "Use my AniList avatar as my Harbor avatar",
    signIn: () => anilist.setSession({ ...signIn, ...until, userId: 1, userName: "one" }),
  },
  MyAnimeList: {
    Page: MalPanel,
    wish: "Use MyAnimeList avatar",
    signIn: () => mal.setSession({ ...signIn, ...until, userName: "one" }),
  },
  Simkl: {
    Page: SimklPanel,
    wish: "Use my Simkl avatar as my Harbor avatar",
    signIn: () => simkl.setSession({ ...signIn, username: "one" }),
  },
  Trakt: {
    Page: TraktPanel,
    wish: "Use my Trakt avatar as my Harbor avatar",
    signIn: () => trakt.setSession({ ...signIn, ...until, username: "one" }),
  },
};
type Service = (typeof SERVICES)[keyof typeof SERVICES];

/** What each service says about its account, whose picture is `picture`. */
const ANSWERS: Record<string, (picture: string) => unknown> = {
  "graphql.anilist.co": (large) => ({
    data: { Viewer: { id: 1, name: "one", avatar: { large, medium: null }, siteUrl: "" } },
  }),
  "api.myanimelist.net": (picture) => ({ id: 1, name: "one", picture }),
  "api.simkl.com": (avatar) => ({ user: { name: "one", avatar } }),
  "api.trakt.tv": (full) => ({ username: "one", images: { avatar: { full } } }),
};
const OWN = { 1: "https://photos.test/one.png", 2: "https://photos.test/two.png" };
const PHONE = "https://photos.test/from-the-phone.png";
const FIRST = "https://service.test/first.png";
const SECOND = "https://service.test/second.png";

function Editor() {
  const { openPicker } = useProfiles();
  return (
    <>
      <button onClick={() => openPicker({ kind: "edit", profileId: "1" })}>Edit One</button>
      <ProfilePickerModal />
    </>
  );
}

/** One and Two have photos of their own. One is signed in to a service, and has its page open. */
async function onPage({ Page, wish, signIn }: Service, isOpen = true) {
  const account = { picture: FIRST };
  const Settings = () => isOpen && <Page />;
  const view = await openWithNuvio(
    <>
      <AnilistAvatarSync />
      <MalAvatarSync />
      <Settings />
      <Editor />
    </>,
    () => {
      const family = nuvioFamily();
      for (const place of [1, 2] as const) family.about(place).avatar_url = OWN[place];
      for (const { setSession } of [anilist, mal, simkl, trakt]) setSession(null);
      signIn();
      const others = globalThis.fetch;
      globalThis.fetch = (async (input: string, init?: RequestInit) => {
        // Outside of the app, some of them are asked through the address of the page.
        const host = Object.keys(ANSWERS).find((name) => String(input).includes(name));
        return host ? Response.json(ANSWERS[host](account.picture)) : others(input, init);
      }) as typeof fetch;
      return family;
    },
  );
  await act(pullNuvioProfiles);
  await settle(2_000);
  const button = () =>
    [...document.querySelectorAll('[role="switch"]')].find((b) => b.textContent?.includes(wish));
  return {
    ...view,
    account,
    press: () => click(new RegExp(wish)),
    isOn: () => button()?.getAttribute("aria-checked"),
    /** Harbor is opened again, by whoever has this place. */
    async openAs(place: number) {
      isOpen = true;
      saveNuvioState({ ...loadNuvioState(), activeProfileIndex: place });
      await view.restart();
      await settle(2_000);
    },
  };
}

for (const [name, service] of Object.entries(SERVICES)) {
  test(`${name}: only who wants its picture gets it`, async () => {
    const { family, press, isOn, openAs, unmount } = await onPage(service);
    try {
      assert.equal(isOn(), "false");
      await press();
      assert.deepEqual([family.about(1).avatar_url, isOn()], [FIRST, "true"]);
      await openAs(2);
      assert.deepEqual([family.about(2).avatar_url, isOn()], [OWN[2], "false"]);
    } finally {
      await unmount();
    }
  });

  test(`${name}: a new picture there is the new one here`, async () => {
    const { family, account, press, isOn, openAs, unmount } = await onPage(service);
    try {
      await press();
      account.picture = SECOND;
      await openAs(1);
      assert.deepEqual([family.about(1).avatar_url, isOn()], [SECOND, "true"]);
    } finally {
      await unmount();
    }
  });

  test(`${name}: a new picture that could not be saved is tried once, without a word`, async (t) => {
    for (const kind of ["error", "warn"] as const) t.mock.method(console, kind, () => {});
    const { family, account, press, isOn, openAs, unmount } = await onPage(service);
    try {
      await press();
      account.picture = SECOND;
      family.answers = (_, command) => command !== "sync_push_profiles";
      family.asked.length = 0;
      await openAs(1);
      const tries = family.asked.filter((command) => command === "sync_push_profiles").length;
      assert.deepEqual([tries, said(), isOn()], [1, null, "true"]);
    } finally {
      await unmount();
    }
  });

  test(`${name}: a photo chosen on the phone stays when the service has a new one`, async () => {
    const { family, account, press, openAs, unmount } = await onPage(service);
    try {
      await press();
      family.about(1).avatar_url = PHONE;
      account.picture = SECOND;
      await openAs(1);
      assert.equal(family.about(1).avatar_url, PHONE);
    } finally {
      await unmount();
    }
  });

  test(`${name}: switched on and off again, one's own photo is back`, async () => {
    const { family, press, isOn, unmount } = await onPage(service);
    try {
      await press();
      await press();
      assert.deepEqual([family.about(1).avatar_url, isOn()], [OWN[1], "false"]);
    } finally {
      await unmount();
    }
  });
}

test("exchanging the primary profile cannot hand its former photo to the new primary", async () => {
  const { family, press, openAs, unmount } = await onPage(SERVICES.AniList);
  try {
    await press();
    family.about(2).avatar_url = FIRST;
    await act(pullNuvioProfiles);
    family.exchange();
    await act(pullNuvioProfiles);
    await openAs(1);
    await press();
    assert.equal(family.about(1).avatar_url, null);
  } finally {
    await unmount();
  }
});

test("Trakt: nobody gets the new picture of an account without a name", async () => {
  // Its name was not to be had when somebody signed in, so this can be anybody's.
  const signInWithoutName = () => trakt.setSession({ ...signIn, ...until, username: null });
  const nameless = { ...SERVICES.Trakt, signIn: signInWithoutName };
  const { family, account, press, openAs, unmount } = await onPage(nameless);
  try {
    await press();
    account.picture = SECOND;
    await openAs(1);
    assert.equal(family.about(1).avatar_url, FIRST);
  } finally {
    await unmount();
  }
});

for (const name of ["MyAnimeList", "Simkl", "Trakt"] as const)
  test(`${name} is disconnected: one's own photo is back`, async () => {
    const { family, press, unmount } = await onPage(SERVICES[name]);
    try {
      await press();
      await click("Disconnect");
      const window = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')];
      await act(() => window.find((button) => button.textContent === "Disconnect")!.click());
      await settle(500);
      assert.equal(family.about(1).avatar_url, OWN[1]);
    } finally {
      await unmount();
    }
  });

for (const name of ["AniList", "Simkl", "Trakt"] as const)
  test(`${name}: a picture chosen in the profile's window is followed as well`, async () => {
    const { family, account, openAs, unmount } = await onPage(SERVICES[name], false);
    try {
      await click("Edit One");
      await settle(500);
      await click(`Use ${name} avatar`);
      await click("Save changes");
      assert.equal(family.about(1).avatar_url, FIRST);
      account.picture = SECOND;
      await openAs(1);
      assert.equal(family.about(1).avatar_url, SECOND);
    } finally {
      await unmount();
    }
  });
