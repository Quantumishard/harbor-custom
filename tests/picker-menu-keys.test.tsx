import assert from "node:assert/strict";
import test from "node:test";
import { useState } from "react";
import type { FacetRowEntry } from "@/views/play-picker/facet-menu-row";
import { pass, stopPage } from "./helpers/flaky-service.ts";
import { act, FILM, renderElement, source } from "./helpers/picker-dom.tsx";

// The turning wheel draws on a canvas while it is loaded, and jsdom has none.
const { HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement } = window;
Object.assign(globalThis, { HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement });
window.HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {} })) as never;

const { useKeyboardNavigation } = await import("@/lib/keyboard-navigation");
const { ProfilesProvider } = await import("@/lib/profiles");
const { AddonMenu } = await import("@/views/play-picker/addon-menu");
const { FacetMenuRow } = await import("@/views/play-picker/facet-menu-row");
const { AutoExhaustedModal } = await import("@/views/play-picker/auto-exhausted-modal");
const { DebridDownModal } = await import("@/views/play-picker/debrid-down-modal");
const { P2pConfirmModal } = await import("@/views/play-picker/p2p-confirm-modal");
const { AutoPlayTransition } = await import("@/views/play-picker/auto-play-transition");

// jsdom has no layout: everything gets a place of its own, in the order of the page.
const own = Element.prototype;
own.getBoundingClientRect = function (this: Element) {
  const top = [...document.querySelectorAll("*")].indexOf(this) * 40;
  return { left: 10, top, width: 90, height: 30, right: 100, bottom: top + 30 } as DOMRect;
};
own.getClientRects = function (this: Element) {
  return [this.getBoundingClientRect()] as unknown as DOMRectList;
};
own.scrollIntoView = () => {};
document.hasFocus = () => true;
document.head.innerHTML = "<style>.hidden, .invisible { display: none }</style>";

stopPage(window);

let left = 0;

function Page({ children }: { children: React.ReactNode }) {
  useKeyboardNavigation({
    wrap: false,
    onBack: () => {
      left++;
      return true;
    },
  });
  return children;
}

const settle = () => act(() => pass(40));
const named = () => {
  const at = document.activeElement!;
  return at === document.body ? "" : (at.getAttribute("aria-label") ?? at.textContent);
};
async function press(key: string) {
  const at = document.activeElement ?? document.body;
  const event = new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true });
  await act(async () => {
    at.dispatchEvent(event);
    if (key === "Enter" && !event.defaultPrevented) (at as HTMLElement).click();
  });
  await settle();
}

async function show(page: React.ReactNode) {
  left = 0;
  return renderElement(<Page>{page}</Page>);
}

/** A window comes up in a page that is already there. */
let comeUp = () => {};
function Later({ children }: { children: React.ReactNode }) {
  const [up, setUp] = useState(false);
  comeUp = () => setUp(true);
  return up ? children : null;
}

const none = () => {};
const quality = {
  dim: { key: "resolution", label: "Resolution" } as FacetRowEntry["dim"],
  options: ["2160p", "1080p"].map((key) => ({ key, label: key, count: 1 })),
  total: 2,
  value: "all",
};
const list = (
  <>
    <AddonMenu
      value="all"
      onPick={none}
      options={[{ id: "one", name: "One", count: 2 }]}
      logos={new Map()}
      total={2}
    />
    <FacetMenuRow
      facets={[quality]}
      onFacet={none}
      filters={[]}
      activeFilterId={null}
      onSelectFilter={none}
      onNewFilter={none}
      onEditFilter={none}
      sourceSort="default"
      onSourceSort={none}
    />
  </>
);

for (const [name, what, first] of [
  ["All", "the add-on menu", "All sources"],
  ["Sort sources: Default order", "the order menu", "Default order"],
  ["Resolution filter: All", "a filter menu", "All"],
]) {
  test(`${what} takes the keys, and Escape closes it before it leaves the list`, async () => {
    const view = await show(list);
    try {
      const button = [...document.querySelectorAll<HTMLElement>("button")].find(
        (b) => (b.getAttribute("aria-label") ?? b.textContent) === name,
      );
      assert.ok(button, "the button is there");
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
      button.focus();
      await press("Enter");
      assert.equal(button.getAttribute("aria-expanded"), "true");
      assert.ok(named()?.startsWith(first), `the keys are on "${named()}"`);
      assert.ok(document.activeElement !== button);
      await press("ArrowDown");
      assert.ok(document.activeElement!.closest("[data-tv-focus-scope]"));
      await press("Escape");
      assert.equal(button.getAttribute("aria-expanded"), "false");
      assert.ok(document.activeElement === button, `the keys are on "${named()}"`);
      assert.equal(left, 0);
      await press("Escape");
      assert.equal(left, 1);
    } finally {
      await view.unmount();
    }
  });
}

