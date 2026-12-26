import { useEffect, useMemo, useRef, useState } from "react";
import { matchRemoteStream } from "@/lib/player/continue-playback";
import type { ScoredStream } from "@/lib/streams/types";
import type { RemotePick } from "@/lib/view";

// Wait for the receiver's own search, including late addons, before letting
// instant play, downloads or local source preferences take over.
export function useRemotePick(
  remote: RemotePick | undefined,
  done: boolean,
  rows?: ScoredStream[],
) {
  const [cancelled, setCancelled] = useState(false);
  const hint = remote?.stream;
  const match = useMemo(
    () => (hint && done && rows ? matchRemoteStream(rows, hint) : null),
    [hint, done, rows],
  );
  const waiting = !!hint && !done && !cancelled;
  const blocked = !!hint && (cancelled || !done || !!match || !!remote?.onMiss);
  return { waiting, blocked, match: cancelled ? null : match, cancel: () => setCancelled(true) };
}

export function usePlayRemoteMatch(
  match: ScoredStream | null,
  play: (stream: ScoredStream) => void,
  onMiss?: () => void,
) {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current || (!match && !onMiss)) return;
    fired.current = true;
    if (match) play(match);
    else onMiss?.();
  }, [match, play, onMiss]);
}
