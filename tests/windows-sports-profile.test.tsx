import assert from "node:assert/strict";
import test from "node:test";
import type { StoreTheme } from "@/lib/theme-store";
import { act } from "./helpers/picker-dom.tsx";
import { keepsTheKeys, left, named, openWindow, press, settle } from "./helpers/window-keys.tsx";

const none = () => {};
globalThis.fetch = () => new Promise(() => {});

const { SettingsProvider } = await import("@/lib/settings");
const { ProfilesProvider } = await import("@/lib/profiles");
const { FavoritesProvider } = await import("@/lib/iptv/favorites");
const { SportsCustomizeModal } =
  await import("@/views/live/live-home/sports/sports-customize-modal");
const { TeamPicker } = await import("@/views/sports/team-picker");
const { ChannelPicker } = await import("@/views/multiview/channel-picker");
const { AddFriendsModal } = await import("@/views/profile/add-friends-modal");
const { CreateGroupModal } = await import("@/views/profile/create-group-modal");
const { InviteMemberModal } = await import("@/views/profile/invite-member-modal");
const { ShareModal } = await import("@/views/profile/share-modal");
const { SocialsEditor } = await import("@/views/profile/socials-editor");
const { CommunityDetail } =
  await import("@/views/settings/theme-panel/custom-themes-section/community-detail");

test("choosing the leagues keeps the keys and starts on the groups", () =>
  keepsTheKeys(
    (close) => <SportsCustomizeModal selected={[]} onSave={none} onClose={close} />,
    /All/,
  ));

test("choosing the teams keeps the keys and starts on the search", () =>
  keepsTheKeys(
    (close) => (
      <SettingsProvider>
        <TeamPicker leagueKeys={[]} onClose={close} />
      </SettingsProvider>
    ),
    "Search teams",
  ));

const source = (id: string) => ({ id, name: `List ${id}`, url: "" });
const channels = (close: () => void) => (
  <ProfilesProvider>
    <FavoritesProvider>
      <ChannelPicker
        slot={0}
        channels={[]}
        epg={null}
        sources={[source("a"), source("b")] as never}
        playlists={new Map()}
        loading={false}
        onPick={none}
        onClose={close}
      />
    </FavoritesProvider>
  </ProfilesProvider>
);

test("choosing a channel for a tile keeps the keys, and Back closes its list of playlists first", async () => {
  const view = await openWindow(channels);
  try {
    const box = document.querySelector('[role="dialog"]')!;
    assert.ok(box?.getAttribute("aria-label"));
    assert.equal(document.activeElement?.tagName, "INPUT");
    await press("ArrowUp");
    const list = [...box.querySelectorAll("button")].find(
      (b) => b.textContent === "All playlists",
    )!;
    await act(() => list.focus());
    await press("Enter");
    assert.match(named(), /^All playlists./);
    await press("ArrowDown");
    assert.match(named(), /^List a/);
    await press("Escape");
    assert.equal(view.times(), 0);
    assert.equal(document.activeElement === list, true);
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.opener, true);
  } finally {
    await view.unmount();
  }
});

test("adding a friend keeps the keys until Back closes it", () =>
  keepsTheKeys((close) => <AddFriendsModal onClose={close} />, /./));

test("a new group keeps the keys until Back closes it", () =>
  keepsTheKeys((close) => <CreateGroupModal onCreated={none} onClose={close} />, /./));

test("inviting a member keeps the keys until Back closes it", () =>
  keepsTheKeys(
    (close) => (
      <InviteMemberModal groupId="g" existingHandles={[]} onChanged={none} onClose={close} />
    ),
    /./,
  ));

test("the links of a profile keep the keys until Back closes them", () =>
  keepsTheKeys((close) => <SocialsEditor initial={[]} onSaved={none} onClose={close} />, /./));

test("sharing a profile keeps the keys and starts on what one shares, not on a button that sends", () =>
  keepsTheKeys(
    (close) => (
      <ShareModal
        target={{
          heading: "Share profile",
          linkLabel: "Link",
          url: "https://example.com/u/a",
          cardUrl: "https://example.com/u/a.png",
          text: "Look",
          name: "A",
        }}
        onClose={close}
      />
    ),
    "Link and social",
  ));

test("a theme of the community keeps the keys until Back closes it", async () => {
  const theme = { id: "t", name: "Tide", author: "A", swatch: [], screenshots: [] };
  const view = await openWindow((close) => (
    <CommunityDetail theme={theme as unknown as StoreTheme} onClose={close} />
  ));
  try {
    const box = document.querySelector('[role="dialog"]')!;
    assert.equal(box?.getAttribute("aria-label"), "Tide");
    assert.equal(named(), "Close");
    assert.ok(box.contains(document.activeElement));
    for (let i = 0; i < 9; i++) {
      await press("ArrowDown");
      assert.ok(box.contains(document.activeElement), `the keys are on "${named()}"`);
    }
    await press("Escape");
    await settle();
    assert.equal(view.times(), 1);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.opener, true);
  } finally {
    await view.unmount();
  }
});
