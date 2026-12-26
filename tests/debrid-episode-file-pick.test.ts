import assert from "node:assert/strict";
import test from "node:test";
import { pickEpisodeFile, type EpisodeHint } from "../src/lib/streams/episode-file.ts";
import type { SelectionContext } from "../src/lib/streams/selection.ts";
import {
  playError,
  translatePickerError,
  isDebridFailure,
} from "../src/views/play-picker/picker-utils.ts";

type File = { name: string; size: number };

const fields = {
  name: (f: File) => f.name,
  size: (f: File) => f.size,
  isVideo: (name: string) => /\.(mkv|mp4)$/i.test(name),
};

const pick = (files: File[], fileIdx: number | undefined, season?: number, episode?: number) =>
  pickEpisodeFile(
    files,
    fileIdx,
    season == null ? undefined : { season, episode: episode ?? null },
    fields,
  );

const pickWithSelection = (
  files: File[],
  fileIdx: number | undefined,
  hint: EpisodeHint | undefined,
  selection: SelectionContext,
) => pickEpisodeFile(files, fileIdx, hint, fields, undefined, selection);

const movieFile = (name?: string): SelectionContext => ({
  mediaKind: "movie",
  scope: "file",
  provenance: "manual",
  ...(name ? { file: { infoHash: "hash", name } } : {}),
});

const seriesEpisode = (season?: number, episode?: number): SelectionContext => ({
  mediaKind: "series",
  scope: "episode",
  provenance: "pack",
  ...(season != null && episode != null ? { expected: { season, episode } } : {}),
});

const pack: File[] = [
  { name: "Show - 01.mkv", size: 1000 },
  { name: "Show - 02.mkv", size: 1000 },
  { name: "Show - 03.mkv", size: 1000 },
  { name: "Show - 04.mkv", size: 5000 },
];

test("a series episode with no matching file is not replaced by the largest file", () => {
  assert.deepEqual(pick(pack, undefined, 2, 5), { ok: false, code: "episode-unconfirmed" });
});

test("movies keep the largest-file rule", () => {
  assert.deepEqual(pick(pack, undefined), { ok: true, file: pack[3] });
});

