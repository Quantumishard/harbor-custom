import { publishProfileCardSummary } from "@/lib/social/profile-card-summary";
import {
  foldHandle,
  ownProfileReadStart,
  ownProfileWriteStart,
  reportOwnProfileRead,
} from "@/lib/social/own-profile-sink";
import { safeFetch } from "@/lib/safe-fetch";
import { authToken, currentAuthor, refreshToken } from "@/lib/theme-auth";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";
import { assertSocialActor, captureSocialActor } from "@/lib/social/action-actor";
import type {
  ActivityItem,
  Badge,
  Comment,
  CommentPage,
  Friend,
  ProfileSettingsInput,
  ProfileSummary,
  SocialEntry,
} from "./profile-types";

const BASE = `${HARBOR_API_BASE}/themes/api/social`;

function authHeaders(): Record<string, string> {
  const t = authToken();
  return t ? { authorization: `Bearer ${t}` } : {};
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res = await safeFetch(`${BASE}${path}`, { headers: authHeaders(), signal });
  if (res.status === 401 && (await refreshToken())) {
    res = await safeFetch(`${BASE}${path}`, { headers: authHeaders(), signal });
  }
  if (res.status === 404) throw new ProfileNotFound();
  if (!res.ok) throw new ProfileApiError(res.status);
  return (await res.json()) as T;
}

async function mutate(
  path: string,
  method: "POST" | "DELETE" | "PATCH",
  body?: unknown,
): Promise<Response> {
  const actor = captureSocialActor();
  const send = () => {
    assertSocialActor(actor);
    return safeFetch(`${BASE}${path}`, {
      method,
      headers: {
        ...authHeaders(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  let response = await send();
  assertSocialActor(actor);
  if (response.status === 401) {
    const refreshed = await refreshToken();
    assertSocialActor(actor);
    if (refreshed) response = await send();
  }
  assertSocialActor(actor);
  if (!response.ok) throw new ProfileApiError(response.status);
  return response;
}

export class ProfileNotFound extends Error {}

export class ProfileApiError extends Error {
  status: number;
  constructor(status: number) {
    super(
      status === 401
        ? "Your session could not be renewed. Sign in again and retry."
        : status === 403
          ? "You do not have permission to make this change."
          : `profile api ${status}`,
    );
    this.status = status;
  }
}

function sameHandle(mine: string | null | undefined, viewing: string): boolean {
  return !!mine && foldHandle(mine) === foldHandle(viewing);
}

export async function fetchSummary(handle: string, signal?: AbortSignal) {
  const startedAt = ownProfileReadStart();
  const summary = await getJson<ProfileSummary>(`/u/${encodeURIComponent(handle)}`, signal);
  if (summary.isOwner) return recordSharingFrom(summary, startedAt);
  if (!authToken() || !sameHandle(currentAuthor()?.handle, handle)) return summary;
  if (!(await refreshToken())) return summary;
  try {
    return recordSharingFrom(
      await getJson<ProfileSummary>(`/u/${encodeURIComponent(handle)}`, signal),
      startedAt,
    );
  } catch {
    return summary;
  }
}

function recordSharingFrom(summary: ProfileSummary, startedAt: number): ProfileSummary {
  reportOwnProfileRead(summary, startedAt);
  // A successful clear removes the legacy field. A failed clear retries on the next owner read.
  if (
    summary.isOwner &&
    sameHandle(currentAuthor()?.handle, summary.handle) &&
    "letterboxd" in summary &&
    summary.letterboxd != null
  ) {
    void mutate("/me/profile", "PATCH", { letterboxd: null }).catch(() => {});
  }
  return summary;
}

export function fetchFriends(handle: string, signal?: AbortSignal) {
  return getJson<Friend[]>(`/u/${encodeURIComponent(handle)}/friends`, signal).catch(() => []);
}

export function fetchBadges(handle: string, signal?: AbortSignal) {
  return getJson<Badge[]>(`/u/${encodeURIComponent(handle)}/badges`, signal).catch(() => []);
}

export function fetchActivity(handle: string, signal?: AbortSignal) {
  return getJson<ActivityItem[]>(
    `/u/${encodeURIComponent(handle)}/activity?limit=24`,
    signal,
  ).catch(() => []);
}

export function fetchComments(handle: string, cursor?: string, signal?: AbortSignal) {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return getJson<CommentPage>(`/u/${encodeURIComponent(handle)}/comments${q}`, signal);
}

export async function postComment(
  handle: string,
  body: string,
  parentId?: string,
): Promise<Comment> {
  const res = await mutate(
    `/u/${encodeURIComponent(handle)}/comments`,
    "POST",
    parentId ? { body, parentId } : { body },
  );
  return (await res.json()) as Comment;
}

export async function deleteComment(handle: string, id: string): Promise<void> {
  await mutate(`/u/${encodeURIComponent(handle)}/comments/${encodeURIComponent(id)}`, "DELETE");
}

export async function setCommentLike(
  handle: string,
  id: string,
  liked: boolean,
): Promise<{ likeCount: number; liked: boolean }> {
  const res = await mutate(
    `/u/${encodeURIComponent(handle)}/comments/${encodeURIComponent(id)}/like`,
    liked ? "POST" : "DELETE",
  );
  const result: unknown = await res.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("likeCount" in result) ||
    !("liked" in result) ||
    typeof result.liked !== "boolean" ||
    typeof result.likeCount !== "number" ||
    !Number.isSafeInteger(result.likeCount) ||
    result.likeCount < 0 ||
    result.liked !== liked
  )
    throw new Error("The comment update could not be confirmed. Refresh its current state.");
  return { liked: result.liked, likeCount: result.likeCount };
}

export async function saveSettings(input: Partial<ProfileSettingsInput>): Promise<ProfileSummary> {
  const started = ownProfileWriteStart();
  const res = await mutate("/me/profile", "PATCH", input);
  const summary = (await res.json()) as ProfileSummary;
  if (input.showJoinDate !== undefined && summary.showJoinDate !== input.showJoinDate)
    throw new Error("Join-date privacy requires the latest backend deployment.");
  publishProfileCardSummary(summary, started);
  return summary;
}

export async function saveSlogan(slogan: string): Promise<ProfileSummary> {
  const res = await mutate("/me/profile", "PATCH", { slogan });
  return (await res.json()) as ProfileSummary;
}

export async function saveSocials(socials: SocialEntry[]): Promise<ProfileSummary> {
  const res = await mutate("/me/profile", "PATCH", { socials });
  return (await res.json()) as ProfileSummary;
}
