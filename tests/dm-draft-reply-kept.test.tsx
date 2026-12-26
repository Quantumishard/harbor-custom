import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import * as React from "react";
import { JSDOM } from "jsdom";

// A signed-in account, which theme-auth reads from storage when it loads. Only then does the
// store ask the server for the inbox, and the inbox says what a chat may do: answer a message,
// send a picture. The storage is set alone, without a window, as these modules load without one.
const stored = new Map([
  ["harbor.theme-session", JSON.stringify({ token: "token", user: { id: "me", username: "me" } })],
]);
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, String(value)),
    removeItem: (key: string) => void stored.delete(key),
    key: (index: number) => [...stored.keys()][index] ?? null,
    get length() {
      return stored.size;
    },
  },
});
const { DmThread } = await import("@/components/dm/dm-thread");
const { refreshDm } = await import("@/lib/social/dm-store");
const { clearDmDrafts } = await import("@/lib/social/dm-drafts");

const THEIRS = {
  id: "their-message",
  body: "Did you watch it?",
  at: "2026-11-19T00:00:00Z",
  mine: false,
  sender: { id: "friend", handle: "friend", displayName: "Friend" },
  reactions: [],
};

type Sent = { url: string; body: unknown };

// A conversation of its own for each test: what one test sent stays out of the next.
let conversations = 0;

