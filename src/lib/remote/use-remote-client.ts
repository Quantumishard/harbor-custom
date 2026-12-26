import { useCallback, useEffect, useRef, useState } from "react";
import {
  REMOTE_PROTO,
  remoteWsUrl,
  WEB_PORT,
  type RemoteClientMessage,
  type RemoteCommand,
  type RemoteServerMessage,
  type RemoteSnapshot,
  idleSnapshot,
} from "./protocol";
import { readRemoteKey } from "./remote-auth";

export type RefusedCommand = Pick<Extract<RemoteServerMessage, { t: "error" }>, "library">;
export type RemoteClientStatus = "idle" | "connecting" | "connected" | "error";

const RETRY_BASE_MS = 400;
const RETRY_CAP_MS = 3000;
const HEARTBEAT_MS = 5000;
const STALE_MS = 15000;

function defaultHost(): string {
  if (typeof location === "undefined") return "127.0.0.1";
  if (location.hostname && location.hostname !== "localhost") return location.hostname;
  return "127.0.0.1";
}

/**
 * Mobile browsers freeze timers and leave dead WebSockets when the tab is
 * backgrounded. Strategy: drop the socket on hide, open a fresh one on show —
 * never wait on backoff or ping probes after resume.
 */
export function useRemoteClient(initialHost?: string, pairingKey?: string) {
  const [host, setHost] = useState(initialHost || defaultHost());
  const [status, setStatus] = useState<RemoteClientStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  /** The last command that the computer could not do, or not everywhere. A new one each time. */
  const [refused, setRefused] = useState<RefusedCommand | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [updateRequired, setUpdateRequired] = useState(false);
  const keyRef = useRef<string | null | undefined>(pairingKey);
  const [snapshot, setSnapshot] = useState<RemoteSnapshot>(() => idleSnapshot());
  const wsRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const lastMessageRef = useRef(0);
  const hostRef = useRef(host);
  const retryRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualClose = useRef(false);
  const parkedRef = useRef(false);
  const ignoreClose = useRef(new WeakSet<WebSocket>());
  const connectRef = useRef<(nextHost?: string) => void>(() => {});
  const unparkCoalesceRef = useRef(false);

  hostRef.current = host;

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current != null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const send = useCallback((msg: RemoteClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }, []);

  const pending = useRef(new Map<string, (ok: boolean) => void>());
  const sequence = useRef(0);
  const sendCommand = useCallback(
    (command: RemoteCommand, onResult?: (ok: boolean) => void) => {
      if (!readyRef.current) return false;
      if (!onResult) return send({ t: "cmd", command });
      const id = String(++sequence.current);
      if (!send({ t: "cmd", command, id })) return false;
      const timer = setTimeout(() => pending.current.get(id)?.(false), 30000);
      pending.current.set(id, (ok) => {
        clearTimeout(timer);
        pending.current.delete(id);
        onResult(ok);
      });
      return true;
    },
    [send],
  );

  useEffect(() => {
    const requests = pending.current;
    return () => {
      for (const finish of requests.values()) finish(false);
    };
  }, [status]);

  const disconnect = useCallback(() => {
    manualClose.current = true;
    parkedRef.current = false;
    clearRetryTimer();
    const ws = wsRef.current;
    if (ws) {
      ignoreClose.current.add(ws);
      ws.close();
    }
    wsRef.current = null;
    readyRef.current = false;
    setStatus("idle");
  }, [clearRetryTimer]);

  const connect = useCallback(
    (nextHost?: string) => {
      const h = (nextHost ?? hostRef.current).trim() || "127.0.0.1";
      setHost(h);
      hostRef.current = h;
      manualClose.current = false;
      parkedRef.current = false;
      clearRetryTimer();

      const prev = wsRef.current;
      if (prev) {
        ignoreClose.current.add(prev);
        prev.close();
        wsRef.current = null;
      }

      readyRef.current = false;
      lastMessageRef.current = Date.now();
      setStatus("connecting");
      setError(null);
      setUpdateRequired(false);
      if (keyRef.current === undefined) keyRef.current = readRemoteKey();
      const ws = new WebSocket(remoteWsUrl(h, WEB_PORT, keyRef.current));
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        lastMessageRef.current = Date.now();
        send({ t: "hello", client: "harbor-remote", proto: REMOTE_PROTO, mangaScope: 1 });
        // Do not castDiscover here — reconnect/refresh storms overlap native
        // DLNA discovery and have hard-crashed the host (heap corruption).
      };

      ws.onmessage = (ev) => {
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(String(ev.data)) as RemoteServerMessage;
          lastMessageRef.current = Date.now();
          if (msg.t === "ack") pending.current.get(msg.id)?.(msg.ok);
          if (msg.t === "snapshot") {
            setUnauthorized(false);
            setSnapshot(msg.snapshot);
            readyRef.current = true;
            retryRef.current = 0;
            setStatus("connected");
            setError(null);
          }
          if (msg.t === "error") {
            setError(msg.message);
            if (msg.code === "remote-update-required") setUpdateRequired(true);
            if (msg.code === "unauthorized") {
              readyRef.current = false;
              setUnauthorized(true);
              setStatus("error");
            }
            if (!msg.code) setRefused({ library: msg.library });
          }
        } catch {
          /* ignore */
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws || ignoreClose.current.has(ws) || parkedRef.current) return;
        readyRef.current = false;
        setError("Could not reach Harbor remote WebSocket.");
        setStatus("error");
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        readyRef.current = false;
        if (ignoreClose.current.has(ws) || manualClose.current || parkedRef.current) return;

        setStatus("error");
        // Don't schedule retries while backgrounded — timers are frozen/throttled
        // and leave you waiting after the phone comes back.
        if (typeof document !== "undefined" && document.visibilityState !== "visible") return;

        const delay = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** retryRef.current);
        retryRef.current += 1;
        clearRetryTimer();
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (!manualClose.current && !parkedRef.current) connectRef.current(h);
        }, delay);
      };
    },
    [clearRetryTimer, send],
  );

  connectRef.current = connect;

  /** App/tab backgrounded: tear down WS now so resume isn't stuck on a zombie. */
  const park = useCallback(() => {
    if (manualClose.current) return;
    parkedRef.current = true;
    readyRef.current = false;
    setStatus("connecting");
    clearRetryTimer();
    const ws = wsRef.current;
    if (!ws) return;
    ignoreClose.current.add(ws);
    ws.close();
    wsRef.current = null;
  }, [clearRetryTimer]);

  /** App/tab foregrounded: always open a new socket immediately. */
  const unpark = useCallback(() => {
    if (manualClose.current) return;
    if (unparkCoalesceRef.current) return;
    unparkCoalesceRef.current = true;
    queueMicrotask(() => {
      unparkCoalesceRef.current = false;
      if (manualClose.current) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;

      parkedRef.current = false;
      clearRetryTimer();
      retryRef.current = 0;

      const ws = wsRef.current;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      connectRef.current();
    });
  }, [clearRetryTimer]);

  useEffect(() => {
    connect();
    return () => {
      manualClose.current = true;
      clearRetryTimer();
      const ws = wsRef.current;
      if (ws) {
        ignoreClose.current.add(ws);
        ws.close();
      }
      wsRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") park();
      else unpark();
    };
    const onPageHide = () => park();
    const onPageShow = () => unpark();
    const onFreeze = () => park();
    const onResume = () => unpark();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("freeze", onFreeze);
    document.addEventListener("resume", onResume);
    window.addEventListener("offline", park);
    window.addEventListener("online", unpark);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("freeze", onFreeze);
      document.removeEventListener("resume", onResume);
      window.removeEventListener("offline", park);
      window.removeEventListener("online", unpark);
    };
  }, [park, unpark]);

  // Detect zombie sockets even when the OS never emits a close or offline event.
  useEffect(() => {
    const tick = () => {
      if (
        manualClose.current ||
        parkedRef.current ||
        document.visibilityState !== "visible" ||
        navigator.onLine === false
      )
        return;
      const ws = wsRef.current;
      if (!ws) return;
      if (Date.now() - lastMessageRef.current > STALE_MS) {
        connectRef.current();
      } else if (ws.readyState === WebSocket.OPEN) {
        send({ t: "cmd", command: { action: "ping" } });
      }
    };
    const id = window.setInterval(tick, HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, [send]);

  return {
    host,
    setHost,
    status,
    error,
    refused,
    unauthorized,
    updateRequired,
    snapshot,
    connect,
    disconnect,
    sendCommand,
  };
}
