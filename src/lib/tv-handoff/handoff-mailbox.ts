import { safeFetch } from "@/lib/safe-fetch";
import { SETUP_PAGE } from "./handoff-code";
import { handoffCipher, type Box } from "./handoff-crypto";

const RETRY_MS = 3000;
const MAX_RETRY_MS = 60_000;
type Method = "PUT" | "GET" | "POST";

type Callbacks = {
  online(): void;
  offline(): void;
  gone(): void;
  receive(from: string, raw: string): void | Promise<void>;
};

export function startMailbox(token: string, box: Box, callbacks: Callbacks) {
  const keys = handoffCipher(token, box);
  let cipher: Awaited<typeof keys> | undefined;
  let url = "";
  let after = 0;
  let owned = false;
  let opening = false;
  let closed = false;
  // A successful poll must not reset a throttled phone claim running alongside it.
  const backoff = { PUT: RETRY_MS, GET: RETRY_MS, POST: RETRY_MS };
  let throttledUntil = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let current: AbortController | undefined;

  function pause() {
    clearTimeout(retry);
    current?.abort();
    current = undefined;
  }

  function failed(run: AbortController, status?: number, method?: Method) {
    if (run !== current) return;
    pause();
    if (status === 404 || status === 409) {
      owned = false;
      closed = true;
      callbacks.gone();
    } else {
      let delay = RETRY_MS;
      if (method && (status === 429 || status === 503)) {
        const random = crypto.getRandomValues(new Uint8Array(1))[0] / 256;
        delay = Math.min(MAX_RETRY_MS, Math.round(backoff[method] * (0.9 + random * 0.2)));
        backoff[method] = Math.min(MAX_RETRY_MS, backoff[method] * 2);
        throttledUntil = Date.now() + delay;
      }
      retry = setTimeout(resume, delay);
      callbacks.offline();
    }
  }

  async function request(run: AbortController, path: string, method: Method, data?: string) {
    // The native bridge defaults to 30s. Browser fetch has no deadline of its own.
    const timer = setTimeout(() => failed(run), method === "GET" ? 28_000 : 10_000);
    try {
      const response = await safeFetch(url + path, {
        method,
        signal: run.signal,
        credentials: "omit",
        redirect: "error",
        ...(data
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }) }
          : {}),
      });
      const expected = method === "PUT" ? 201 : method === "POST" ? 204 : 200;
      if (response.status !== expected) {
        failed(run, response.status, method);
        return null;
      }
      const body = method === "POST" ? true : await response.json();
      if (current !== run) return null;
      if (method === "PUT" && !Number.isFinite(body.expiresAt)) throw new Error("Invalid room");
      if (method === "GET" && !Array.isArray(body.messages)) throw new Error("Invalid mailbox");
      backoff[method] = RETRY_MS;
      return body;
    } catch {
      failed(run);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function poll(run: AbortController) {
    try {
      cipher = await keys;
      if (current !== run) return;
      url = `${SETUP_PAGE}/v1/${cipher.room}`;
      let connected = !owned;
      if (box === "tv" && !owned) {
        opening = true;
        const result = await request(run, "", "PUT");
        opening = false;
        if (!result || current !== run) return;
        owned = true;
      }
      // During a retry an existing room is only reachable once its poll succeeds.
      if (connected) callbacks.online();
      while (current === run) {
        const result = await request(run, `/${box}?after=${after}`, "GET");
        if (!result || current !== run) return;
        if (!connected) {
          connected = true;
          callbacks.online();
        }
        for (const { n, data } of result.messages) {
          if (!Number.isSafeInteger(n) || n <= after) continue;
          const frame = await cipher.open(data);
          if (current !== run) return;
          after = n;
          if (frame) await callbacks.receive(frame.from, frame.raw);
          if (current !== run) return;
        }
      }
    } catch {
      failed(run);
    }
  }

  function resume() {
    if (closed || current) return;
    clearTimeout(retry);
    const remaining = throttledUntil - Date.now();
    if (remaining > 0) {
      retry = setTimeout(resume, remaining);
      return;
    }
    current = new AbortController();
    void poll(current);
  }

  resume();
  return {
    pause,
    resume,
    async send(msg: object) {
      const run = current;
      if (!run || !cipher) return false;
      try {
        const data = await cipher.seal(msg);
        if (current !== run) return false;
        return !!(await request(run, "/" + cipher.peer, "POST", data));
      } catch {
        failed(run);
        return false;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      pause();
      if (owned || opening) {
        void safeFetch(url, {
          method: "DELETE",
          credentials: "omit",
          redirect: "error",
          keepalive: true,
        }).catch(() => {});
      }
    },
  };
}
