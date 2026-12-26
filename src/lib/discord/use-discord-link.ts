import { useCallback, useEffect, useRef, useState } from "react";
import {
  pollDiscordLink,
  startDiscordLink,
  unlinkDiscord,
  useHarborAuthor,
  type DiscordLinkRequest,
} from "./account-link";

type Phase = "idle" | "busy" | "waiting" | "failed";

/** What every platform's settings need to link Discord to the Harbor account. */
export function useDiscordLink() {
  const author = useHarborAuthor();
  const accountId = author?.id ?? null;
  const [phase, setPhase] = useState<Phase>("idle");
  const [request, setRequest] = useState<DiscordLinkRequest | null>(null);
  const run = useRef(0);

  const stop = useCallback((next: Phase) => {
    run.current += 1;
    setRequest(null);
    setPhase(next);
  }, []);

  // Another profile must not see, or finish, a link begun for this one.
  useEffect(() => {
    stop("idle");
    return () => {
      run.current += 1;
    };
  }, [accountId, stop]);

  useEffect(() => {
    if (!request) return;
    const mine = run.current;
    const deadline = Date.now() + request.expiresIn * 1000;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let done = false;
      let ended = Date.now() > deadline;
      try {
        done = await pollDiscordLink(request.id);
      } catch (error) {
        const status = (error as { status?: number }).status ?? 0;
        // Losing the connection for a moment is not a refusal.
        ended ||= status === 403 || status === 404 || status === 410;
      }
      if (mine !== run.current) return;
      if (done) stop("idle");
      else if (ended) stop("failed");
      else timer = setTimeout(() => void poll(), request.interval * 1000);
    };
    timer = setTimeout(() => void poll(), request.interval * 1000);
    return () => clearTimeout(timer);
  }, [request, stop]);

  const link = useCallback(async (): Promise<DiscordLinkRequest | null> => {
    stop("busy");
    const mine = run.current;
    try {
      const next = await startDiscordLink();
      if (mine !== run.current) return null;
      setRequest(next);
      setPhase("waiting");
      return next;
    } catch {
      if (mine === run.current) setPhase("failed");
      return null;
    }
  }, [stop]);

  const unlink = useCallback(async () => {
    stop("busy");
    const mine = run.current;
    let next: Phase = "idle";
    try {
      await unlinkDiscord();
    } catch {
      next = "failed";
    }
    if (mine === run.current) setPhase(next);
  }, [stop]);

  return {
    signedIn: author !== null,
    name: author?.discordPresence?.name ?? null,
    phase,
    request,
    link,
    unlink,
    cancel: () => stop("idle"),
  };
}
