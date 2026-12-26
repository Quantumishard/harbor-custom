import assert from "node:assert/strict";
import test from "node:test";
import { withDomPage } from "./helpers/module-dom.ts";
import { BLACK, WHITE, logoMemory } from "./helpers/logo-memory.ts";
import { titleLogoParts, waits } from "./helpers/title-logo.ts";
import * as looks from "../src/lib/logo-look.ts";

type Settled = { src: string; look: looks.LogoLook | null };

const look = (part: Partial<looks.LogoLook> = {}): looks.LogoLook => ({
  width: 800,
  height: 310,
  left: 0,
  right: 1,
  top: 0,
  bottom: 1,
  ...part,
});

/** The logo with what is known of each picture; `answer` is the measuring that is still running. */
const withMemory = (memory: Parameters<typeof titleLogoParts>[0]) =>
  titleLogoParts(memory)["@/components/title-logo"];

function open(known: Record<string, Settled>, answer?: Promise<Settled>) {
  const asked: string[] = [];
  const { TitleLogo } = withMemory({
    peekLogo: (src: string) => known[src],
    settleLogo: (src: string) => {
      asked.push(src);
      return answer ?? Promise.resolve(known[src]);
    },
  });
  return { TitleLogo, asked };
}

/** jsdom draws nothing: the page hands out the size and calls back like a browser before it paints. */
function withPlaces(
  window: Window & typeof globalThis,
  size: { width: number; height: number },
  css: { objectPosition: string } = { objectPosition: "0% 50%" },
) {
  const watched = new Map<Element, () => void>();
  (globalThis as Record<string, unknown>).ResizeObserver = class {
    constructor(private readonly run: () => void) {}
    observe(el: Element) {
      watched.set(el, this.run);
    }
    disconnect() {
      for (const [el, run] of watched) if (run === this.run) watched.delete(el);
    }
  };
  Object.assign(globalThis, {
    getComputedStyle: () => ({ ...box, objectPosition: css.objectPosition }),
  });
  Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", { get: () => size.width });
  Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", { get: () => size.height });
  return (el?: Element) => (el ? watched.get(el)?.() : watched.forEach((run) => run()));
}
const pictures = (document: Document) => [...document.querySelectorAll("img")];
const srcs = (document: Document) => pictures(document).map((img) => img.getAttribute("src"));
/** The one that is shown, the title that is read out, and what else is still to come. */
const seen = (document: Document) =>
  pictures(document)
    .filter((img) => !waits(img))
    .map((img) => img.getAttribute("src"));
const end = (window: Window & typeof globalThis, type: "load" | "error", src?: string) =>
  void pictures(window.document)
    .find((img) => !src || img.getAttribute("src") === src)!
    .dispatchEvent(new window.Event(type));
const load = (window: Window & typeof globalThis, src?: string) => end(window, "load", src);
const placed = (document: Document) => {
  const img = document.querySelector("img")!;
  if (img.dataset.logoPlaced === undefined) return null;
  return ["shift", "scale", "from"].map((name) => img.style.getPropertyValue(`--logo-${name}`));
};
const box = { maxWidth: "440px", maxHeight: "124px" };

test("a logo waits unseen until its place is known, then says once that it is there", async () => {
  let answer: (settled: Settled) => void = () => {};
  const measuring = new Promise<Settled>((done) => (answer = done));
  const { TitleLogo, asked } = open({}, measuring);
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    let there = 0;
    await render(<TitleLogo src="a" alt="A" onLoad={() => there++} />);
    const img = document.querySelector("img")!;
    assert.deepEqual(asked, [], "nothing is measured before the picture itself is there");
    await act(() => void img.dispatchEvent(new window.Event("load")));
    assert.deepEqual(asked, ["a"]);
    assert.ok(waits(img));
    assert.equal(there, 0);
    await act(() => answer({ src: "a", look: look() }));
    assert.ok(!waits(img));
    assert.equal(there, 1);
  });
});

test("a measure that takes too long does not keep the logo away", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { TitleLogo } = open({}, new Promise<Settled>(() => {}));
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    let there = 0;
    await render(<TitleLogo src="a" alt="A" onLoad={() => there++} />);
    const img = document.querySelector("img")!;
    await act(() => void img.dispatchEvent(new window.Event("load")));
    await act(() => t.mock.timers.tick(1500));
    assert.ok(!waits(img));
    assert.equal(there, 1);
  });
});

