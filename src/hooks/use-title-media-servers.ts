import { useEffect, useState } from "react";
import {
  mediaServerConnections,
  subscribeMediaServerConnections,
} from "@/lib/media-server/connections";
import { identityMatches, mediaServerItems } from "@/lib/media-server/index-store";
import { groupMediaServerTitles } from "@/lib/media-server/selectors";
import type { MediaIdentity, MediaServerConnection } from "@/lib/media-server/types";
import { useWhoIsThere } from "@/lib/who-is-there";

const NO_MATCHES: MediaServerConnection[] = [];

function titleIdentity(
  metaId: string | undefined,
  imdbId: string | null | undefined,
): MediaIdentity {
  const tmdb = metaId?.match(/^tmdb:(?:movie|tv|series):(\d+)$/);
  return {
    tmdbId: tmdb ? Number(tmdb[1]) : undefined,
    imdbId: imdbId ?? (metaId?.startsWith("tt") ? metaId : undefined),
  };
}

export function useTitleMediaServers(
  metaId: string | undefined,
  imdbId?: string | null,
): MediaServerConnection[] {
  const person = useWhoIsThere();
  const [matches, setMatches] = useState(NO_MATCHES);

  useEffect(() => {
    const identity = titleIdentity(metaId, imdbId);
    if (identity.tmdbId == null && !identity.imdbId) {
      setMatches(NO_MATCHES);
      return;
    }
    let revision = 0;
    const load = async () => {
      const request = ++revision;
      try {
        const connections = mediaServerConnections().filter((connection) => connection.enabled);
        // A full scan also reads manual mappings. Avoid opening IndexedDB
        // for profiles without servers and use the index for one server.
        if (!connections.length) {
          setMatches(NO_MATCHES);
          return;
        }
        const items = await mediaServerItems(
          connections.length === 1 ? connections[0].id : undefined,
        );
        if (request !== revision) return;
        const enabled = new Set(connections.map((connection) => connection.id));
        const titles = groupMediaServerTitles(
          items.filter((item) => enabled.has(item.connectionId)),
        );
        const connectionIds = new Set(
          titles
            .filter((title) => identityMatches(title.identity, identity))
            .flatMap((title) => title.connectionIds),
        );
        const found = connections.filter((connection) => connectionIds.has(connection.id));
        setMatches(found.length ? found : NO_MATCHES);
      } catch {
        if (request === revision) setMatches(NO_MATCHES);
      }
    };
    void load();
    const unsubscribe = subscribeMediaServerConnections(() => void load());
    return () => {
      revision++;
      unsubscribe();
    };
  }, [person, metaId, imdbId]);

  return matches;
}
