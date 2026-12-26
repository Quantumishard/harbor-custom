import { authToken, currentAuthor, subscribeAuthor, captureSessionScope } from "@/lib/theme-auth";
import { socialGet, socialPost } from "./client";
import { currentStatus, receivePresenceStatus, type PresenceStatus } from "./presence";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";

export function startDmPresence(): () => void {
  let stop: () => void = () => {};
  const start = () => {
    stop();
    if (!currentAuthor()) return;
    const connectionId = crypto.randomUUID(),
      token = authToken(),
      isCurrent = captureSessionScope();
    const controller = new AbortController();
    let timer: number | undefined,
      enabled = false,
      busy = false;
    const disconnect = () => {
      if (!enabled || !token) return;
      void fetch(HARBOR_API_BASE + "/themes/api/social/dm/presence", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId, active: false }),
        keepalive: true,
      }).catch(() => {});
    };
    const ping = () => {
      if (busy || !enabled || !isCurrent() || controller.signal.aborted) return;
      busy = true;
      void socialPost("/social/dm/presence", { connectionId, active: true })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    const initial = currentStatus();
    let connecting = false,
      unsupported = false;
    const connect = () => {
      if (unsupported || controller.signal.aborted || !isCurrent()) return;
      if (enabled) {
        ping();
        return;
      }
      if (connecting) return;
      connecting = true;
      void socialGet<{ status: PresenceStatus }>("/social/dm/presence", controller.signal)
        .then((result) => {
          if (controller.signal.aborted || !isCurrent()) return;
          if (
            currentStatus() === initial &&
            ["online", "away", "dnd", "offline"].includes(result.status)
          )
            receivePresenceStatus(result.status);
          enabled = true;
          ping();
        })
        .catch((error) => {
          if (error?.status === 404 || error?.status === 405) unsupported = true;
        })
        .finally(() => {
          connecting = false;
        });
    };
    connect();
    timer = window.setInterval(connect, 15000);
    window.addEventListener("focus", connect);
    window.addEventListener("online", connect);
    window.addEventListener("pagehide", disconnect);
    stop = () => {
      disconnect();
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", connect);
      window.removeEventListener("online", connect);
      window.removeEventListener("pagehide", disconnect);
    };
  };
  start();
  const unsubscribe = subscribeAuthor(start);
  return () => {
    unsubscribe();
    stop();
  };
}
