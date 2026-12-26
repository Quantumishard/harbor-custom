import assert from "node:assert/strict";
import test from "node:test";
import { memo, useState, type Dispatch, type SetStateAction } from "react";
import { act } from "./helpers/picker-dom.tsx";
import { settle } from "./helpers/window-keys.tsx";
import { openHarbor, openWithNuvio, typeInto } from "./helpers/harbor-page.tsx";

const { useProfiles } = await import("@/lib/profiles");
const { setActiveNuvioProfile } = await import("@/lib/nuvio/nuvio-profiles");
const { useSessionState } = await import("@/lib/session-state");

let profiles!: ReturnType<typeof useProfiles>;
let show!: (page: boolean) => void;
let change!: Dispatch<SetStateAction<string>>;
let drawn = 0;

// Nothing above a page draws it again when somebody else takes over.
const Page = memo(function Page({ name }: { name: string }) {
  const [words, setWords] = useSessionState(name, "");
  change = setWords;
  drawn += 1;
  return <input value={words} onChange={(event) => setWords(event.target.value)} />;
});
function Pages({ name }: { name: string }) {
  const [shown, setShown] = useState(true);
  profiles = useProfiles();
  show = setShown;
  return shown && <Page name={name} />;
}

const field = () => document.querySelector("input")!;
const open = (id: string) => act(() => void profiles.selectProfile(id));

/** Harbor with a page that remembers what was typed, for two people. */
async function twoPeople(t: test.TestContext) {
  const view = await openHarbor(<Pages name={t.name} />, () => {
    const person = { color: "", avatar: null, passwordHash: null, hideContent: null, createdAt: 1 };
    const people = [
      { ...person, id: "one", name: "One", isPrimary: true },
      { ...person, id: "two", name: "Two", isPrimary: false },
    ];
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: people, activeId: "one" }),
    );
    localStorage.setItem("harbor.settings.shared", '{"profilePromptInterval":"never"}');
  });
  t.after(view.unmount);
}

test("what one person has typed on a page is not there for the next one", async (t) => {
  await twoPeople(t);
  await typeInto(field(), "cowboys");
  await open("two");
  assert.equal(field().value, "");
  await typeInto(field(), "robots");
  await open("one");
  assert.equal(field().value, "cowboys");
  await open("two");
  assert.equal(field().value, "robots");
});

test("nor when the page was closed meanwhile", async (t) => {
  await twoPeople(t);
  await typeInto(field(), "castles");
  await act(() => show(false));
  await open("two");
  await act(() => show(true));
  assert.equal(field().value, "");
  await act(() => show(false));
  await open("one");
  await act(() => show(true));
  assert.equal(field().value, "castles");
});

test("a page changes what it holds, and does not go on drawing for the same", async (t) => {
  await twoPeople(t);
  await typeInto(field(), "ships");
  await act(() => change((words) => `${words} and sails`));
  assert.equal(field().value, "ships and sails");
  const before = drawn;
  for (let times = 0; times < 5; times += 1) await act(() => change("ships and sails"));
  assert.ok(drawn - before <= 1, "React may look once more itself");
});

test("two profiles of one Nuvio account do not share it either", async (t) => {
  const { unmount } = await openWithNuvio(<Pages name={t.name} />);
  t.after(unmount);
  await typeInto(field(), "dragons");
  await act(() => setActiveNuvioProfile(2, { unlocked: true }));
  await settle();
  assert.equal(field().value, "");
});
