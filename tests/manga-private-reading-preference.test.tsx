import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  getPrivateReading,
  MANGA_READER_PREFS_KEY,
  setPrivateReading,
  usePrivateReading,
} from "../src/lib/manga/private-reading";
import { getMangaReading, setMangaReading } from "../src/lib/manga-reading-state";

test("manga privacy is shared across home, detail and reader without losing reader preferences", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost:1420" });
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(dom.window.document.getElementById("root")!);
  function Control({ id }: { id: string }) {
    const active = usePrivateReading();
    return <button id={id} aria-pressed={active} onClick={() => setPrivateReading(!active)} />;
  }
  const controls = (ids: string[]) =>
    act(async () =>
      root.render(
        <>
          {ids.map((id) => (
            <Control key={id} id={id} />
          ))}
        </>,
      ),
    );
  const button = (id: string) => dom.window.document.getElementById(id)!;
  try {
    localStorage.setItem(
      MANGA_READER_PREFS_KEY,
      JSON.stringify({ zoom: 1.5, mode: "double", privateReading: false }),
    );
    await controls(["home", "reader"]);
    assert.equal(button("home").getAttribute("aria-pressed"), "false");
    setMangaReading({
      mangaId: "fixture",
      title: "Fixture",
      chapter: "1",
      chapterLabel: "Chapter 1",
      page: 1,
      totalPages: 8,
    });
    await act(async () => button("home").click());
    assert.equal(getMangaReading(), null);
    assert.equal(button("reader").getAttribute("aria-pressed"), "true");
    assert.deepEqual(JSON.parse(localStorage.getItem(MANGA_READER_PREFS_KEY)!), {
      zoom: 1.5,
      mode: "double",
      privateReading: true,
    });
    await controls(["detail"]);
    assert.equal(button("detail").getAttribute("aria-pressed"), "true");
    await act(async () => button("detail").click());
    await controls(["home", "reader"]);
    assert.equal(button("home").getAttribute("aria-pressed"), "false");
    assert.equal(getPrivateReading(), false);
    assert.equal(getPrivateReading("other-fixture"), false);
    await act(async () => {
      localStorage.setItem(
        MANGA_READER_PREFS_KEY,
        JSON.stringify({ mode: "book", privateReading: true }),
      );
      dom.window.dispatchEvent(
        new dom.window.StorageEvent("storage", { key: MANGA_READER_PREFS_KEY }),
      );
    });
    assert.equal(button("home").getAttribute("aria-pressed"), "true");
    assert.equal(button("reader").getAttribute("aria-pressed"), "true");
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});