test("the drawing is put on the edge, and one that sits right is left alone", async () => {
  const { TitleLogo } = open({
    middle: { src: "middle", look: look({ left: 0.25, right: 0.75 }) },
    fine: { src: "fine", look: look({ left: 0.0125, right: 0.9875 }) },
  });
  await withDomPage(async ({ document, window, render, act }) => {
    const paint = withPlaces(window, { width: 320, height: 124 });
    const drawn = async (src: string) => {
      await render(<TitleLogo key={src} src={src} alt="" />);
      await act(() => load(window));
      paint();
      return placed(document);
    };
    assert.deepEqual(await drawn("middle"), ["-25%", "1", "0% 50%"]);
    assert.equal(await drawn("fine"), null);
  });
});

test("it follows the side its place is on, and stays in the middle where the place is centered", async () => {
  const { TitleLogo } = open({ m: { src: "m", look: look({ left: 0.2, right: 0.7 }) } });
  await withDomPage(async ({ document, window, render, act }) => {
    const css = { objectPosition: "" };
    const paint = withPlaces(window, { width: 320, height: 124 }, css);
    const shift = async (objectPosition: string) => {
      css.objectPosition = objectPosition;
      await render(<TitleLogo key={objectPosition} src="m" alt="" />);
      await act(() => load(window));
      paint();
      return placed(document);
    };
    assert.deepEqual(await shift("100% 50%"), ["30%", "1", "100% 50%"]);
    assert.equal(await shift("50% 50%"), null);
  });
});

test("a logo that cannot be read is repaired, in its own color where it has one", async () => {
  const { TitleLogo } = open({
    blue: { src: "blue", look: look({ repair: 1.9 }) },
    black: { src: "black", look: look({ repair: "white" }) },
    fine: { src: "fine", look: look() },
  });
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    const repair = async (src: string) => {
      await render(<TitleLogo src={src} alt="" />);
      await act(() => load(window));
      const img = document.querySelector("img")!;
      return [img.dataset.logoRepair, img.style.getPropertyValue("--logo-lighter")];
    };
    assert.deepEqual(await repair("blue"), ["lighter", "1.9"]);
    assert.deepEqual(await repair("black"), ["white", ""]);
    assert.deepEqual(await repair("fine"), [undefined, ""]);
  });
});

test("the next logo is shown when it reads and the first does not, or the first again if it is gone", async () => {
  const { TitleLogo } = open({ dark: { src: "light", look: look() } });
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    let there = 0;
    let failed = 0;
    await render(<TitleLogo src="dark" alt="" onLoad={() => there++} onError={() => failed++} />);
    assert.deepEqual(srcs(document), ["light"]);
    await act(() => end(window, "error"));
    assert.deepEqual(srcs(document), ["dark"]);
    assert.equal(failed, 0);
    await act(() => load(window));
    assert.equal(there, 1);
  });
});

test("a flat logo grows inside its place, but not where something stands beside it", async () => {
  const flat = { src: "flat", look: look({ top: 0.45, bottom: 0.55 }) };
  const { TitleLogo } = open({ flat });
  await withDomPage(async ({ document, window, render, act }) => {
    const paint = withPlaces(window, { width: 320, height: 124 });
    await render(<TitleLogo src="flat" alt="" />);
    await act(() => load(window));
    paint();
    assert.equal(placed(document)?.[1], "1.375");
    await render(<TitleLogo src="flat" alt="" grow={false} />);
    await act(() => load(window));
    paint();
    assert.equal(placed(document), null);
  });
});

test("only a light theme's own ground asks for no repair", async () => {
  const grounds: boolean[] = [];
  const { TitleLogo } = withMemory({
    peekLogo: (src: string, onDark: boolean) => (grounds.push(onDark), { src, look: look() }),
  });
  await withDomPage(async ({ document, window, render }) => {
    withPlaces(window, { width: 320, height: 124 });
    await render(<TitleLogo key={1} src="a" alt="" />);
    document.documentElement.dataset.themeMode = "light";
    await render(<TitleLogo key={2} src="a" alt="" />);
    await render(<TitleLogo key={3} src="a" alt="" onDark />);
    assert.deepEqual([...new Set(grounds)], [true, false]);
    assert.equal(grounds.at(-1), true);
  });
});

test("a picture smaller than its box is moved by its own width, not by the box", async () => {
  const { TitleLogo } = open({ m: { src: "m", look: look({ left: 0.25, right: 0.75 }) } });
  await withDomPage(async ({ document, window, render, act }) => {
    const paint = withPlaces(window, { width: 440, height: 124 });
    await render(<TitleLogo src="m" alt="" />);
    await act(() => load(window));
    paint();
    assert.equal(placed(document)?.[0], "-18.18%");
  });
});

