import assert from "node:assert/strict";
import test from "node:test";
import { compareFileIdentity } from "../src/lib/streams/selection.ts";

test("different torrent hashes contradict each other", () => {
  assert.equal(
    compareFileIdentity(
      { infoHash: "aaaaaaaa", torrentPath: "Show/Show.S01E01.mkv" },
      { infoHash: "bbbbbbbb", torrentPath: "Show/Show.S01E01.mkv" },
    ),
    "mismatch",
  );
});

test("a blank torrent path cannot hide a conflicting declared name", () => {
  assert.equal(
    compareFileIdentity(
      {
        infoHash: "abc",
        provider: "tb",
        providerFileId: "11",
        torrentPath: "   ",
        name: "E02.mkv",
      },
      {
        provider: "tb",
        providerFileId: "11",
        torrentPath: "Show/Show.S01E01.mkv",
        name: "Show.S01E01.mkv",
      },
      { provider: "tb", listingPaths: ["Show/Show.S01E01.mkv"] },
    ),
    "mismatch",
  );
});

test("a requested full path cannot trust an ambiguous basename candidate", () => {
  const requested = { infoHash: "abc", torrentPath: "Show/Show.S01E01.mkv" };
  const candidate = { name: "Show.S01E01.mkv" };

  assert.equal(
    compareFileIdentity(requested, candidate, {
      listingPaths: ["Show/Show.S01E01.mkv", "Extras/Show.S01E01.mkv"],
    }),
    "unknown",
  );
  assert.equal(
    compareFileIdentity(requested, candidate, {
      listingPaths: ["Show/Show.S01E01.mkv"],
    }),
    "match",
  );
});

test("a basename request may match a full candidate path", () => {
  const requested = { infoHash: "abc", name: "Show.S01E01.mkv" };
  const candidate = { torrentPath: "Show/Show.S01E01.mkv" };
  assert.equal(compareFileIdentity(requested, candidate), "match");
});

test("basename candidates must be equal when the request is only a basename", () => {
  assert.equal(
    compareFileIdentity({ infoHash: "abc", name: "Show.S01E01.mkv" }, { name: "Show.S01E02.mkv" }),
    "mismatch",
  );
  assert.equal(
    compareFileIdentity({ infoHash: "abc", name: "Show.S01E01.mkv" }, { name: "Show.S01E01.mkv" }),
    "match",
  );
});

test("same-provider ids still reject conflicting paths and sizes", () => {
  const requested = {
    infoHash: "abc",
    provider: "tb" as const,
    providerFileId: "11",
    torrentPath: "Show/Show.S01E01.mkv",
    sizeBytes: 1000,
  };
  assert.equal(
    compareFileIdentity(
      requested,
      {
        provider: "tb",
        providerFileId: "11",
        torrentPath: "Show/Show.S01E02.mkv",
        sizeBytes: 1000,
      },
      { provider: "tb" },
    ),
    "mismatch",
  );
  assert.equal(
    compareFileIdentity(
      requested,
      {
        provider: "tb",
        providerFileId: "11",
        torrentPath: "Show/Show.S01E01.mkv",
        sizeBytes: 2000,
      },
      { provider: "tb" },
    ),
    "mismatch",
  );
  assert.equal(
    compareFileIdentity(
      requested,
      {
        provider: "tb",
        providerFileId: "12",
        torrentPath: "Show/Show.S01E01.mkv",
      },
      { provider: "tb" },
    ),
    "mismatch",
  );
  assert.equal(
    compareFileIdentity(
      requested,
      {
        provider: "tb",
        providerFileId: "11",
        torrentPath: "Show/Show.S01E01.mkv",
        sizeBytes: 1005,
      },
      { provider: "tb" },
    ),
    "match",
  );
});

test("a provider id from another provider is not portable", () => {
  assert.equal(
    compareFileIdentity(
      {
        infoHash: "abc",
        provider: "tb",
        providerFileId: "11",
        torrentPath: "Show/Show.S01E01.mkv",
      },
      { provider: "rd", providerFileId: "11", torrentPath: "Show/Show.S01E01.mkv" },
      { provider: "rd" },
    ),
    "match",
  );
});
