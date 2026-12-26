import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";

const { ContextMenuProvider } = await import("@/lib/context-menu");
const { OnboardingProvider } = await import("@/lib/onboarding");
const { openMyProfile } = await import("@/lib/social/open-my-profile");
const { requestOpenProfile } = await import("@/lib/social/open-profile");
const { applyAuthResult, reloadSession } = await import("@/lib/theme-auth");
const { useView } = await import("@/lib/view");
const { ProfileView } = await import("@/views/profile/profile");

const counts = { watched: 0, hoursWatched: 0, friends: 0, badges: 0 };
/** Who has a page on Harbor's server: a stranger called One, and Robin with an account. */
const PAGES: Record<string, object> = {
  one: { handle: "one", alias: "One from Oslo", description: "I collect stamps", counts },
  robin: { handle: "robin", alias: "Robin", description: "I like films", counts, isOwner: true },
};

const TO_ACCOUNT = "Sign in, or make an account";
let settingsOpen: unknown;
function Page() {
  const { profileHandle, view, settingsSectionRequest } = useView();
  settingsOpen =
    view === "settings"
      ? [settingsSectionRequest?.section, settingsSectionRequest?.tab]
      : undefined;
  return profileHandle && <ProfileView key={profileHandle} handle={profileHandle} />;
}

/** One, who uses Harbor with a Nuvio account and without one of Harbor. */
async function openAsOne(open: () => unknown) {
  const page = (
    <ContextMenuProvider>
      <OnboardingProvider>
        <Page />
      </OnboardingProvider>
    </ContextMenuProvider>
  );
  const asked: string[] = [];
  const { unmount } = await openWithNuvio(page, () => {
    const family = nuvioFamily();
    const others = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      const [, name, part] = /\/social\/u\/([^/?]+)(\/?)/.exec(String(input)) ?? [];
      if (!name) return others(input, init);
      if (!part) asked.push(name);
      const known = !part && PAGES[name];
      return known ? Response.json(known) : new Response("", { status: 404 });
    }) as typeof fetch;
    reloadSession(true);
    return family;
  });
  const go = async (step: () => unknown) => {
    await act(step);
    await settle();
  };
  await go(open);
  const words = () => document.body.textContent ?? "";
  const offers = (label: string) =>
    [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === label);
  return { go, words, offers, asked, unmount };
}

test("without a Harbor account, My profile never shows a stranger with the same name", async () => {
  const { go, words, offers, asked, unmount } = await openAsOne(() => openMyProfile());
  try {
    await go(() => window.dispatchEvent(new Event("focus")));
    assert.equal(words().includes("I collect stamps"), false);
    assert.equal(offers(TO_ACCOUNT), true);
    assert.deepEqual(asked, []);
  } finally {
    await unmount();
  }
});

test("My profile without an account offers one, and nothing that needs it", async () => {
  const { go, words, unmount } = await openAsOne(() => openMyProfile());
  try {
    assert.match(words(), /No Harbor account yet/);
    assert.doesNotMatch(
      words(),
      /Edit profile|Add background|Add status|No status|Could not load|Favorite|My lists|Comments|Friends|Groups/,
    );
    const button = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === TO_ACCOUNT,
    )!;
    await go(() => button.click());
    assert.deepEqual(settingsOpen, ["account", "harbor"]);
  } finally {
    await unmount();
  }
});

test("nor does it give away a name or a link that may be a stranger's", async () => {
  const { words, offers, unmount } = await openAsOne(() => openMyProfile());
  try {
    assert.deepEqual([words().includes("@"), offers("Share")], [false, false]);
  } finally {
    await unmount();
  }
});

test("the stranger's own page is theirs, whatever one's Nuvio profile is called", async () => {
  const { words, offers, unmount } = await openAsOne(() => requestOpenProfile("one"));
  try {
    assert.match(words(), /One from Oslo.*@one/);
    assert.deepEqual([offers("Edit profile"), offers("Add friend")], [false, true]);
  } finally {
    await unmount();
  }
});

const signIn = () =>
  applyAuthResult({ token: "made-up", user: { id: "r", username: "robin", handle: "robin" } });

test("who signs in to Harbor on My profile sees the page of that account", async () => {
  const { go, words, unmount } = await openAsOne(() => openMyProfile());
  try {
    await go(signIn);
    assert.match(words(), /@robin.*I like films/);
  } finally {
    await unmount();
  }
});

test("an open My profile without an account any more is not a stranger's either", async () => {
  const { go, words, offers, unmount } = await openAsOne(async () => {
    signIn();
    await openMyProfile();
  });
  try {
    assert.match(words(), /@robin.*I like films/);
    localStorage.removeItem("harbor.theme-session.nuvio");
    const detail = { provider: "nuvio" };
    await go(() =>
      window.dispatchEvent(new CustomEvent("harbor:account-provider-changed", { detail })),
    );
    assert.equal(words().includes("I collect stamps"), false);
    assert.equal(offers(TO_ACCOUNT), true);
  } finally {
    await unmount();
  }
});
