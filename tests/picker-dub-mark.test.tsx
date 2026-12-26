import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import type { Meta } from "@/lib/cinemeta";
import type { ScoredStream } from "@/lib/streams/types";
import { act, renderElement, source } from "./helpers/picker-dom.tsx";

const { PrimaryCard } = await import("@/views/play-picker/primary-card");
const { StremioRow } = await import("@/views/play-picker/stremio-row");
const { BpStreamRow } = await import("@/views/big-picture/bp-stream-row");
const { SourceDrawer } = await import("@/views/play-picker/source-drawer");

const ANIME = { id: "kitsu:1", type: "series", name: "A Show" } as Meta;
// The same show opened from Cinemeta: the page's views take it for no anime.
const BY_IMDB = { id: "tt0000002", type: "series", name: "A Show" } as Meta;
const EPISODE = { season: 1, episode: 4, name: "Rescue" };

let show: () => void;
/** Draws its content later: Harbor's settings do desktop work when they start inside the app. */
function Later({ children }: { children: React.ReactNode }) {
  const [on, setOn] = React.useState(false);
  show = () => setOn(true);
  return on ? children : null;
}

type Look = (stream: ScoredStream, isAnime?: boolean) => React.ReactNode;

const LOOKS: Record<string, Look> = {
  "the card of the first source": (stream, isAnime = true) => (
    <PrimaryCard
      meta={isAnime ? ANIME : BY_IMDB}
      episode={EPISODE}
      stream={stream}
      debrids={[]}
      addonLogo={null}
      onPlay={() => undefined}
      onCache={() => undefined}
      resolving={false}
      queued={false}
      inSession={false}
    />
  ),
  "the Stremio row": (stream, isAnime = true) => (
    <StremioRow
      stream={stream}
      failed={false}
      addonLogo={null}
      onPlay={() => undefined}
      isAnime={isAnime}
    />
  ),
  "the Big Picture row": (stream, isAnime = true) => (
    <BpStreamRow
      stream={stream}
      logo={null}
      cachedOn={null}
      cached={false}
      isAnime={isAnime}
      isCurrent={false}
      remembered={false}
      resolving={false}
      failed={false}
      hostMatch={null}
      showName="A Show"
      episode={EPISODE}
      onPick={() => undefined}
    />
  ),
};

const LANGUAGES = ["English", "Japanese", "Russian"];

/** What a look draws: its marks, as whole pieces of text, and the languages of its flags. */
async function drawn(look: Look, stream: ScoredStream, isAnime = true) {
  const view = await renderElement(<Later>{look(stream, isAnime)}</Later>);
  try {
    await act(() => show());
    const marks = [...document.querySelectorAll("span")]
      .map((span) => span.textContent)
      .filter((text) => text && /^(?:SUB|DUB|DUAL)(?: · (?:[A-Z]{3}|\?))?$/.test(text));
    const flags = [...document.querySelectorAll("img[alt]")]
      .map((img) => img.getAttribute("alt"))
      .filter((alt) => alt && LANGUAGES.includes(alt));
    return { marks, flags: [...new Set(flags)] };
  } finally {
    await view.unmount();
  }
}

const marksOf = async (look: Look, stream: ScoredStream) => (await drawn(look, stream)).marks;

const anime = (partial: Partial<ScoredStream>) => source("[A] A Show - 04 (1080p).mkv", partial);

const DRAWER = (stream: ScoredStream) => (
  <SourceDrawer
    open
    onToggle={() => undefined}
    count={1}
    addonCount={1}
    usedAddons={[]}
    streams={[stream]}
    debrids={[]}
    getAddonLogo={() => null}
    onPlay={() => undefined}
    resolvingId={null}
    showName="A Show"
    episode={EPISODE}
  />
);

const { "the Stremio row": STREMIO, ...FLAGGED } = LOOKS;
for (const [name, look] of Object.entries(FLAGGED)) {
  test(`${name} flags beside its mark the languages the source says are spoken`, async () => {
    const russian = anime({
      dubSub: "dual",
      soundLanguages: ["Russian", "Japanese"],
      audioLanguages: ["Multi", "Russian", "Japanese", "English"],
    });
    assert.deepEqual((await drawn(look, russian)).flags, ["Russian", "Japanese"]);
    const old = anime({
      dubSub: undefined,
      soundLanguages: undefined,
      audioLanguages: ["English", "Japanese"],
    });
    assert.deepEqual((await drawn(look, old)).flags, ["English", "Japanese"], "never read");
  });
}

for (const [name, look] of Object.entries({ ...FLAGGED, "the list of other sources": DRAWER })) {
  test(`${name} flags an anime source with no mark by what it says is spoken`, async () => {
    const raw = anime({ dubSub: null, soundLanguages: ["Japanese"], audioLanguages: ["English"] });
    assert.deepEqual((await drawn(look, raw)).flags, ["Japanese"]);
    const plain = anime({ dubSub: null, soundLanguages: [], audioLanguages: ["English"] });
    assert.deepEqual((await drawn(look, plain)).flags, [], "a size's GB is no English");
    const old = anime({ dubSub: undefined, audioLanguages: ["English", "Japanese"] });
    assert.deepEqual((await drawn(look, old)).flags, ["English", "Japanese"], "never read");
  });
}