test("Escape closes a menu that the mouse has opened, too", async () => {
  const view = await show(list);
  try {
    window.dispatchEvent(new Event("pointerdown"));
    const button = document.querySelector<HTMLElement>('[aria-label^="Sort sources"]')!;
    await act(async () => button.click());
    assert.ok(
      !document.activeElement!.closest("[data-tv-focus-scope]"),
      "the mouse needs no focus",
    );
    await press("Escape");
    assert.equal(button.getAttribute("aria-expanded"), "false");
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

test("while Harbor connects, Escape cancels and another Enter does nothing", async () => {
  let cancelled = 0;
  const view = await show(
    <ProfilesProvider>
      <AutoPlayTransition meta={FILM} resolving onCancel={() => cancelled++} />
    </ProfilesProvider>,
  );
  try {
    await press("Enter");
    assert.equal(cancelled, 0);
    await press("Escape");
    assert.equal(cancelled, 1);
    assert.equal(left, 0);
  } finally {
    await view.unmount();
  }
});

for (const [what, open, buttons] of [
  [
    "that nothing played",
    (leave: () => void) => (
      <AutoExhaustedModal meta={FILM} tried={3} found={3} onBrowseManually={none} onBack={leave} />
    ),
    3,
  ],
  [
    "that the debrid service is down",
    (leave: () => void) => <DebridDownModal meta={FILM} onTryAgain={none} onBack={leave} />,
    2,
  ],
  [
    "about peer-to-peer",
    (leave: () => void) => (
      <P2pConfirmModal
        meta={FILM}
        stream={source("A.Film.2020.1080p.WEB.x264-AB.mkv", { url: "http://x.invalid/a.mkv" })}
        onConfirm={none}
        onCancel={leave}
      />
    ),
    2,
  ],
] as const) {
  test(`the window ${what} takes the keys, and Escape goes back`, async () => {
    let closed = 0;
    const view = await show(<Later>{open(() => closed++)}</Later>);
    try {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
      await act(async () => comeUp());
      await settle();
      const [first, ...rest] = [...document.querySelectorAll<HTMLElement>("button:not(.hidden)")];
      assert.equal(rest.length, buttons - 1);
      assert.ok(document.activeElement === first, `the keys are on "${named()}"`);
      await press("Escape");
      assert.equal(closed, 1);
      assert.equal(left, 0);
    } finally {
      await view.unmount();
    }
  });
}

test("Enter still held from the list does not say yes to peer-to-peer", async () => {
  let yes = 0;
  const view = await show(
    <P2pConfirmModal
      meta={FILM}
      stream={source("A.Film.2020.1080p.WEB.x264-AB.mkv", { url: "http://x.invalid/a.mkv" })}
      onConfirm={() => yes++}
      onCancel={none}
    />,
  );
  // What a browser does with Enter on a button, and jsdom does not.
  const enter = (repeat: boolean) =>
    act(async () => {
      const at = document.querySelector<HTMLElement>("[data-tv-initial-focus]")!;
      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        bubbles: true,
        cancelable: true,
        repeat,
      });
      at.focus();
      if (at.dispatchEvent(event)) at.click();
    });
  try {
    await enter(true);
    assert.equal(yes, 0);
    await enter(false);
    assert.equal(yes, 1);
  } finally {
    await view.unmount();
  }
});

test("the window says that nothing played only when something was tried", async () => {
  const said = [];
  for (const [tried, found] of [
    [3, 3],
    [0, 3],
    [0, 0],
  ]) {
    const view = await show(
      <AutoExhaustedModal
        meta={FILM}
        tried={tried}
        found={found}
        onBrowseManually={none}
        onBack={none}
      />,
    );
    said.push(document.querySelector("h2")!.textContent);
    await view.unmount();
  }
  assert.equal(new Set(said).size, 3);
});
