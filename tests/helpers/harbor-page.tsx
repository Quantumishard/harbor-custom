import { Fragment, useState, type ReactNode } from "react";
import { nuvioFamily } from "./nuvio-family.ts";
import { act, renderElement } from "./picker-dom.tsx";
import { settle } from "./window-keys.tsx";

/** jsdom loads and draws no picture. Here every one is there at once, and comes out as "small". */
class Picture {
  width = 1;
  height = 1;
  naturalWidth = 1;
  naturalHeight = 1;
  onload = () => {};
  decode = async () => {};
  set src(_address: string) {
    queueMicrotask(() => this.onload());
  }
}
const canvas = window.HTMLCanvasElement.prototype;
canvas.getContext = (() => ({ fillRect() {}, drawImage() {} })) as never;
canvas.toDataURL = () => "data:image/webp;base64,c21hbGw=";
canvas.toBlob = (done) => done(new Blob(["small"], { type: "image/webp" }));
Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window, Image: Picture });

const { ListToastHost } = await import("@/components/lists/list-toast");
const { inApp } = await import("./in-app.tsx");

type Family = ReturnType<typeof nuvioFamily>;

/** A part of Harbor; `before` makes up what this PC holds when it opens. */
export async function openHarbor(part: ReactNode, before: () => void) {
  let again!: () => void;
  function App() {
    const [starts, setStarts] = useState(0);
    again = () => setStarts(starts + 1);
    useState(before);
    const page = (
      <>
        {part}
        <ListToastHost />
      </>
    );
    return <Fragment key={starts}>{inApp(page)}</Fragment>;
  }
  const view = await renderElement(<App />);
  await settle();
  /** Harbor is closed and opened again. */
  const restart = async () => {
    await act(() => again());
    await settle();
  };
  return { restart, unmount: view.unmount };
}

/** A part of Harbor for people who share one Nuvio account; `family` makes them up. */
export async function openWithNuvio(part: ReactNode, family: () => Family = nuvioFamily) {
  let made!: Family;
  const view = await openHarbor(part, () => {
    made = family();
    const settings = { accountProvider: "nuvio", profilePromptInterval: "never" };
    localStorage.setItem("harbor.settings.shared", JSON.stringify(settings));
  });
  return { ...view, family: made };
}

/** What Harbor tells the person that something went wrong. */
export const said = () => document.querySelector('[role="alert"]')?.textContent ?? null;

export async function typeInto(field: HTMLInputElement, text: string) {
  const { set } = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!;
  await act(() => {
    set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The person takes a photo from the PC. */
export async function pickPhoto() {
  const field = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const photo = new File(["as large as the camera made it"], "photo.jpg", { type: "image/jpeg" });
  Object.defineProperty(field, "files", { configurable: true, value: [photo] });
  await act(() => field.dispatchEvent(new Event("change", { bubbles: true })));
  await settle();
}
