import { useEffect, useSyncExternalStore } from "react";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { foldHandle, setOwnProfileSink, type OwnProfileFields } from "./own-profile-sink";

type SharingFields = OwnProfileFields;

// Unknown until the owner's profile is read, and unknown means share nothing.
let known: { authorId: string; shares: boolean } | null = null;
let inflight: { account: string; promise: Promise<void> } | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

/** Returns whether the summary is the signed-in owner's own profile. */
export function recordOwnSharing(summary: SharingFields | null | undefined): boolean {
  const author = currentAuthor();
  if (!summary?.isOwner || !author?.id || !author.handle || !summary.handle) return false;
  if (foldHandle(summary.handle) !== foldHandle(author.handle)) return false;
  if (summary.shareActivity === undefined && summary.private !== true) return true;
  const shares = summary.shareActivity === true && summary.private !== true;
  if (known?.authorId === author.id && known.shares === shares) return true;
  known = { authorId: author.id, shares };
  emit();
  return true;
}

setOwnProfileSink(recordOwnSharing);

export function sharesWatchActivity(): boolean {
  const authorId = currentAuthor()?.id;
  return !!authorId && known?.authorId === authorId && known.shares;
}

export function subscribeWatchSharing(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Reads the signed-in profile once at a time per account; callers for the same account share the request. */
export function refreshOwnSharing(): Promise<void> {
  const author = currentAuthor();
  if (!author?.handle) return Promise.resolve();
  const account = author.id;
  if (inflight?.account === account) return inflight.promise;
  const target = author.handle;
  const promise: Promise<void> = import("@/views/profile/profile-api")
    .then(({ fetchSummary }) => fetchSummary(target))
    .then(() => {})
    .catch(() => {})
    .finally(() => {
      if (inflight?.promise === promise) inflight = null;
    });
  inflight = { account, promise };
  return promise;
}

let watching = 0;
function onAuthorChange(): void {
  if (known && known.authorId !== currentAuthor()?.id) {
    known = null;
    emit();
  }
  void refreshOwnSharing();
}

function startWatching(): () => void {
  watching += 1;
  if (watching > 1) return stopWatching;
  const offAuthor = subscribeAuthor(onAuthorChange);
  const refresh = () => void refreshOwnSharing();
  window.addEventListener("online", refresh);
  window.addEventListener("focus", refresh);
  void refreshOwnSharing();
  stopAll = () => {
    offAuthor();
    window.removeEventListener("online", refresh);
    window.removeEventListener("focus", refresh);
  };
  return stopWatching;
}

let stopAll: () => void = () => {};
function stopWatching(): void {
  watching -= 1;
  if (watching === 0) stopAll();
}

export type LiveSwitchState = {
  on: boolean;
  enabled: boolean;
  hint: "save" | "needsSharing" | null;
};

/** The live-watching switch shows the stored setting and is usable only while sharing is actually on. */
export function liveSwitchState(
  stored: boolean,
  sharing: boolean,
  formShareActivity: boolean,
  savedShareActivity: boolean,
): LiveSwitchState {
  const hint = formShareActivity !== savedShareActivity ? "save" : sharing ? null : "needsSharing";
  return { on: stored, enabled: sharing, hint };
}

export function useSharesWatchActivity(): boolean {
  useEffect(() => startWatching(), []);
  return useSyncExternalStore(subscribeWatchSharing, sharesWatchActivity, () => false);
}
