import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import type { ReactNode } from "react";
import { cssRules, cssValue } from "./helpers/css-rules.ts";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";

globalThis.fetch = async () => {
  throw new TypeError("Failed to fetch");
};
Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window });

const { inApp } = await import("./helpers/in-app.tsx");
const { markBrokenPictures } = await import("@/lib/broken-pictures");
const { CastChip } = await import("@/components/critics-pick/cast-chip");
const { Still } = await import("@/components/critics-pick/still");
const { PeopleRow } = await import("@/components/search/people-row");
const { VideoTile } = await import("@/views/detail/media-gallery/media-tiles");
const { WatchOn } = await import("@/views/detail/watch-on");
const { KidsHero } = await import("@/views/kids/kids-hero");
const { PeopleHero } = await import("@/views/people/people-hero");
const { PersonRankRow } = await import("@/views/people/person-rank-row");
markBrokenPictures(document);

const nothing = () => {};
const sheet = cssRules(readFileSync(new URL("../src/index.css", import.meta.url), "utf8"));
const pictures = () => [...document.querySelectorAll("img")];
const addresses = () => pictures().map((picture) => picture.getAttribute("src"));
const fails = async (picture: Element) => {
  await act(() => void picture.dispatchEvent(new window.Event("error")));
  await settle();
};
/** The browser draws its own sign, and the words of the picture, for these. */
const signs = () =>
  pictures().filter((picture) => cssValue(sheet, picture, "visibility") !== "hidden").length;
const nameOf = (control: Element) =>
  control.getAttribute("aria-label") ??
  [...control.querySelectorAll("img")].map((picture) => picture.alt).join("") +
    control.textContent!;

async function draw(t: TestContext, part: ReactNode) {
  const { unmount } = await renderElement(inApp(wholePage(part)));
  t.after(unmount);
  await settle();
}

const film = {
  id: "tt1",
  type: "movie" as const,
  name: "A film",
  poster: "https://pictures.test/tall.jpg",
  background: "https://pictures.test/wide.jpg",
};
const person = {
  id: 1,
  rank: 1,
  name: "Somebody",
  department: "Acting" as const,
  profilePath: "/face.jpg",
};
const cast = { id: 1, name: "Somebody", character: "The hero", profilePath: "/face.jpg" };
const found = { id: 1, name: "Somebody", profile: "/face.jpg", knownFor: "Acting", popularity: 1 };
const ranked = { onOpenPerson: nothing, onOpenMeta: nothing, source: "tmdb" as const, person };

const parts: [string, ReactNode, string][] = [
  ["a film at the top of Kids", <KidsHero featured={[film]} loading={false} />, "A film"],
  ["a person the search found", <PeopleRow people={[found]} onClose={nothing} />, "Somebody"],
  ["somebody of the cast", <CastChip member={cast} onClick={nothing} />, "Somebody"],
  [
    "a scene of a title",
    <Still meta={film} src={film.background} alt={film.name} onClick={nothing} />,
    "A film",
  ],
  [
    "a service that has the title",
    <WatchOn
      providers={[{ id: 1, name: "A service", logo: "https://pictures.test/s", link: "" }]}
    />,
    "A service",
  ],
  [
    "a video of a title",
    <VideoTile
      v={{ ytId: "a", name: "The trailer", type: "Trailer" }}
      onPlay={nothing}
      onDownload={nothing}
    />,
    "The trailer",
  ],
  ["the first person of a list", <PeopleHero {...ranked} total={500} />, "Somebody"],
  [
    "a person in a list",
    <PersonRankRow {...ranked} topScore={null} expanded={false} onToggle={nothing} />,
    "Somebody",
  ],
];

for (const [what, part, words] of parts) {
  test(`${what} is named once, and a picture that does not come leaves no sign`, async (t) => {
    await draw(t, part);
    const control = pictures()[0].closest("button")!;
    assert.equal(nameOf(control).split(words).length - 1, 1, nameOf(control));
    // One that fails may be followed by another one.
    for (let round = 0; round < 3; round += 1) for (const each of pictures()) await fails(each);
    assert.equal(signs(), 0);
  });
}

test("a film at the top of Kids shows its poster when the wide picture is not there", async (t) => {
  await draw(t, <KidsHero featured={[film]} loading={false} />);
  assert.deepEqual(addresses(), [film.background]);
  await fails(pictures()[0]);
  assert.deepEqual(addresses(), [film.poster]);
  await fails(pictures()[0]);
  assert.deepEqual(addresses(), [film.poster], "nothing follows the last one");
  await act(() => void window.dispatchEvent(new window.Event("online")));
  assert.deepEqual(addresses(), [film.background], "with the line back both may come");
});

test("a film at the top of Kids that has no wide picture shows its poster", async (t) => {
  await draw(t, <KidsHero featured={[{ ...film, background: undefined }]} loading={false} />);
  assert.deepEqual(addresses(), [film.poster]);
});
