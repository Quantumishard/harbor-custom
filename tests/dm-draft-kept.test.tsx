import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { JSDOM } from "jsdom";
import { DmThread } from "@/components/dm/dm-thread";
import type { DmMessage } from "@/lib/social/dm";
import { clearDmDrafts, dmDraft, rememberDmDraft } from "@/lib/social/dm-drafts";

const words = (text: string) => ({ text, replyTo: null, image: null });

test("an unsent draft is remembered per conversation until it is emptied", () => {
  clearDmDrafts();
  rememberDmDraft("thread-a", words("half a thought"));
  assert.equal(dmDraft("thread-a").text, "half a thought");
  assert.equal(dmDraft("thread-b").text, "");
  rememberDmDraft("thread-a", words(""));
  assert.equal(dmDraft("thread-a").text, "");
  rememberDmDraft("thread-a", words("again"));
  clearDmDrafts();
  assert.equal(dmDraft("thread-a").text, "");
});

test("a draft without words is kept for the message it answers or the picture it holds", () => {
  clearDmDrafts();
  const answered = { id: "their-message" } as DmMessage;
  const picture = { file: new File(["picture"], "holiday.png"), preview: "blob:holiday" };
  rememberDmDraft("thread-a", { text: "", replyTo: answered, image: null });
  rememberDmDraft("thread-b", { text: "", replyTo: null, image: picture });
  assert.equal(dmDraft("thread-a").replyTo, answered);
  assert.equal(dmDraft("thread-b").image, picture);
  clearDmDrafts();
});

test("dropping every draft lets go of the previews of their pictures", (t) => {
  clearDmDrafts();
  const revoked: string[] = [];
  t.mock.method(URL, "revokeObjectURL", (url: string) => void revoked.push(url));
  rememberDmDraft("thread-a", {
    text: "look",
    replyTo: null,
    image: { file: new File(["picture"], "holiday.png"), preview: "blob:holiday" },
  });
  rememberDmDraft("thread-b", words("no picture here"));
  clearDmDrafts();
  assert.deepEqual(revoked, ["blob:holiday"]);
  assert.equal(dmDraft("thread-a").image, null);
});

test("typed text is still in the message box after the conversation closes and reopens", async (t) => {
  clearDmDrafts();
  const dom = new JSDOM("<div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  dom.window.HTMLElement.prototype.scrollTo = () => {};
  t.mock.method(globalThis, "fetch", async () => Response.json({ messages: [], total: 0 }));
  const { createRoot } = await import("react-dom/client");
  const settle = () =>
    React.act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
    });
  const open = async (conversationId: string) => {
    const root = createRoot(document.getElementById("root")!);
    await React.act(async () => {
      root.render(
        <DmThread conversationId={conversationId} onBack={() => {}} onClose={() => {}} />,
      );
    });
    await settle();
    return root;
  };
  const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
  const type = async (text: string) => {
    const setValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    await React.act(async () => {
      setValue.call(box(), text);
      box().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  };
  try {
    let root = await open("fixture-thread");
    assert.equal(box().value, "");
    await type("a long message I have not sent yet");
    await React.act(() => root.unmount());

    root = await open("fixture-thread");
    assert.equal(box().value, "a long message I have not sent yet");
    await React.act(() => root.unmount());

    root = await open("another-thread");
    assert.equal(box().value, "", "a draft belongs to its own conversation");
    await React.act(() => root.unmount());
  } finally {
    clearDmDrafts();
    dom.window.close();
  }
});
