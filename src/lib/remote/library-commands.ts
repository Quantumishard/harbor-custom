import type { Meta } from "@/lib/cinemeta";
import { watchlistHas } from "@/lib/watchlist";
import {
  MediaActionError,
  requireMediaActionSuccess,
  setContextFavorite,
  setContextWatched,
} from "@/lib/media-context-actions";
import { setLibraryMembership } from "@/lib/library-action";
import { whoIsThere } from "@/lib/active-profile-id";
import { getSession as anilistSession } from "@/lib/anilist/session";
import { getSession as malSession } from "@/lib/mal/session";
import { sameMalSession } from "@/lib/mal/session-owner";
import { getSession as simklSession } from "@/lib/simkl/session";
import { resolveSimklTarget } from "@/lib/simkl/ids";
import { setSimklStatus, clearSimklStatus } from "@/lib/simkl/list-status";
import { resolveAnilistMediaId } from "@/lib/anilist/sync";
import {
  saveListEntry as anilistSaveEntry,
  deleteListEntry as anilistDeleteEntry,
  fetchListEntry as anilistFetchEntry,
} from "@/lib/anilist/mutations";
import {
  resolveMalMediaId,
  fetchListEntry as malFetchEntry,
  saveListEntry as malSaveEntry,
  deleteListEntry as malDeleteEntry,
} from "@/lib/mal/mutations";
import type { RemoteCommand, RemoteServerMessage } from "./protocol";

type LibraryActionCommand = Extract<RemoteCommand, { action: "libraryAction" }>;

/** What the phone is told when a command did not work, or not everywhere. */
export function remoteCommandFailure(err: unknown): Extract<RemoteServerMessage, { t: "error" }> {
  const message = err instanceof Error ? err.message : "remote command failed";
  if (!(err instanceof MediaActionError)) return { t: "error", message };
  return { t: "error", message, library: { updated: err.updated, left: err.left } };
}

export async function runLibraryAction(cmd: LibraryActionCommand): Promise<void> {
  try {
    await changeLibrary(cmd);
  } catch (err) {
    if (err instanceof MediaActionError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    const service = SERVICES[cmd.op.kind];
    throw new MediaActionError(message, [], service ? [service] : []);
  }
}

const SERVICES: { [kind in LibraryActionCommand["op"]["kind"]]?: string } = {
  simkl: "Simkl",
  anilist: "AniList",
  mal: "MyAnimeList",
};

function known<T>(id: T | null): T {
  if (id == null) throw new Error("The service does not know this title.");
  return id;
}

function guard<T>(read: () => T | null, same: (a: T, b: T) => boolean = Object.is) {
  const profile = whoIsThere();
  const account = read();
  return () => {
    const current = read();
    if (account == null || current == null || !same(account, current) || whoIsThere() !== profile)
      throw new DOMException("The active profile or account changed.", "AbortError");
  };
}

async function changeLibrary(cmd: LibraryActionCommand): Promise<void> {
  const { metaId, metaType, name, poster, imdbId, op } = cmd;
  const simklType = metaType === "movie" ? "movie" : "series";

  switch (op.kind) {
    case "watchlist": {
      const current = watchlistHas(metaId) || (!!imdbId && watchlistHas(imdbId));
      if (current !== op.on) {
        const input = { id: metaId, type: metaType, name, poster, imdbId };
        requireMediaActionSuccess(await setLibraryMembership(input, op.on, "library"));
      }
      return;
    }
    case "watched": {
      const meta: Meta = {
        id: metaId,
        type: metaType === "movie" ? "movie" : metaType === "anime" ? "anime" : "series",
        name: name ?? "",
        poster,
      };
      requireMediaActionSuccess(
        await setContextWatched(meta, op.on, {
          imdbId,
          onUnsafeProvider: "skip",
        }),
      );
      return;
    }
    case "favorite": {
      const input = { id: metaId, type: metaType, name, poster };
      requireMediaActionSuccess(await setContextFavorite(input, op.on));
      return;
    }
    case "simkl": {
      const check = guard(simklSession);
      const target = known(await resolveSimklTarget(metaId, simklType));
      check();
      if (op.status) await setSimklStatus(target, op.status);
      else await clearSimklStatus(target);
      return;
    }
    case "anilist": {
      const check = guard(anilistSession);
      const mediaId = known(await resolveAnilistMediaId(metaId));
      check();
      if (op.status) {
        await anilistSaveEntry({ mediaId, status: op.status });
      } else {
        const { entry } = await anilistFetchEntry(mediaId, true);
        check();
        if (entry && !(await anilistDeleteEntry(entry.id)))
          throw new Error("AniList did not confirm removal.");
      }
      return;
    }
    case "mal": {
      const check = guard(malSession, sameMalSession);
      const malId = known(await resolveMalMediaId(metaId));
      check();
      if (op.status) {
        await malSaveEntry({ malId, status: op.status });
      } else {
        const { entry } = await malFetchEntry(malId, true);
        check();
        if (entry && !(await malDeleteEntry(malId)))
          throw new Error("MyAnimeList did not confirm removal.");
      }
      return;
    }
  }
}