test("a logo that fades in does so once it is in its place", async () => {
  const { TitleLogo } = open({ m: { src: "m", look: look() } });
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    await render(<TitleLogo src="m" alt="" fade="360ms ease" />);
    const img = document.querySelector("img")!;
    assert.equal(img.style.opacity, "0");
    await act(() => load(window));
    assert.equal(img.style.opacity, "1");
    assert.equal(img.style.transition, "opacity 360ms ease");
  });
});

test("the logo on screen stays, in its place, until the next one is ready", async () => {
  const known: Record<string, Settled> = {
    a: { src: "a", look: look({ left: 0.25, right: 0.75, repair: "white" }) },
  };
  let answer: (settled: Settled) => void = () => {};
  const { TitleLogo } = open(known, new Promise((done) => (answer = done)));
  await withDomPage(async ({ document, window, render, act }) => {
    const paint = withPlaces(window, { width: 320, height: 124 });
    let there = 0;
    const logo = (src: string) => (
      <TitleLogo keep="one" src={src} alt="Name" fade="1s" onLoad={() => there++} />
    );
    await render(logo("a"));
    await act(() => load(window));
    paint();
    const before = placed(document);
    await render(logo("b"));
    assert.deepEqual(srcs(document), ["a"], "b is measured first");
    await act(() => answer({ src: "b", look: look({ left: 0.1, right: 0.9 }) }));
    paint();
    const [first, second] = pictures(document);
    assert.deepEqual(srcs(document), ["a", "b"], "the next one comes beside it");
    assert.deepEqual(seen(document), ["a"]);
    assert.deepEqual([first.alt, second.alt], ["Name", ""], "the title is read out once");
    assert.equal(second.style.position, "absolute", "and pushes nothing aside");
    assert.equal(second.style.opacity, "1", "it is not faded in where the other one goes away");
    assert.deepEqual(placed(document), before);
    assert.equal(first.dataset.logoRepair, "white");
    assert.equal(there, 1);
    await act(() => load(window, "b"));
    paint();
    assert.deepEqual(seen(document), ["b"]);
    assert.equal(document.querySelector("img"), second, "the very picture that was waiting");
    assert.equal(second.style.position, "");
    assert.equal(second.alt, "Name");
    assert.ok(placed(document), "in its own place");
    assert.notDeepEqual(placed(document), before);
    assert.equal(second.dataset.logoRepair, undefined);
    assert.equal(there, 2);
  });
});

test("the logo of one title is gone at once when the place turns to the next one", async () => {
  const { TitleLogo } = open({ a: { src: "a", look: look() } }, new Promise<Settled>(() => {}));
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    for (const keep of [true, false]) {
      const place = (id: string) => <TitleLogo keep={keep ? id : undefined} src={id} alt="" />;
      await render(place("a"));
      await act(() => load(window));
      assert.deepEqual(seen(document), ["a"]);
      await render(place("b"));
      assert.deepEqual(srcs(document), ["b"]);
      assert.deepEqual(seen(document), []);
    }
  });
});

test("the logo of the title before is not kept when it is still there for a moment under the next one", async () => {
  const known = { a: { src: "a", look: look() }, b: { src: "b", look: look() } };
  const { TitleLogo } = open(known);
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    // The browser has it already, so a new element for it is there at once.
    for (const [name, value] of [
      ["complete", true],
      ["naturalWidth", 800],
    ])
      Object.defineProperty(window.HTMLImageElement.prototype, name as string, {
        get(this: HTMLImageElement) {
          return this.getAttribute("src") === "a" ? value : 0;
        },
      });
    await render(<TitleLogo keep="A" src="a" alt="A" />);
    assert.deepEqual(seen(document), ["a"]);
    await render(<TitleLogo keep="B" src="a" alt="B" />);
    await render(<TitleLogo keep="B" src="b" alt="B" />);
    assert.deepEqual([srcs(document), seen(document)], [["b"], []]);
    await act(() => load(window));
    assert.deepEqual(seen(document), ["b"]);
  });
});

test("a better logo that cannot be loaded leaves the first one where it is", async () => {
  const { TitleLogo } = open({ a: { src: "a", look: look() }, b: { src: "b", look: null } });
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    let failed = 0;
    const logo = (src: string) => (
      <TitleLogo keep="one" src={src} alt="Name" onError={() => failed++} />
    );
    await render(logo("a"));
    await act(() => load(window));
    await render(logo("b"));
    await act(() => end(window, "error", "b"));
    assert.deepEqual([srcs(document), seen(document)], [["a"], ["a"]]);
    assert.equal(failed, 0, "the place has nothing to put in its stead");
  });
});

