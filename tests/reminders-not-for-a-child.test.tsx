import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

const { useProfiles } = await import("@/lib/profiles");
const { RemindersRunner } = await import("@/lib/reminders-runner");
const { setReminder } = await import("@/lib/reminders");

const HOUR = 60 * 60 * 1000;
const videos = [200, 1].map((hoursAgo, at) => ({
  id: `tt77:1:${at + 1}`,
  season: 1,
  episode: at + 1,
  released: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
}));
let answers = Promise.resolve();
globalThis.fetch = async (address) => {
  if (!String(address).includes("/meta/series/")) throw new TypeError("Failed to fetch");
  await answers;
  return Response.json({ meta: { type: "series", name: "Late nights", videos } });
};

/** What Harbor says within a minute. A message goes away by itself. */
async function told() {
  for (let second = 0; second < 60; second += 1) {
    await later(1);
    const text = document.querySelector('[role="status"]')?.textContent;
    if (text) return text;
  }
  return null;
}

let series = 77;

/** Anna, who follows a series, and her child. `first` uses Harbor when it opens. */
async function home(t: TestContext, first: "anna" | "child") {
  let profiles!: ReturnType<typeof useProfiles>;
  function House() {
    profiles = useProfiles();
    return <RemindersRunner />;
  }
  const { unmount } = await openHarbor(<House />, () => {
    const person = { avatar: null, color: "#888888", createdAt: 1, passwordHash: null };
    const kid = { age: 7, curfewMinutes: null, parentPinHash: null };
    const people = [
      { ...person, id: "anna", name: "Anna", isPrimary: true, kid: null },
      { ...person, id: "child", name: "Ben", isPrimary: false, kid },
    ];
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: people, activeId: first }),
    );
    localStorage.setItem("harbor.settings", JSON.stringify({ profilePromptInterval: "never" }));
  });
  t.after(unmount);
  series += 1; // The episodes of one are asked for once.
  setReminder({
    id: `tt${series}`,
    name: "Late nights",
    type: "series",
    episodes: true,
    seasons: true,
    tone: "silent",
    lastNotifiedAt: 0,
    createdAt: Date.now() - 100 * HOUR,
    seenKeys: ["1x1"],
  });
  assert.equal(profiles.activeProfile?.id, first);
  return (who: "anna" | "child") => act(() => void profiles.selectProfile(who));
}

test("a grown-up's reminder waits until no child uses Harbor", async (t) => {
  const opens = await home(t, "child");
  assert.equal(await told(), null);
  await opens("anna");
  assert.match((await told()) ?? "", /Late nights/);
});

test("so does one whose episodes come after the child has opened Harbor", async (t) => {
  let come = () => {};
  answers = new Promise((done) => (come = done));
  const opens = await home(t, "anna");
  await later(30);
  await opens("child");
  come();
  await settle();
  assert.equal(await told(), null);
  await opens("anna");
  assert.match((await told()) ?? "", /Late nights/);
});
