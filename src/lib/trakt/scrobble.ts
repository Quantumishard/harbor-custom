import { traktRequest, TraktApiError } from "./client";
import type { ScrobbleAction, ScrobbleResponse, TraktTarget } from "./types";
import { activeProfileId } from "@/lib/active-profile-id";
import { getSession } from "./session";

export type ScrobbleOutcome = "recorded" | "already-recorded" | "failed";

function scrobbleBody(target: TraktTarget, progress: number) {
  const clamped = Math.max(0, Math.min(100, Number(progress.toFixed(2))));
  if (target.kind === "movie") {
    return { movie: { ids: target.ids }, progress: clamped };
  }
  if (target.kind === "episode") {
    const showHasIds = Object.keys(target.show.ids).length > 0;
    if (target.episodeIds && Object.keys(target.episodeIds).length > 0) {
      return showHasIds
        ? { show: { ids: target.show.ids }, episode: { ids: target.episodeIds }, progress: clamped }
        : { episode: { ids: target.episodeIds }, progress: clamped };
    }
    return {
      show: { ids: target.show.ids },
      episode: { season: target.season, number: target.number },
      progress: clamped,
    };
  }
  return { show: { ids: target.ids }, progress: clamped };
}

async function send(
  action: ScrobbleAction,
  target: TraktTarget,
  progress: number,
): Promise<ScrobbleOutcome> {
  if (target.kind === "show") return "failed";
  const profile = activeProfileId();
  const owner = getSession();
  const owned = () => {
    const current = getSession();
    return (
      owner != null &&
      current != null &&
      activeProfileId() === profile &&
      (owner.username ? current.username === owner.username : current === owner)
    );
  };
  const assertCurrent = () => {
    if (!owned()) throw new Error("Trakt scrobble owner changed");
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!owned()) return "failed";
    try {
      const response = await traktRequest<ScrobbleResponse>(`/scrobble/${action}`, {
        method: "POST",
        body: scrobbleBody(target, progress),
        assertCurrent,
      });
      if (!owned()) return "failed";
      // The stop endpoint may acknowledge a pause instead of a history write.
      if (action === "stop" && response?.action !== "scrobble") return "failed";
      return "recorded";
    } catch (error) {
      if (!owned()) return "failed";
      if (action === "stop" && error instanceof TraktApiError && error.status === 409) {
        return "already-recorded";
      }
      if (attempt === 0 && action === "stop") {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      return "failed";
    }
  }
  return "failed";
}

export function scrobbleStart(target: TraktTarget, progress: number) {
  return send("start", target, progress);
}

export function scrobblePause(target: TraktTarget, progress: number) {
  return send("pause", target, progress);
}

export function scrobbleStop(target: TraktTarget, progress: number) {
  return send("stop", target, progress);
}
