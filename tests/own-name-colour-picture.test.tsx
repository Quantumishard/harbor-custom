import assert from "node:assert/strict";
import test from "node:test";
import { useEffect, type ReactNode } from "react";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";
import { openHarbor, openWithNuvio, pickPhoto, typeInto } from "./helpers/harbor-page.tsx";

const { AnilistAvatarSync } = await import("@/components/anilist/anilist-avatar-sync");
const { HarborAvatarSync } = await import("@/components/harbor-avatar-sync");
const { useServiceAvatar } = await import("@/lib/account/service-avatar");
const { useAnilist } = await import("@/lib/anilist/provider");
const { setSession } = await import("@/lib/anilist/session");
const { ProfileIdentitySync } = await import("@/lib/profile-identity-sync");
const { useProfiles } = await import("@/lib/profiles");
const { useSettings } = await import("@/lib/settings");
const { loadNuvioState, saveNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { reloadSession } = await import("@/lib/theme-auth");
const { useTogether } = await import("@/lib/together/provider");
const { useSelfIdentity } = await import("@/lib/together/use-self-identity");
const { AccountMenu } = await import("@/chrome/account-menu/account-menu");
const { TogetherPopover } = await import("@/components/together-modal");
const { ProfileMedia } = await import("@/views/profile/profile-media");
const { useSelfAvatar } = await import("@/views/profile/use-self-avatar");
const { IdentityTab } = await import("@/views/settings/account/identity-tab");
const { SettingsSidebar } = await import("@/views/settings/settings-sidebar");

const OWN = "https://photos.test/one.png";
const FIRST = "https://service.test/first.png";
const SECOND = "https://service.test/second.png";
const [RED, BLUE, GREEN] = ["#aa0000", "#0000aa", "#00aa00"];

type Now = {
  profiles: ReturnType<typeof useProfiles>;
  anilist: ReturnType<typeof useServiceAvatar>;
};

/** One, who has a photo, and Two, who has none. They use Harbor without a Nuvio account. */
async function twoPeople(
  open: "one" | "two",
  page?: ReactNode,
  one: { name?: string; color?: string; avatar?: string | null } = {},
  two: { avatar?: string | null } = {},
) {
  const photos: string[] = [];
  const account = { picture: FIRST };
  let now!: Now;
  function Watched() {
    const { userName, avatar } = useAnilist();
    now = { profiles: useProfiles(), anilist: useServiceAvatar("anilist", userName, avatar) };
    return null;
  }
  const part = (
    <>
      <AnilistAvatarSync />
      <HarborAvatarSync />
      <Watched />
      {page}
    </>
  );
  const view = await openHarbor(part, () => {
    const profile = { passwordHash: null, hideContent: null, createdAt: 1 };
    const profiles = [
      { ...profile, id: "one", name: "One", color: RED, avatar: OWN, isPrimary: true, ...one },
      { ...profile, id: "two", name: "Two", color: BLUE, avatar: null, isPrimary: false, ...two },
    ];
    localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: open }));
    // A picture stands in the settings that the profiles share. An older Harbor may have left the
    // one of whoever was here last.
    const harborAvatar = profiles[0].avatar ?? profiles[1].avatar;
    const settings = { harborAvatar, profilePromptInterval: "never" };
    for (const name of ["harbor.settings", "harbor.settings.shared"])
      localStorage.setItem(name, JSON.stringify(settings));
    const session = { token: "made-up", user: { id: open, username: open } };
    localStorage.setItem(`harbor.theme-session.${open}`, JSON.stringify(session));
    reloadSession(true);
    const until = { createdAt: Date.now(), expiresAt: Date.now() + 3_600_000 };
    setSession({ accessToken: "made-up", ...until, userId: 1, userName: "one" });
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      if (String(input).includes("graphql.anilist.co")) {
        const avatar = { large: account.picture, medium: null };
        return Response.json({ data: { Viewer: { id: 1, name: "one", avatar, siteUrl: "" } } });
      }
      if (!String(input).endsWith("/social/profile/avatar"))
        return new Response("", { status: 503 });
      photos.push(await ((init!.body as FormData).get("avatar") as Blob).text());
      return Response.json({ avatarUrl: "https://harbor.test/1.webp" });
    }) as typeof fetch;
  });
  await settle(500);
  const pictures = () => now.profiles.profiles.map((p) => p.avatar);
  return { ...view, photos, account, pictures, now: () => now };
}