test("a logo that cannot be loaded leaves the name, and a better one still takes its place", async () => {
  const { TitleLogo } = open({ b: { src: "b", look: look() } }, new Promise<Settled>(() => {}));
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 }, { objectPosition: "100% 50%" });
    let failed = 0;
    const logo = (src: string) => (
      <TitleLogo
        keep="one"
        src={src}
        alt="Dune"
        className="max-w-[60%]"
        data-place="top"
        loading="lazy"
        onError={() => failed++}
      />
    );
    await render(logo("a"));
    assert.equal(document.querySelector("img")!.alt, "Dune");
    await act(() => end(window, "error"));
    assert.equal(document.body.textContent, "Dune");
    assert.equal(pictures(document).length, 0);
    assert.equal(failed, 1);
    const name = document.querySelector<HTMLElement>("[data-place]")!;
    assert.ok(name.classList.contains("max-w-[60%]"), "it stands where the logo would");
    assert.equal(name.style.textAlign, "right");
    const size = Number.parseFloat(name.style.fontSize);
    assert.ok(size > 124 / 3 && size < 124 / 2, "two lines fill the height of the logo");
    await render(logo("b"));
    await act(() => load(window));
    assert.deepEqual(seen(document), ["b"]);
    assert.equal(document.body.textContent, "");
  });
});

test("where the name already stands beside it a dead logo leaves nothing", async () => {
  const { TitleLogo } = open({});
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    await render(<TitleLogo src="a" alt="" />);
    await act(() => end(window, "error"));
    assert.equal(document.getElementById("root")!.childElementCount, 0);
  });
});

test("a black logo is repaired when the light one of its title cannot be loaded or takes too long", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const never = new Promise<void>(() => {});
  const { memory } = logoMemory(
    { dark: BLACK, light: WHITE, black: BLACK },
    { slow: { slow: never } },
  );
  memory.noteOtherLogos("dark", ["light"]);
  memory.noteOtherLogos("black", ["slow"]);
  await memory.settleLogo("dark");
  const { TitleLogo } = withMemory(memory);
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    const repair = () => document.querySelector("img")!.dataset.logoRepair;
    await render(<TitleLogo src="dark" alt="" />);
    assert.deepEqual(srcs(document), ["light"]);
    await act(() => end(window, "error"));
    await act(() => load(window, "dark"));
    assert.deepEqual([seen(document), repair()], [["dark"], "white"]);
    await render(<TitleLogo src="black" alt="" />);
    await act(() => load(window));
    assert.deepEqual(seen(document), []);
    await act(() => t.mock.timers.tick(1500));
    assert.deepEqual([seen(document), repair()], [["black"], "white"]);
  });
});

test("a logo follows its place when that gets narrower, though its own box stays as it is", async () => {
  const flat = { src: "flat", look: look({ top: 0.45, bottom: 0.55 }) };
  const { TitleLogo } = open({ flat });
  await withDomPage(async ({ document, window, render, act }) => {
    const paint = withPlaces(window, { width: 320, height: 124 });
    let room = 1000;
    Object.assign(globalThis, {
      getComputedStyle: () => ({ maxWidth: "80%", maxHeight: "124px", objectPosition: "0% 50%" }),
    });
    Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { get: () => room });
    await render(
      <p>
        <TitleLogo src="flat" alt="" />
      </p>,
    );
    await act(() => load(window));
    paint();
    const wide = Number(placed(document)?.[1]);
    room = 450;
    paint(document.querySelector("p")!);
    assert.ok(Number(placed(document)?.[1]) < wide);
  });
});

test("a logo is no longer white once the look around it is a light one", async () => {
  const { memory } = logoMemory({ black: BLACK });
  const { TitleLogo } = withMemory(memory);
  await withDomPage(async ({ document, window, render, act }) => {
    withPlaces(window, { width: 320, height: 124 });
    await render(<TitleLogo src="black" alt="" />);
    await act(() => load(window));
    await act(() => new Promise((done) => setImmediate(done)));
    const repair = () => document.querySelector("img")!.dataset.logoRepair;
    assert.equal(repair(), "white");
    document.documentElement.dataset.themeMode = "light";
    await render(<TitleLogo src="black" alt="" />);
    assert.deepEqual([seen(document), repair()], [["black"], undefined]);
  });
});
