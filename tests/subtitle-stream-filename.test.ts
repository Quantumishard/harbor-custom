// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { downloadPlayerSrc } from "../src/lib/download/player-src.ts";
import { localPlayerSrc } from "../src/lib/local-library/player-src.ts";
import {
  subtitleStreamDescriptor,
  subtitleStreamFilename,
} from "../src/lib/subtitles/provider-label.ts";

test("local and downloaded playback carry the exact filename into subtitle search", () => {
  const local = localPlayerSrc({
    id: "local-1",
    path: "D:\\Shows\\Show.S01E03.BluRay.mkv",
    filename: "Show.S01E03.BluRay.mkv",
    title: "Show",
    year: 2025,
    type: "show",
    season: 1,
    episode: 3,
    subtitlePaths: ["D:\\Shows\\Show.S01E03.BluRay.ar.srt"],
    addedAt: 1,
  });
  assert.equal(subtitleStreamDescriptor(local.streamRef), "Show.S01E03.BluRay.mkv");
  assert.deepEqual(local.subtitles, [
    {
      url: "D:\\Shows\\Show.S01E03.BluRay.ar.srt",
      lang: "ar",
      trustedSource: true,
    },
  ]);

  const downloaded = downloadPlayerSrc(
    { id: "tt1234567", type: "series", name: "Show" },
    { season: 1, episode: 3 },
    {
      id: "download-1",
      path: "D:\\Downloads\\Show.S01E03.WEB-DL.mkv",
      title: "Show",
      status: "done",
      startedAt: 1,
    },
  );
  assert.equal(subtitleStreamDescriptor(downloaded.streamRef), "Show.S01E03.WEB-DL.mkv");
});

test("a download's file name is Harbor's own, so providers never get it", () => {
  for (const path of [
    "D:\\Downloads\\Movie (2024) [4K HDR Torrentio RD+].mkv",
    "/home/me/Downloads/Movie (2024) [100%25 RD+].mkv",
  ]) {
    const src = downloadPlayerSrc({ id: "tt1234567", type: "movie", name: "Movie" }, undefined, {
      id: "download-2",
      path,
      title: "Movie",
      status: "done",
      startedAt: 1,
    });
    assert.equal(subtitleStreamFilename(src), undefined, path);
  }
  assert.equal(
    subtitleStreamFilename({
      url: "https://cdn.example.test/Dune.Part.Two.2024.2160p.mkv",
      streamRef: { resolvedFilename: "Dune 4K", filenameBuilt: true },
    }),
    "Dune.Part.Two.2024.2160p.mkv",
    "the server's own name still counts",
  );
});

test("a generated id or a token is not sent as the file's name", () => {
  const token = "Zk9xQ2vL7mTr4WbN8sHy3JdPc6GaUe1KfRo5XiVt0Bn";
  for (const name of [
    "d41d8cd98f00b204e9800998ecf8427e.mkv",
    "3f2b1c9e-8a77-4d0e-9b1c-0a5d2f7e6c11.mp4",
    "eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOjEyfQ.c2lnbmF0dXJl.mp4",
    `${token}.mp4`,
    `play.${token}.mp4`,
    "Zk9xQ2vL7m-Tr4WbN8sHy3JdPc6GaUe1KfRo5_XiVt0Bn.mp4",
    "0xdeadbeefcafebabe.mkv",
    "aB3dE5gH7jK9mN1pQ3sT5vW.mp4",
    "token-AbCdEf123456GhIjKl789012MnOpQr.mkv",
  ]) {
    const url = `https://cdn.example.test/a/${name}`;
    assert.equal(subtitleStreamFilename({ url }), undefined, name);
    assert.equal(
      subtitleStreamFilename({
        url: "https://cdn.example.test/Dune.Part.Two.2024.2160p.mkv",
        streamRef: { resolvedFilename: name },
      }),
      "Dune.Part.Two.2024.2160p.mkv",
      "it must not hide the real name in the URL",
    );
  }
  for (const name of [
    "Decade.mkv",
    "Facade.mp4",
    "Eyjafjallajokull.2013.mkv",
    "MyLittlePonyFriendshipIsMagicS01E01.mkv",
    "TheLordOfTheRingsTheFellowshipOfTheRing2001.mkv",
    "theassassinationofjessejamesbythecowardrobertford.mkv",
    "OshiNoKoS01E011080pCRWEBDLAAC20H264.mkv",
    "TheBoyAndTheHeron20231080pBluRayx26510bit.mkv",
    "DragonBallZKai2009Ep098BDx264AAC.mkv",
    "[SubsPlease] Sousou no Frieren - 01 (1080p) [A1B2C3D4].mkv",
    "the-lord-of-the-rings-the-return-of-the-king-2003.mkv",
    "転生したらスライムだった件転生したらスライムだった件転生したらスライムだった件第一話完全版.mkv",
  ]) {
    assert.equal(subtitleStreamFilename({ url: `https://cdn.example.test/a/${name}` }), name);
  }
});