for (const [open, sent] of [
  ["one", ["small"]],
  ["two", []],
] as const)
  test(`the Harbor account of ${open} gets a picture of ${open}, or none`, async () => {
    const { photos, unmount } = await twoPeople(open);
    try {
      assert.deepEqual(photos, sent);
    } finally {
      await unmount();
    }
  });

test("only who wants the picture of AniList gets it, and its new one later", async () => {
  const { pictures, account, restart, now, unmount } = await twoPeople("two");
  try {
    assert.deepEqual([pictures(), now().anilist.worn], [[OWN, null], false]);
    await act(() => now().anilist.wear(true));
    assert.deepEqual([pictures(), now().anilist.worn], [[OWN, FIRST], true]);

    account.picture = SECOND;
    await act(() => now().profiles.selectProfile("one"));
    await restart();
    await settle(500);
    assert.deepEqual([pictures(), now().anilist.worn], [[OWN, FIRST], false]);
    await act(() => now().profiles.selectProfile("two"));
    await settle(500);
    assert.deepEqual(pictures(), [OWN, SECOND]);
  } finally {
    await unmount();
  }
});

test("the photo of the second person does not become the first one's at the next start", async () => {
  const summary = { handle: "two", alias: "Two" } as never;
  for (const [name, page] of [
    ["the menu of Settings", PAGES["the menu of Settings"]],
    ["Your profile", <IdentityTab />],
    ["the public profile", <ProfileMedia summary={summary} onSaved={() => {}} />],
  ] as const) {
    const { pictures, restart, unmount } = await twoPeople("two", page, { avatar: null });
    try {
      await pickPhoto();
      if (name === "the public profile") await click("Save photo");
      assert.match(pictures()[1] ?? "", /^(data|https):/, name);
      await restart();
      assert.equal(pictures()[0], null, name);
    } finally {
      await unmount();
    }
  }
});

test("a picture left in the settings by an older Harbor goes to nobody else", async () => {
  const { pictures, unmount } = await twoPeople("one", null, { avatar: null }, { avatar: SECOND });
  try {
    assert.deepEqual(pictures(), [null, SECOND]);
  } finally {
    await unmount();
  }
});

test("everybody keeps their own colour at the next start", async () => {
  const { restart, now, unmount } = await twoPeople("two", <ProfileIdentitySync />);
  const colors = () => now().profiles.profiles.map((p) => p.color);
  try {
    await restart();
    assert.deepEqual(colors(), [RED, BLUE]);
    await act(() => now().profiles.updateProfile("two", { color: GREEN }));
    await restart();
    assert.deepEqual(colors(), [RED, GREEN]);
    await act(() => now().profiles.selectProfile("one"));
    await act(() => now().profiles.updateProfile("one", { color: BLUE }));
    await restart();
    assert.deepEqual(colors(), [BLUE, GREEN]);
  } finally {
    await unmount();
  }
});

test("a first person without a colour gets the one in the settings", async () => {
  const { restart, now, unmount } = await twoPeople("one", null, { color: "" });
  try {
    localStorage.setItem("harbor.settings", JSON.stringify({ harborColor: GREEN }));
    await restart();
    assert.deepEqual(
      now().profiles.profiles.map((p) => p.color),
      [GREEN, BLUE],
    );
  } finally {
    await unmount();
  }
});

test("a first person without a colour does not get the one of somebody else", async () => {
  const { restart, now, unmount } = await twoPeople("two", <ProfileIdentitySync />);
  try {
    await restart();
    // Another device can send a profile without one.
    await act(() => now().profiles.updateProfile("one", { color: "" }));
    await restart();
    assert.notEqual(now().profiles.profiles[0].color, BLUE);
  } finally {
    await unmount();
  }
});