test("an index naming another episode is ignored for the matching file", () => {
  const files = [
    { name: "Show.S01E05.mkv", size: 1 },
    { name: "Show.S02E05.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 0, 2, 5), { ok: true, file: files[1] });
});

test("an index naming another episode with no match fails instead of playing it", () => {
  const files = [
    { name: "Show.S01E05.mkv", size: 1 },
    { name: "Show.S01E06.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 0, 2, 5), { ok: false, code: "episode-unconfirmed" });
});

test("an index pointing at a subtitle is not played", () => {
  const files = [
    { name: "Show.S02E05.srt", size: 1 },
    { name: "Show.S02E05.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 0, 2, 5), { ok: true, file: files[1] });
});

test("a verified index wins over an earlier matching encode", () => {
  const files = [
    { name: "Show.S02E05.720p.mkv", size: 1 },
    { name: "Show.S02E05.1080p.mkv", size: 2 },
  ];
  assert.deepEqual(pick(files, 1, 2, 5), { ok: true, file: files[1] });
});

test("movie indexes are used as given", () => {
  assert.deepEqual(pick(pack, 1), { ok: true, file: pack[1] });
});

test("an addon index into an absolute-numbered pack still plays", () => {
  const files = [
    { name: "[Group] Anime - 1047.mkv", size: 1 },
    { name: "[Group] Anime - 1048.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 21, 5), { ok: true, file: files[1] });
});

test("a single-video torrent naming no episode still plays", () => {
  const files = [
    { name: "Show.Episode.Title.mkv", size: 9 },
    { name: "sample.txt", size: 1 },
  ];
  assert.deepEqual(pick(files, undefined, 2, 5), { ok: true, file: files[0] });
});

test("a series with no episode coordinates plays its only video", () => {
  const files = [{ name: "Show.The.Pilot.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(files, undefined, undefined, seriesEpisode()), {
    ok: true,
    file: files[0],
  });
});

test("a series with no episode coordinates refuses multiple videos", () => {
  const files = [
    { name: "Show.Part.One.mkv", size: 9 },
    { name: "Show.Part.Two.mkv", size: 9 },
  ];
  assert.deepEqual(pickWithSelection(files, undefined, undefined, seriesEpisode()), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("a season-0 special does not make an absolute-numbered batch numbered", () => {
  const files = [
    ...Array.from({ length: 12 }, (_, i) => ({
      name: `[Grp] Show - ${String(i + 1).padStart(2, "0")}.mkv`,
      size: 1,
    })),
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 4, 1, 5), { ok: true, file: files[4] });
});

test("a season-0 special remains usable as a file", () => {
  const files = [
    { name: "[Grp] Show - 01.mkv", size: 1 },
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 0, 1), { ok: true, file: files[1] });
});

test("a season-0 special does not let an unrelated bonus file play", () => {
  const files = [
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
    { name: "Bonus.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 1, 5), { ok: false, code: "episode-unconfirmed" });
});

test("a rejected season-0 range still blocks an unrelated bonus file", () => {
  const files = [
    { name: "Specials/[Grp] Show - S00E01-S01E02.mkv", size: 1 },
    { name: "Bonus.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 1, 5), { ok: false, code: "episode-unconfirmed" });
});

test("incidental digits inside a bonus name are not absolute-episode evidence", () => {
  const files = [
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
    { name: "Show.Bonus.05Extras.mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 1, 5), { ok: false, code: "episode-unconfirmed" });
});

test("a parenthesised number in a bonus name is not episode syntax", () => {
  const files = [
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
    { name: "Show.Bonus.(05).mkv", size: 1 },
  ];
  assert.deepEqual(pick(files, 1, 1, 5), { ok: false, code: "episode-unconfirmed" });
});

test("a single-video torrent of another episode is refused", () => {
  assert.deepEqual(pick([{ name: "Show.S01E05.mkv", size: 9 }], undefined, 2, 5), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("an empty listing reports no video file", () => {
  assert.deepEqual(pick([], undefined, 2, 5), { ok: false, code: "no-video-file" });
});

test("an unconfirmed episode shows its own message instead of the raw code", () => {
  const error = playError("episode-unconfirmed");
  assert.deepEqual(error, { kind: "play", code: "episode-unconfirmed" });
  assert.equal(
    translatePickerError((key) => key, error),
    "Harbor couldn't find this episode's file in this source. Pick another source.",
  );
});

test("a file that cannot be mapped shows its own message instead of the raw code", () => {
  const error = playError("exact-file-unavailable");
  assert.deepEqual(error, { kind: "play", code: "exact-file-unavailable" });
  assert.equal(
    translatePickerError((key) => key, error),
    "Your debrid couldn't serve the selected file from this source. Pick another source.",
  );
});

const collection: File[] = [
  { name: "Movie.Part1.mkv", size: 1000 },
  { name: "Movie.Part2.mkv", size: 2000 },
];

test("file scope resolves the exact declared file", () => {
  assert.deepEqual(pickWithSelection(collection, 0, undefined, movieFile("Movie.Part2.mkv")), {
    ok: true,
    file: collection[1],
  });
});

test("file scope refuses an ambiguous declared name", () => {
  const files = [
    { name: "Season 01/Episode 05.mkv", size: 1 },
    { name: "Season 02/Episode 05.mkv", size: 1 },
  ];
  assert.deepEqual(pickWithSelection(files, 0, undefined, movieFile("Episode 05.mkv")), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("file scope refuses a declared name that matches no listed file", () => {
  assert.deepEqual(pickWithSelection(collection, 0, undefined, movieFile("Movie.Part3.mkv")), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("file scope refuses an in-range index without a declared name", () => {
  assert.deepEqual(pickWithSelection(collection, 1, undefined, movieFile()), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("file scope refuses an out-of-range index instead of falling back", () => {
  assert.deepEqual(pickWithSelection(collection, 9, undefined, movieFile()), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("file scope refuses an index that addresses a non-video file", () => {
  const files = [
    { name: "Movie.srt", size: 1 },
    { name: "Movie.mkv", size: 5000 },
  ];
  assert.deepEqual(pickWithSelection(files, 0, undefined, movieFile()), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

type IdFile = File & { id: string };

const idFields = {
  ...fields,
  id: (f: IdFile) => f.id,
};

const pickById = (
  files: IdFile[],
  selection: SelectionContext,
  provider: "tb" | "rd",
  infoHash?: string,
) => pickEpisodeFile(files, 0, undefined, idFields, undefined, selection, provider, infoHash);

test("file scope rejects a same-provider id that contradicts the path", () => {
  const files: IdFile[] = [
    { id: "1", name: "Movie.Part1.mkv", size: 1000 },
    { id: "2", name: "Movie.Part2.mkv", size: 2000 },
  ];
  const sameProvider: SelectionContext = {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: {
      infoHash: "hash",
      provider: "tb",
      providerFileId: "2",
      name: "Movie.Part1.mkv",
    },
  };
  assert.deepEqual(pickById(files, sameProvider, "tb"), {
    ok: false,
    code: "exact-file-unavailable",
  });

  // The id is not portable: another provider falls back to the path/name.
  assert.deepEqual(pickById(files, sameProvider, "rd"), { ok: true, file: files[0] });
});

test("file scope rejects a same-provider id that contradicts the size", () => {
  const files: IdFile[] = [
    { id: "1", name: "Movie.Part1.mkv", size: 1000 },
    { id: "2", name: "Movie.Part2.mkv", size: 2000 },
  ];
  const selection: SelectionContext = {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: {
      infoHash: "hash",
      provider: "tb",
      providerFileId: "2",
      name: "Movie.Part2.mkv",
      sizeBytes: 4000,
    },
  };
  assert.deepEqual(pickById(files, selection, "tb"), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("file scope rejects a request identity from another torrent hash", () => {
  const files: IdFile[] = [
    { id: "1", name: "Movie.Part1.mkv", size: 1000 },
    { id: "2", name: "Movie.Part2.mkv", size: 2000 },
  ];
  const selection: SelectionContext = {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: {
      infoHash: "another-hash",
      provider: "tb",
      providerFileId: "2",
      name: "Movie.Part2.mkv",
    },
  };
  assert.deepEqual(pickById(files, selection, "tb", "fixture-hash"), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("file scope refuses an unknown provider file id with no portable name", () => {
  const files: IdFile[] = [
    { id: "1", name: "Movie.Part1.mkv", size: 1000 },
    { id: "2", name: "Movie.Part2.mkv", size: 2000 },
  ];
  const selection: SelectionContext = {
    mediaKind: "movie",
    scope: "file",
    provenance: "manual",
    file: { infoHash: "hash", provider: "tb", providerFileId: "9" },
  };
  assert.deepEqual(pickById(files, selection, "tb"), {
    ok: false,
    code: "exact-file-unavailable",
  });
});

test("episode scope refuses an addon index naming another episode with no alternate", () => {
  const files = [
    { name: "Show.S01E05.mkv", size: 1 },
    { name: "Show.S01E06.mkv", size: 1 },
  ];
  assert.deepEqual(pickWithSelection(files, 0, undefined, seriesEpisode(2, 5)), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("episode scope uses the expected coordinates from the selection when no hint is passed", () => {
  const files = [
    { name: "Show.Episode.Five.mkv", size: 9 },
    { name: "sample.txt", size: 1 },
  ];
  assert.deepEqual(pickWithSelection(files, undefined, undefined, seriesEpisode(2, 5)), {
    ok: true,
    file: files[0],
  });
});

test("episode scope refuses an unnumbered indexed file inside an episode-named pack", () => {
  const files = [
    { name: "Show.Behind.The.Scenes.mkv", size: 9 },
    { name: "Show.S02E01.mkv", size: 1 },
    { name: "Show.S02E02.mkv", size: 1 },
  ];
  assert.deepEqual(pickWithSelection(files, 0, undefined, seriesEpisode(2, 5)), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("episode scope refuses a special that names another episode", () => {
  const files = [{ name: "Show.S00E04.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(files, 0, undefined, seriesEpisode(0, 3)), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("episode scope refuses a rejected multi-token range as unnumbered evidence", () => {
  const files = [{ name: "Show.S01E01-S02E02.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(files, 0, undefined, seriesEpisode(2, 2)), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("episode scope accepts contained episodes from a longer same-season range", () => {
  const eRange = [{ name: "Show.S01E01-E04.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(eRange, 0, undefined, seriesEpisode(1, 2)), {
    ok: true,
    file: eRange[0],
  });
  assert.deepEqual(pickWithSelection(eRange, 0, undefined, seriesEpisode(1, 5)), {
    ok: false,
    code: "episode-unconfirmed",
  });
  const xRange = [{ name: "Show.1x02-05.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(xRange, 0, undefined, seriesEpisode(1, 3)), {
    ok: true,
    file: xRange[0],
  });
  assert.deepEqual(pickWithSelection(xRange, 0, undefined, seriesEpisode(1, 6)), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("episode scope keeps ordinary episode names with quality or title numbers", () => {
  const quality = [{ name: "Show.S01E05-1080p.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(quality, 0, undefined, seriesEpisode(1, 5)), {
    ok: true,
    file: quality[0],
  });
  const spaced = [{ name: "Show - S01E05 - 720p.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(spaced, 0, undefined, seriesEpisode(1, 5)), {
    ok: true,
    file: spaced[0],
  });
});

test("a lone unnumbered video still qualifies for an episode request", () => {
  const files = [{ name: "Show.The.Pilot.mkv", size: 9 }];
  assert.deepEqual(pickWithSelection(files, undefined, undefined, seriesEpisode(2, 5)), {
    ok: true,
    file: files[0],
  });
});

test("an empty listing uses the scope's selection code", () => {
  assert.deepEqual(pickWithSelection([], 0, undefined, movieFile()), {
    ok: false,
    code: "exact-file-unavailable",
  });
  assert.deepEqual(pickWithSelection([], undefined, undefined, seriesEpisode(2, 5)), {
    ok: false,
    code: "episode-unconfirmed",
  });
  assert.deepEqual(
    pickWithSelection([], 0, undefined, {
      mediaKind: "movie",
      scope: "title",
      provenance: "fallback",
    }),
    { ok: false, code: "no-video-file" },
  );
  assert.deepEqual(pick([], undefined), { ok: false, code: "no-video-file" });
});

test("series scope with no episode coordinates is unconfirmed instead of largest", () => {
  assert.deepEqual(pickWithSelection(collection, undefined, undefined, seriesEpisode()), {
    ok: false,
    code: "episode-unconfirmed",
  });
});

test("title scope still picks the largest video", () => {
  const title: SelectionContext = { mediaKind: "movie", scope: "title", provenance: "fallback" };
  assert.deepEqual(pickWithSelection(collection, undefined, undefined, title), {
    ok: true,
    file: collection[1],
  });
});

test("provider and link failures retry like debrid failures", () => {
  assert.equal(isDebridFailure("provider-failure"), true);
  assert.equal(isDebridFailure("link-failure"), true);
  assert.equal(isDebridFailure("provider-failure", [{ slug: "tb", code: "not-cached" }]), true);
  assert.equal(
    translatePickerError((key) => key, playError("link-failure")),
    "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.",
  );
  assert.equal(
    translatePickerError((key) => key, playError("provider-failure")),
    "Your debrid had a problem with this torrent. Pick a different source or try again.",
  );
});

test("selection failures never trigger a same-source debrid retry", () => {
  assert.equal(isDebridFailure("exact-file-unavailable"), false);
  assert.equal(isDebridFailure("episode-unconfirmed"), false);
  assert.equal(isDebridFailure("exact-file-unavailable", [{ slug: "tb", code: "timeout" }]), false);
  assert.equal(isDebridFailure("episode-unconfirmed", [{ slug: "tb", code: "timeout" }]), false);
});

test("actionable provider codes are not treated as retryable outages", () => {
  for (const code of ["unauthorized", "not-premium", "rate-limited", "traffic-limit"]) {
    assert.equal(isDebridFailure(code), false);
    // Even when every tried provider is a retryable debrid failure.
    assert.equal(isDebridFailure(code, [{ slug: "tb", code: "timeout" }]), false);
  }
});

test("fan-suffix and delimited absolute numbers survive a season-0 special", () => {
  for (const name of [
    "[Grp] Show - 05v2.mkv",
    "Show.E05v2.1080p.mkv",
    "[Grp] Show 05 [1080p].mkv",
    "Show #05.mkv",
  ]) {
    const files = [
      { name, size: 1 },
      { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
    ];
    assert.deepEqual(pick(files, 0, 1, 5), { ok: true, file: files[0] }, name);
  }
});

test("ambiguous whitespace numbers like decimals or years do not qualify", () => {
  const decimal = [
    { name: "Show 5.1 AAC.mkv", size: 1 },
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
  ];
  assert.deepEqual(pick(decimal, 0, 1, 5), { ok: false, code: "episode-unconfirmed" });
  const year = [
    { name: "Show 2024.mkv", size: 1 },
    { name: "Specials/[Grp] Show - S00E01.mkv", size: 1 },
  ];
  assert.deepEqual(pick(year, 0, 1, 2024), { ok: false, code: "episode-unconfirmed" });
});