test("subtitle providers get the playing file's real name, never one built from stream labels", () => {
  const labels = {
    title: "Show S01E02",
    parsedTitle: "Show",
    source: "WEB-DL",
    resolution: "1080p",
    releaseGroup: "GROUP",
  };
  const opaque = "https://addon.example.test/play/abc";
  assert.equal(subtitleStreamFilename({ url: opaque, streamRef: labels }), undefined);
  assert.ok(subtitleStreamDescriptor(labels), "the labels still describe the release locally");
  assert.equal(
    subtitleStreamFilename({
      url: opaque,
      streamRef: { ...labels, resolvedFilename: " Show.S01E02.1080p.WEB-DL-GROUP.mkv " },
    }),
    "Show.S01E02.1080p.WEB-DL-GROUP.mkv",
  );
  assert.equal(
    subtitleStreamFilename({
      url: "https://cdn.example.test/files/Show.S01E02.1080p.WEB-DL-GROUP.mkv?token=1",
      streamRef: labels,
    }),
    "Show.S01E02.1080p.WEB-DL-GROUP.mkv",
  );
  assert.equal(
    subtitleStreamFilename({
      url: "http://127.0.0.1:41000/stream/7",
      historyUrl: "https://cdn.example.test/Show%20S01E02%201080p.mkv",
    }),
    "Show S01E02 1080p.mkv",
  );
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/hls/master.m3u8", streamRef: labels }),
    undefined,
  );
  assert.equal(subtitleStreamFilename({ url: "D:\\Shows\\Show.S01E03.mkv" }), "Show.S01E03.mkv");
  assert.equal(
    subtitleStreamFilename({
      url: "http://127.0.0.1:11470/abc/3",
      streamRef: { resolvedFilename: "Show Season 1/Show.S01E03.mkv" },
    }),
    "Show.S01E03.mkv",
  );
});

test("a placeholder or segment name in the URL is not sent as the file's name", () => {
  for (const name of [
    "video.mkv",
    "stream.mp4",
    "Movie.mp4",
    "index.ts",
    "seg-001.ts",
    "segment12.ts",
    "chunk_7.ts",
    "hls.ts",
    "hls-001.ts",
    "init.mp4",
    "proxy.mp4",
  ]) {
    assert.equal(
      subtitleStreamFilename({ url: `https://cdn.example.test/a/${name}?t=1` }),
      undefined,
    );
  }
  assert.equal(
    subtitleStreamFilename({
      historyUrl: "https://addon.example.test/play/video.mp4",
      url: "https://cdn.example.test/Dune.Part.Two.2024.2160p.mkv",
    }),
    "Dune.Part.Two.2024.2160p.mkv",
    "a placeholder must not hide the real name on the other URL",
  );
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/Stream.of.Life.2010.mkv" }),
    "Stream.of.Life.2010.mkv",
  );
});

test("an encoded URL is decoded before its last part is read", () => {
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/dir%2FMovie.2024.1080p.mkv" }),
    "Movie.2024.1080p.mkv",
  );
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/Dune%202021%2Emkv?token=1" }),
    "Dune 2021.mkv",
  );
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/100%.Wolf.2020.mkv" }),
    "100%.Wolf.2020.mkv",
  );
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/100%/Dune%202021.mkv" }),
    "Dune 2021.mkv",
    "a stray percent sign in a folder must not leave the name encoded",
  );
});