test("everybody keeps their own name at the next start", async () => {
  // Who gave no name is a guest with a number.
  for (const name of ["One", "Guest 1234"]) {
    const { restart, now, unmount } = await twoPeople("two", <ProfileIdentitySync />, { name });
    const names = () => now().profiles.profiles.map((p) => p.name);
    try {
      // The same people have a Nuvio account as well, with the same names.
      saveNuvioState({
        ...loadNuvioState(),
        profiles: ["One", "Two"].map((name, i) => ({
          id: `p${i}`,
          user_id: "u",
          profile_index: i + 1,
          name,
        })),
      });
      for (const open of ["two", "one", "two"]) {
        await act(() => now().profiles.selectProfile(open));
        await restart();
        assert.deepEqual(names(), [name, "Two"], open);
      }
    } finally {
      await unmount();
    }
  }
});

test("who has no name yet becomes a guest, not the one who was here last", async () => {
  const { restart, now, unmount } = await twoPeople("two", <ProfileIdentitySync />);
  try {
    await act(() => now().profiles.updateProfile("one", { name: "Me" }));
    await restart();
    assert.match(now().profiles.profiles[0].name, /^Guest \d+$/);
  } finally {
    await unmount();
  }
});

/** The window in which somebody starts a watch party. */
function Party() {
  const { update } = useSettings();
  const { displayName } = useTogether();
  useEffect(() => update({ togetherRelayUrl: "wss://relay.test" }), [update]);
  return (
    <>
      <ProfileIdentitySync />
      <TogetherPopover />
      <output>{displayName}</output>
    </>
  );
}

async function joinAs(name: string) {
  const field = document.querySelector<HTMLInputElement>('input[maxlength="32"]')!;
  await typeInto(field, name);
  await act(() => field.dispatchEvent(new Event("focusout", { bubbles: true })));
  await settle();
  assert.equal(document.querySelector("output")!.textContent, name.trim());
}

for (const open of ["one", "two"])
  test(`the name that ${open} types for a watch party counts for the party only`, async () => {
    const { now, unmount } = await twoPeople(open, <Party />);
    try {
      await joinAs(" Robin ");
      assert.deepEqual(
        now().profiles.profiles.map((p) => p.name),
        ["One", "Two"],
      );
    } finally {
      await unmount();
    }
  });

test("for a child and with Nuvio such a name counts for the party only", async () => {
  const { now, unmount } = await twoPeople("two", <Party />);
  const kid = { age: 7, curfewMinutes: null, parentPinHash: null };
  await act(() => now().profiles.updateProfile("two", { kid }));
  await joinAs("Robin");
  assert.equal(now().profiles.activeProfile?.name, "Two");
  await unmount();

  const { family, unmount: leave } = await openWithNuvio(<Party />);
  await joinAs("Robin");
  assert.deepEqual(family.names, { 1: "One", 2: "Two" });
  await leave();
});

const words = new Proxy({}, { get: () => ({ label: "", sub: "" }) }) as never;
test("everybody is seen in their own colour, a child too", async () => {
  function Seen() {
    const { color } = useSelfIdentity();
    return <i data-color={color} />;
  }
  for (const kid of [null, { age: 7, curfewMinutes: null, parentPinHash: null }]) {
    const { now, unmount } = await twoPeople("one", <Seen />);
    const seen = () => document.querySelector<HTMLElement>("[data-color]")!.dataset.color;
    try {
      assert.equal(seen(), RED);
      await act(() => now().profiles.updateProfile("two", { kid }));
      await act(() => now().profiles.selectProfile("two"));
      await settle();
      assert.equal(seen(), BLUE);
    } finally {
      await unmount();
    }
  }
});

const PAGES = {
  "the menu": <AccountMenu />,
  "the menu of Settings": (
    <SettingsSidebar active="account" activeTab={null} meta={words} onSelect={() => {}} />
  ),
  "Your profile": <IdentityTab />,
  "a party": <Self of={useSelfIdentity} />,
  "one's comments": <Self of={useSelfAvatar} />,
};
function Self({ of }: { of: () => { avatar?: string | null } }) {
  return <img src={of().avatar ?? undefined} />;
}

for (const [place, page] of Object.entries(PAGES))
  test(`${place} shows nobody with the picture of somebody else`, async () => {
    for (const open of ["one", "two"] as const) {
      const { unmount } = await twoPeople(open, page);
      const shown = [...document.images].some((img) => img.getAttribute("src") === OWN);
      await unmount();
      assert.equal(shown, open === "one", open);
    }
  });
