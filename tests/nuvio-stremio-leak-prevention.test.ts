import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const auth = read("../src/lib/auth.tsx");
const stremio = read("../src/lib/stremio.ts");
const stremioBookmark = read("../src/lib/stremio-bookmark.ts");
const stremioWriteQueue = read("../src/lib/stremio-write-queue.ts");
const stremioWatchedSync = read("../src/lib/stremio-watched-sync.ts");
const watchlist = read("../src/lib/watchlist.ts");

test("AuthProvider hides Stremio user and authKey when Nuvio provider is active", () => {
  assert.match(auth, /const isNuvio = isNuvioProviderActive\(\) \|\| provider === "nuvio";/);
  assert.match(auth, /user:\s*isNuvio \? null : \(session\?\.user \?\? null\)/);
  assert.match(auth, /authKey:\s*isNuvio \? null : \(session\?\.authKey \?\? null\)/);
  assert.match(auth, /export function clearPrimaryStremioSession\(\): void/);
});

test("stremio module completely guards libraryPut and bookmarks", () => {
  assert.match(stremio, /if \(isNuvioProviderActive\(\)\) return;/);
  assert.match(stremioBookmark, /export async function saveStremioBookmark\(/);
  assert.match(stremioBookmark, /if \(isNuvioProviderActive\(\)\) return;/);
  assert.match(stremioBookmark, /export async function removeStremioBookmark\(/);
});

test("stremio write queue seals Nuvio mode without discarding pending changes", () => {
  assert.match(stremioWriteQueue, /export async function cloudLibraryPut/);
  assert.match(
    stremioWriteQueue,
    /if \(isNuvioProviderActive\(\)\) return \{ ok: true, sealed: true \};/,
  );
  assert.match(stremioWriteQueue, /export async function flushWriteQueue/);
  assert.match(
    stremioWriteQueue,
    /export async function flushWriteQueue\(\): Promise<void> \{[\s\S]{0,200}?if \(isNuvioProviderActive\(\)\) return;/,
  );
  assert.doesNotMatch(stremioWriteQueue, /queue\.clear\(\)/);
  assert.match(stremioWriteQueue, /export function startWriteQueueFlusher/);
  assert.match(stremioWriteQueue, /isNuvioProviderActive\(\)/);
});

test("stremio watched sync modules never write to cloud in Nuvio mode", () => {
  assert.match(stremioWatchedSync, /async function putWithState/);
  assert.match(stremioWatchedSync, /if \(isNuvioProviderActive\(\)\) return true;/);
  assert.match(stremioWatchedSync, /export function markMovieWatchedStremio/);
  assert.match(
    stremioWatchedSync,
    /if \(isNuvioProviderActive\(\)\) return Promise\.resolve\(true\);/,
  );
  assert.match(stremioWatchedSync, /export async function setEpisodesWatchedStremio/);
  assert.match(stremioWatchedSync, /if \(isNuvioProviderActive\(\)\) return null;/);
});

test("watchlist sync with Stremio is disabled in Nuvio mode", () => {
  assert.match(watchlist, /async function syncWithStremio/);
  assert.match(watchlist, /if \(isNuvioProviderActive\(\)\) return;/);
});