test("a numbered or quality-only placeholder is not sent as the file's name", () => {
  for (const name of [
    "1.mkv",
    "00001.ts",
    "1080p.mp4",
    "video-1080p.mp4",
    "video_hd.mp4",
    "stream_1.mp4",
    "main.mp4",
    "source.mp4",
    "playback.mp4",
    "seg-001-v1-a1.ts",
    ".mkv",
  ]) {
    assert.equal(
      subtitleStreamFilename({ url: `https://cdn.example.test/a/${name}` }),
      undefined,
      name,
    );
  }
  for (const name of ["1917.2019.1080p.mkv", "Movie.43.2013.mkv", "Source.Code.2011.mkv"]) {
    assert.equal(subtitleStreamFilename({ url: `https://cdn.example.test/a/${name}` }), name);
  }
});

test("a placeholder the resolver returns is skipped like one in the URL", () => {
  for (const resolvedFilename of ["video.mkv", "1080p", "master.m3u8", "Season 1/01.mkv"]) {
    const streamRef = { resolvedFilename };
    assert.equal(
      subtitleStreamFilename({ url: "https://addon.example.test/play/abc", streamRef }),
      undefined,
      resolvedFilename,
    );
    assert.equal(
      subtitleStreamFilename({
        url: "https://cdn.example.test/Dune.Part.Two.2024.2160p.mkv",
        streamRef,
      }),
      "Dune.Part.Two.2024.2160p.mkv",
    );
  }
  for (const resolvedFilename of [
    "1917.2019",
    "1917.x265",
    "1917.HDR",
    "Master.HEVC",
    "Dune.Part.Two.2024.2160p.WEB-DL",
  ]) {
    assert.equal(
      subtitleStreamFilename({
        url: "https://addon.example.test/play/abc",
        streamRef: { resolvedFilename },
      }),
      resolvedFilename,
      "a release name without an extension is still a real name",
    );
  }
});

test("a stray percent sign in the name does not leave the rest encoded", () => {
  assert.equal(
    subtitleStreamFilename({ url: "https://cdn.example.test/dir%2F100%.Wolf%202020.mkv" }),
    "100%.Wolf 2020.mkv",
  );
});

test("a host is never read as a file name", () => {
  assert.equal(subtitleStreamFilename({ url: "https://watch.example.mov?token=1" }), undefined);
  assert.equal(
    subtitleStreamFilename({ url: "file:///D:/Shows/Show.S01E03.mkv" }),
    "Show.S01E03.mkv",
  );
});

test("debrid playback retains the resolver-selected episode filename", () => {
  const picker = readFileSync(
    new URL("../src/views/play-picker/use-pick-handler.ts", import.meta.url),
    "utf8",
  );
  const episodePanel = readFileSync(
    new URL("../src/components/player/episode-panel/index.tsx", import.meta.url),
    "utf8",
  );
  const streamSwitcher = readFileSync(
    new URL("../src/views/player/hooks/use-stream-switcher.ts", import.meta.url),
    "utf8",
  );

  assert.match(picker, /resolvedFilename:\s*[\s\S]{0,100}r\.data\.filename/);
  assert.match(episodePanel, /resolvedFilename:\s*[\s\S]{0,100}r\.data\.filename/);
  assert.match(streamSwitcher, /resolvedFilename:\s*[\s\S]{0,100}r\.data\.filename/);
  assert.match(streamSwitcher, /fileIdx:\s*r\.data\.fileIdx\s*\?\?\s*stream\.fileIdx/);
});

test("an encoded query or path never reaches the subtitle addons", () => {
  const name = (part: string) => subtitleStreamFilename({ url: "https://cdn.test/" + part });
  assert.equal(name("private%2Faccount%2FShow.mkv"), "Show.mkv");
  assert.equal(name("private%5CShow.mkv%3Ftoken=secret.mkv"), "Show.mkv");
  assert.equal(name("Show.mp4%23private.mkv"), "Show.mp4");
  assert.equal(name("private%252FShow.mkv"), undefined);
});
