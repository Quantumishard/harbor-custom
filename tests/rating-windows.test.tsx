import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { rate, target, twoPeople } from "./helpers/rating-accounts.ts";
import { click, later, settle } from "./helpers/window-keys.tsx";

const { ContextMenuProvider } = await import("@/lib/context-menu");
const { RatingModal } = await import("@/components/ratings/rating-modal");
const { UserRatings } = await import("@/views/ratings/user-ratings");
const { useRatingsImport } = await import("@/views/ratings/import/use-ratings-import");
const { useView } = await import("@/lib/view");
const { listImports } = await import("@/lib/ratings/import/receipts");
const { useRating } = await import("@/lib/ratings/store");
const { matchRatings } = await import("@/lib/ratings/import/bulk");

const twice = <T,>(value: T) => [value, value];
const field = () => document.querySelector("textarea");

async function press(button: Element | null | undefined) {
  await act(() => (button as HTMLButtonElement).click());
  await settle();
}

async function write(text: string) {
  const { set } = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!;
  await act(() => {
    set!.call(field(), text);
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const WINDOWS = {
  "the window of a title": {
    part: <RatingModal target={target} onClose={() => {}} />,
    edit: async () => {},
    save: () => press([...document.querySelectorAll('[role="dialog"] button')].at(-1)),
  },
  "the list of ratings": {
    part: (
      <ContextMenuProvider>
        <UserRatings handle="anna" isOwner onClose={() => {}} />
      </ContextMenuProvider>
    ),
    edit: () => press(document.querySelector('[role="img"] ~ button')),
    save: () => press(field()!.nextElementSibling!.querySelector("button")),
  },
};

for (const [name, { part, edit, save }] of Object.entries(WINDOWS)) {
  /**
   * Anna has rated a title with this `review`, and written another one on another PC since. That one
   * `arrives` while the window is open, or this PC does not know it.
   */
  const opened = async (t: TestContext, review: string, arrives = false) => {
    let home!: ReturnType<typeof twoPeople>;
    const page = await openHarbor(part, () => {
      home = twoPeople();
      const old = { review, spoiler: !!review };
      home.keep("anna", { ...target, score: 6, ...old });
      void rate(target, 6, old);
    });
    t.after(page.unmount);
    await edit();
    assert.equal(field()?.value ?? "", review);
    home.keep("anna", { ...target, score: 6, review: "From the other PC." });
    if (arrives) await act(() => matchRatings().then(() => {}));
    return () => [home.account("anna"), home.here()];
  };

  for (const [review, arrives, known] of [
    ["Too long.", false, "an old one is known here"],
    ["", false, "none is known here"],
    ["Too long.", true, "it arrives in the meantime"],
  ] as const)
    test(`${name}: a new score leaves the review alone, ${known}`, async (t) => {
      const both = await opened(t, review, arrives);
      await click("8 / 10");
      await save();
      assert.deepEqual(both(), twice([8, "From the other PC.", false]));
    });

  test(`${name}: a new review is saved`, async (t) => {
    const both = await opened(t, "Too long.");
    await write("Better the second time.");
    await save();
    assert.deepEqual(both(), twice([6, "Better the second time.", true]));
  });
}

test("the window of a title: without a Harbor account it leads to where one signs in", async (t) => {
  let shown: unknown;
  function Settings() {
    const { view, settingsSectionRequest: asked } = useView();
    shown = view === "settings" && [asked?.section, asked?.tab];
    return null;
  }
  const page = await openHarbor(
    <>
      <RatingModal target={target} onClose={() => {}} />
      <Settings />
    </>,
  );
  t.after(page.unmount);
  await click("Open account settings");
  assert.deepEqual(shown, ["account", "harbor"]);
});

test("the window of a title: the spoiler mark alone is saved", async (t) => {
  let home!: ReturnType<typeof twoPeople>;
  const { part, save } = WINDOWS["the window of a title"];
  const page = await openHarbor(part, () => {
    home = twoPeople();
    void rate(target, 6, { review: "Too long." });
  });
  t.after(page.unmount);
  await press(document.querySelector('[role="dialog"] [aria-pressed]'));
  await save();
  assert.deepEqual([home.account("anna"), home.here()], twice([6, "Too long.", true]));
});

test("the score on a page is that of the person who is open", async (t) => {
  let home!: ReturnType<typeof twoPeople>;
  const Score = () => <i>{useRating(target.itemKey)?.score}</i>;
  const page = await openHarbor(<Score />, () => {
    home = twoPeople();
  });
  t.after(page.unmount);
  const shown = () => document.querySelector("i")!.textContent;
  await act(() => rate(target, 8));
  assert.equal(shown(), "8");
  await act(() => home.open("ben"));
  assert.equal(shown(), "");
  await act(() => home.open("anna"));
  assert.equal(shown(), "8");
});

/** Anna brings in one title from elsewhere. While it is being `held`, the import waits for `go`. */
async function importing(t: TestContext, held?: "read" | "looked up" | "sent") {
  let home!: ReturnType<typeof twoPeople>;
  let run!: ReturnType<typeof useRatingsImport>;
  let go = () => {};
  const wait = new Promise<void>((done) => (go = done));
  const Import = () => {
    run = useRatingsImport();
    return null;
  };
  const page = await openHarbor(<Import />, () => {
    home = twoPeople();
  });
  t.after(page.unmount);
  if (held === "looked up") home.state.search = wait;
  if (held === "sent") home.state.late = wait;
  const source = {
    id: "mal" as const,
    label: "MyAnimeList",
    kind: "file" as const,
    available: () => true,
    fetchRatings: async () => {
      if (held === "read") await wait;
      return [{ title: "One", mediaType: "anime" as const, score: 5, ids: { mal: 5 } }];
    },
  };
  await act(() => run.start(source, {}));
  await later(1);
  return { home, go, status: () => run.status };
}

for (const [held, sent] of [
  ["read", []],
  ["looked up", []],
  ["sent", ["anna mal:5 5"]],
] as const)
  test(`an import ends when somebody else is opened while its titles are ${held}`, async (t) => {
    const { home, go, status } = await importing(t, held);
    assert.equal(status(), "running");
    await act(() => home.open("ben"));
    await act(() => go());
    await later(10);
    assert.deepEqual([status(), home.state.sent], ["cancelled", sent]);
  });

test("an import says who made it", async (t) => {
  const { home, status } = await importing(t);
  assert.deepEqual([status(), home.state.sent], ["done", ["anna mal:5 5"]]);
  assert.deepEqual(
    listImports().map((r) => r.by),
    ["anna"],
  );
});