test("the list of other sources, which shows no mark, flags what a source says is spoken", async () => {
  const russian = anime({
    dubSub: "dual",
    soundLanguages: ["Russian"],
    audioLanguages: ["English", "Japanese"],
  });
  assert.deepEqual((await drawn(DRAWER, russian)).flags, ["Russian"]);
});

test("the Stremio row, which shows no flags, names a dub that is not English", async () => {
  const mark = (partial: Partial<ScoredStream>) => marksOf(STREMIO, anime(partial));
  assert.deepEqual(await mark({ dubSub: "dub", soundLanguages: ["English"] }), ["DUB"]);
  assert.deepEqual(await mark({ dubSub: "dual", soundLanguages: ["Portuguese", "Japanese"] }), [
    "DUAL · POR",
  ]);
  assert.deepEqual(
    await mark({ dubSub: "dual", soundLanguages: ["Italian", "English", "Japanese"] }),
    ["DUAL"],
    "an English dub among them",
  );
  assert.deepEqual(await mark({ dubSub: "dub", soundLanguages: ["Spanish (Latin America)"] }), [
    "DUB · LAT",
  ]);
  assert.deepEqual(await mark({ dubSub: "dub", soundLanguages: ["Ukrainian"] }), ["DUB · UKR"]);
  assert.deepEqual(await mark({ dubSub: "dual", soundLanguages: ["Japanese"] }), ["DUAL"]);
});

test("the Stremio row does not draw a dub in a language nobody named like an English one", async () => {
  const mark = (partial: Partial<ScoredStream>) => marksOf(STREMIO, anime(partial));
  const english = await mark({ dubSub: "dub", soundLanguages: ["English"] });
  const unnamed = await mark({ dubSub: "dub", soundLanguages: [] });
  assert.deepEqual(unnamed, ["DUB · ?"]);
  assert.notDeepEqual(unnamed, english);
  // Japanese is an anime's own sound, not the dub's.
  assert.deepEqual(await mark({ dubSub: "dub", soundLanguages: ["Japanese"] }), ["DUB · ?"]);
  // Only a dub is in one language: the other marks stay as they are.
  assert.deepEqual(await mark({ dubSub: "dual", soundLanguages: [] }), ["DUAL"]);
  assert.deepEqual(await mark({ dubSub: "sub", soundLanguages: [] }), ["SUB"]);
  // A source that was never read is a dub by its English.
  assert.deepEqual(await mark({ dubSub: undefined, audioLanguages: ["English"] }), ["DUB"]);
});

test("the Stremio row names no language beside the mark of a source that was never read", async () => {
  // The languages such a source came with can be those of its subtitles.
  const old = anime({
    dubSub: undefined,
    soundLanguages: undefined,
    audioLanguages: ["Japanese", "Spanish"],
  });
  assert.deepEqual(await marksOf(STREMIO, old), ["SUB"]);
});

for (const [name, look] of Object.entries(FLAGGED)) {
  test(`${name}, which has room for flags, leaves a dub nobody named with its bare mark`, async () => {
    const unnamed = anime({ dubSub: "dub", soundLanguages: [], audioLanguages: ["English"] });
    assert.deepEqual(await drawn(look, unnamed), { marks: ["DUB"], flags: [] });
  });
}

for (const [name, look] of Object.entries(LOOKS)) {
  test(`${name} keeps the mark of a source that names no language`, async () => {
    const several = anime({ dubSub: "dual", soundLanguages: [], audioLanguages: ["Multi"] });
    assert.deepEqual(await marksOf(look, several), ["DUAL"]);
  });

  test(`${name} marks an anime source by what the source says`, async () => {
    const russian = anime({
      dubSub: "dub",
      soundLanguages: ["Russian"],
      audioLanguages: ["Russian", "English", "Japanese"],
    });
    assert.deepEqual(await marksOf(look, russian), [look === STREMIO ? "DUB · RUS" : "DUB"]);
    const plain = anime({ dubSub: null, soundLanguages: [], audioLanguages: ["English"] });
    assert.deepEqual(await marksOf(look, plain), [], "a language nobody named is no dub");
  });

  test(`${name} marks a source that was never read by its languages`, async () => {
    const old = anime({ dubSub: undefined, audioLanguages: ["English", "Japanese"] });
    assert.deepEqual(await marksOf(look, old), ["DUAL"]);
  });

  test(`${name} keeps what a source that was read says on a page taken for no anime`, async () => {
    const russian = anime({
      dubSub: "dual",
      soundLanguages: ["Russian", "Japanese"],
      audioLanguages: ["Multi", "English"],
    });
    assert.deepEqual(await drawn(look, russian, false), {
      marks: [look === STREMIO ? "DUAL · RUS" : "DUAL"],
      flags: look === STREMIO ? [] : ["Russian", "Japanese"],
    });
    const plain = anime({ dubSub: null, soundLanguages: [], audioLanguages: ["English"] });
    assert.deepEqual(await drawn(look, plain, false), { marks: [], flags: [] });
  });

  test(`${name} gives no mark to a source that was never read on such a page`, async () => {
    const old = anime({ dubSub: undefined, audioLanguages: ["English", "Japanese"] });
    assert.deepEqual(await drawn(look, old, false), {
      marks: [],
      flags: look === STREMIO ? [] : ["English", "Japanese"],
    });
  });
}