async function chat(t: TestContext) {
  clearDmDrafts();
  const conversationId = `fixture-thread-${++conversations}`;
  let theirs: object = { ...THEIRS, conversationId };
  const dom = new JSDOM("<div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  });
  dom.window.HTMLElement.prototype.scrollTo = () => {};
  const sent: Sent[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" && /\/(messages|images)$/.test(url)) {
      const body = init.body instanceof FormData ? init.body : JSON.parse(String(init.body));
      sent.push({ url, body });
      return Response.json({
        ...THEIRS,
        conversationId,
        id: `sent-${sent.length}`,
        mine: true,
        sender: null,
      });
    }
    if (url.endsWith("/social/dm/conversations")) {
      return Response.json({
        conversations: [],
        unread: 0,
        capabilities: { replies: true, images: true },
      });
    }
    if (url.includes("/messages")) return Response.json({ messages: [theirs], total: 1 });
    return Response.json({});
  });
  const { createRoot } = await import("react-dom/client");
  const settle = () =>
    React.act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
    });
  await refreshDm();
  let root: ReturnType<typeof createRoot> | null = null;
  const button = (label: string) =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
  return {
    sent,
    settle,
    button,
    box,
    async open() {
      root = createRoot(document.getElementById("root")!);
      await React.act(async () => {
        root!.render(
          <DmThread conversationId={conversationId} onBack={() => {}} onClose={() => {}} />,
        );
      });
      await settle();
    },
    async close() {
      await React.act(() => root!.unmount());
      root = null;
    },
    theyDeleteTheirMessage() {
      theirs = { ...THEIRS, conversationId, body: "", deleted: true };
    },
    async type(text: string) {
      const setValue = Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      )!.set!;
      await React.act(async () => {
        setValue.call(box(), text);
        box().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    },
    async pressEnter() {
      await React.act(async () => {
        box().dispatchEvent(
          new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      });
      await settle();
    },
    async choosePicture(file: File) {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      await React.act(async () => {
        input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      });
    },
    async end() {
      if (root) await React.act(() => root!.unmount());
      clearDmDrafts();
      dom.window.close();
    },
  };
}

test("an answer you started still answers its message after the chat closes and reopens", async (t) => {
  const f = await chat(t);
  try {
    await f.open();
    assert.ok(f.button("Reply to message"), "the message can be answered");
    await React.act(() => f.button("Reply to message")!.click());
    assert.ok(f.button("Cancel reply"), "the answered message shows above the box");
    await f.type("yes, last night");
    await f.close();

    await f.open();
    assert.equal(f.box().value, "yes, last night");
    assert.ok(f.button("Cancel reply"), "the answered message is back above the box");

    await f.pressEnter();
    assert.equal(f.sent.length, 1);
    assert.deepEqual(
      {
        body: (f.sent[0].body as { body: string }).body,
        replyToId: (f.sent[0].body as { replyToId?: string }).replyToId,
      },
      { body: "yes, last night", replyToId: "their-message" },
    );
    await f.close();

    await f.open();
    assert.equal(f.box().value, "", "a sent message leaves nothing behind");
    assert.ok(!f.button("Cancel reply"), "a sent message leaves no answer behind");
  } finally {
    await f.end();
  }
});

test("an answer you cancelled stays cancelled after the chat closes and reopens", async (t) => {
  const f = await chat(t);
  try {
    await f.open();
    await React.act(() => f.button("Reply to message")!.click());
    await f.type("never mind");
    await React.act(() => f.button("Cancel reply")!.click());
    await f.close();

    await f.open();
    assert.equal(f.box().value, "never mind");
    assert.ok(!f.button("Cancel reply"), "the words are kept without the answered message");
  } finally {
    await f.end();
  }
});

test("an answer to a message that was deleted meanwhile is let go, and its words are kept", async (t) => {
  const f = await chat(t);
  try {
    await f.open();
    await React.act(() => f.button("Reply to message")!.click());
    await f.type("yes, last night");
    await f.close();
    f.theyDeleteTheirMessage();

    await f.open();
    assert.equal(f.box().value, "yes, last night");
    assert.ok(!f.button("Cancel reply"), "a deleted message is not answered any more");

    await f.pressEnter();
    assert.equal(f.sent.length, 1);
    assert.deepEqual(
      {
        body: (f.sent[0].body as { body: string }).body,
        replyToId: (f.sent[0].body as { replyToId?: string }).replyToId,
      },
      { body: "yes, last night", replyToId: undefined },
    );
  } finally {
    await f.end();
  }
});

test("a picture you chose is still attached after the chat closes and reopens", async (t) => {
  const f = await chat(t);
  const revoked: string[] = [];
  t.mock.method(URL, "revokeObjectURL", (url: string) => void revoked.push(url));
  try {
    await f.open();
    await f.choosePicture(new File(["picture"], "holiday.png", { type: "image/png" }));
    const preview = () => document.querySelector<HTMLImageElement>('img[alt="Image preview"]');
    const shown = preview()?.getAttribute("src");
    assert.ok(shown, "the chosen picture shows above the box");
    await f.close();
    assert.deepEqual(revoked, [], "the picture is kept, so its preview is too");

    await f.open();
    assert.equal(preview()?.getAttribute("src"), shown);

    await React.act(() => f.button("Remove image")!.click());
    assert.deepEqual(revoked, [shown]);
    await f.close();

    await f.open();
    assert.ok(!preview(), "a removed picture stays removed");
  } finally {
    await f.end();
  }
});

test("a kept picture is sent with its words once, and nothing of it is left behind", async (t) => {
  const f = await chat(t);
  const revoked: string[] = [];
  t.mock.method(URL, "revokeObjectURL", (url: string) => void revoked.push(url));
  try {
    await f.open();
    await f.choosePicture(new File(["picture"], "holiday.png", { type: "image/png" }));
    const preview = () => document.querySelector<HTMLImageElement>('img[alt="Image preview"]');
    const shown = preview()?.getAttribute("src");
    await f.type("look at this");
    await f.close();

    await f.open();
    await f.pressEnter();
    assert.equal(f.sent.length, 1);
    assert.ok(f.sent[0].url.endsWith("/images"), "the message goes out as a picture");
    const form = f.sent[0].body as FormData;
    assert.equal((form.get("image") as File).type, "image/png");
    assert.equal(form.get("body"), "look at this");
    assert.deepEqual(revoked, [shown], "the sent picture lets go of its preview, once");
    await f.close();

    await f.open();
    assert.equal(f.box().value, "");
    assert.ok(!preview(), "a sent picture is not attached again");
  } finally {
    await f.end();
  }
});
