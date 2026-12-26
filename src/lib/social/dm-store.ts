import { useSyncExternalStore } from "react";
import { captureSessionScope, currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import {
  listDmConversations,
  openDmConversation as openConversation,
  sendDmMessage as sendMessage,
  hideDmConversation as hideConversation,
  setDmReadReceipts,
  type DmConversation,
  type DmLastMessage,
  type DmMessage,
  type DmShare,
  type DmCapabilities,
} from "./dm";
import { clearDmDrafts } from "./dm-drafts";

export type DmState = {
  authed: boolean;
  conversations: DmConversation[];
  unread: number;
  loading: boolean;
  error: string | null;
  outbox: DmMessage[];
  capabilities: DmCapabilities;
  readReceipts: boolean;
};

export type DmIncoming = {
  conversation: DmConversation;
  message: DmLastMessage;
};

const POLL_MS = 15_000;

let state: DmState = {
  authed: !!currentAuthor(),
  conversations: [],
  unread: 0,
  loading: false,
  error: null,
  outbox: [],
  capabilities: {},
  readReceipts: true,
};
const listeners = new Set<() => void>();
const incomingListeners = new Set<(event: DmIncoming) => void>();
const previewListeners = new Set<() => void>();

let inFlight: Promise<void> | null = null;
let inboxVersion = 0;
let inboxController: AbortController | null = null;
let isStoreSessionCurrent = captureSessionScope();
let initialLoaded = false;
const lastSeenMessage = new Map<string, string>();
// An opened thread can be absent from an older server's hidden inbox response.
const openedConversations = new Map<string, DmConversation>();
let stopPolling: (() => void) | null = null;

function emit(): void {
  for (const fn of listeners) fn();
}

function setState(next: Partial<DmState>): void {
  state = { ...state, ...next };
  emit();
}

export function getDmState(): DmState {
  return state;
}

export function subscribeDm(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useDmState(): DmState {
  return useSyncExternalStore(subscribeDm, getDmState, getDmState);
}

function getDmUnreadBadgeCount(): number {
  return state.unread;
}

export function useDmUnreadBadgeCount(): number {
  return useSyncExternalStore(subscribeDm, getDmUnreadBadgeCount, getDmUnreadBadgeCount);
}

export function subscribeDmIncoming(fn: (event: DmIncoming) => void): () => void {
  incomingListeners.add(fn);
  return () => {
    incomingListeners.delete(fn);
  };
}

export function subscribeDmToastPreview(fn: () => void): () => void {
  previewListeners.add(fn);
  return () => {
    previewListeners.delete(fn);
  };
}

export function requestDmToastPreview(): void {
  for (const fn of previewListeners) fn();
}

export function dmConversationById(id: string | null): DmConversation | null {
  if (!id) return null;
  return state.conversations.find((c) => c.id === id) ?? openedConversations.get(id) ?? null;
}

export async function openDmConversation(userId: string): Promise<DmConversation> {
  const isCurrent = captureSessionScope();
  const conversation = await openConversation(userId);
  if (isCurrent()) {
    openedConversations.set(conversation.id, conversation);
    emit();
  }
  return conversation;
}

async function sendStoredDmMessage(
  conversationId: string,
  body: string,
  share?: DmShare,
  options?: { clientId?: string; replyToId?: string; image?: Blob },
): Promise<DmMessage> {
  const isCurrent = captureSessionScope();
  const message = await sendMessage(conversationId, body, share, options);
  if (!isCurrent()) return message;
  inboxVersion++;
  const conversation = dmConversationById(conversationId);
  if (conversation) {
    const next = {
      ...conversation,
      at: message.at,
      lastMessage: { id: message.id, body: message.body, at: message.at, mine: true },
    };
    openedConversations.set(conversationId, next);
    const conversations = [
      next,
      ...state.conversations.filter((row) => row.id !== conversationId),
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    setState({ conversations });
  }
  void refreshDm({ silent: true, afterMutation: true });
  return message;
}

type Outgoing = {
  image?: Blob;
  preview?: string;
  message: DmMessage;
  replyToId?: string;
  isCurrent: () => boolean;
  resolve: (message: DmMessage) => void;
  reject: (error: unknown) => void;
};
const outgoing = new Map<string, Outgoing>();
const draining = new Map<string, object>();

function updateOutgoing(entry: Outgoing, patch: Partial<DmMessage>) {
  entry.message = { ...entry.message, ...patch };
  let afterAcknowledged = false;
  let at = Date.parse(entry.message.at);
  setState({
    outbox: state.outbox.map((message) => {
      if (message.clientId === entry.message.clientId) {
        afterAcknowledged = patch.delivery === "sent";
        return entry.message;
      }
      if (
        afterAcknowledged &&
        message.conversationId === entry.message.conversationId &&
        message.delivery !== "sent"
      ) {
        // Keep queued bubbles behind the acknowledgement even with clock skew.
        at = Math.max(at + 1, Date.parse(message.at));
        const next = { ...message, at: new Date(at).toISOString() };
        const pending = message.clientId ? outgoing.get(message.clientId) : undefined;
        if (pending) pending.message = next;
        return next;
      }
      return message;
    }),
  });
}

async function drainOutgoing(conversationId: string): Promise<void> {
  if (draining.has(conversationId)) return;
  const owner = {};
  draining.set(conversationId, owner);
  try {
    for (;;) {
      // Failed and uncertain bubbles wait for the user; later messages keep sending.
      const entry = [...outgoing.values()].find(
        (item) =>
          item.message.conversationId === conversationId &&
          item.isCurrent() &&
          item.message.delivery === "queued",
      );
      if (!entry) return;
      updateOutgoing(entry, { delivery: "sending" });
      try {
        const saved = await sendStoredDmMessage(
          conversationId,
          entry.message.body,
          entry.message.share,
          { clientId: entry.message.clientId, replyToId: entry.replyToId, image: entry.image },
        );
        if (!entry.isCurrent()) {
          entry.reject(new Error("Account changed"));
          return;
        }
        updateOutgoing(entry, { ...saved, clientId: entry.message.clientId, delivery: "sent" });
        if (entry.preview) URL.revokeObjectURL(entry.preview);
        outgoing.delete(entry.message.clientId!);
        entry.resolve(saved);
      } catch (error) {
        if (!entry.isCurrent()) {
          entry.reject(error);
          return;
        }
        const status = (error as { status?: number }).status;
        const definite = status !== undefined && status >= 400 && status < 500 && status !== 408;
        updateOutgoing(entry, { delivery: definite ? "failed" : "uncertain" });
        entry.reject(error);
      }
    }
  } finally {
    // An old account's request must not release a newer account's sender.
    if (draining.get(conversationId) === owner) {
      draining.delete(conversationId);
      const next = [...outgoing.values()].find(
        (entry) =>
          entry.isCurrent() &&
          entry.message.conversationId === conversationId &&
          entry.message.delivery === "queued",
      );
      if (next) void drainOutgoing(conversationId);
    }
  }
}

export function sendDmMessage(
  conversationId: string,
  body: string,
  share?: DmShare,
  reply?: DmMessage,
  image?: { file: File; preview: string },
): Promise<DmMessage> {
  const clientId = crypto.randomUUID();
  const author = currentAuthor();
  if (!author) return Promise.reject(new Error("Sign in to send messages."));
  const message: DmMessage = {
    id: `pending:${clientId}`,
    clientId,
    conversationId,
    body,
    share,
    mine: true,
    at: new Date(
      Math.max(
        Date.now(),
        Date.parse(dmConversationById(conversationId)?.at ?? "") + 1 || 0,
        ...state.outbox.map((row) => Date.parse(row.at) + 1),
      ),
    ).toISOString(),
    reactions: [],
    sender: author
      ? {
          id: author.id,
          handle: author.handle ?? "",
          displayName: author.username || author.handle || "",
        }
      : null,
    image: image ? { url: image.preview, width: 0, height: 0 } : undefined,
    delivery: "queued",
    reply: reply
      ? {
          id: reply.id,
          body: reply.body,
          senderName: reply.sender?.displayName,
          deleted: reply.deleted,
        }
      : undefined,
  };
  return new Promise((resolve, reject) => {
    outgoing.set(clientId, {
      image: image?.file,
      preview: image?.preview,
      message,
      replyToId: reply?.id,
      isCurrent: captureSessionScope(),
      resolve,
      reject,
    });
    setState({ outbox: [...state.outbox, message] });
    void drainOutgoing(conversationId);
  });
}

/** Without idempotentSend an uncertain retry can post twice, so the caller must accept that risk. */
export function retryDmMessage(
  clientId: string,
  options: { allowDuplicate?: boolean } = {},
): Promise<DmMessage> {
  const entry = outgoing.get(clientId);
  const delivery = entry?.message.delivery;
  if (
    !entry ||
    !entry.isCurrent() ||
    (delivery !== "failed" && delivery !== "uncertain") ||
    (delivery === "uncertain" && !state.capabilities.idempotentSend && !options.allowDuplicate)
  )
    return Promise.reject(
      new Error("Refresh the conversation to check delivery before sending again."),
    );
  return new Promise((resolve, reject) => {
    entry.resolve = resolve;
    entry.reject = reject;
    updateOutgoing(entry, { delivery: "queued" });
    void drainOutgoing(entry.message.conversationId);
  });
}

export function discardDmMessage(clientId: string): void {
  const entry = outgoing.get(clientId);
  if (
    !entry ||
    !entry.isCurrent() ||
    (entry.message.delivery !== "failed" && entry.message.delivery !== "uncertain")
  )
    return;
  if (entry.preview) URL.revokeObjectURL(entry.preview);
  outgoing.delete(clientId);
  setState({ outbox: state.outbox.filter((message) => message.clientId !== clientId) });
}

export function acknowledgeDmMessages(messages: DmMessage[]): void {
  const ids = new Set(messages.map((message) => message.clientId).filter(Boolean));
  const serverIds = new Set(messages.map((message) => message.id));
  const acknowledged = state.outbox.filter(
    (message) => ids.has(message.clientId) || serverIds.has(message.id),
  );
  for (const message of acknowledged) {
    const entry = message.clientId ? outgoing.get(message.clientId) : undefined;
    const saved = messages.find((row) => row.clientId === message.clientId);
    if (entry && saved) {
      if (entry.preview) URL.revokeObjectURL(entry.preview);
      outgoing.delete(message.clientId!);
      entry.resolve(saved);
    }
  }
  if (acknowledged.length)
    setState({
      outbox: state.outbox.filter(
        (message) => !ids.has(message.clientId) && !serverIds.has(message.id),
      ),
    });
}

export async function saveDmReadReceipts(readReceipts: boolean): Promise<void> {
  const isCurrent = captureSessionScope();
  await setDmReadReceipts(readReceipts);
  if (isCurrent()) {
    inboxVersion++;
    setState({
      readReceipts,
      conversations: state.conversations.map((row) => ({ ...row, otherReadAt: undefined })),
    });
    await refreshDm({ silent: true, afterMutation: true });
  }
}

export function rememberDmConversation(conversation: DmConversation): void {
  openedConversations.set(conversation.id, conversation);
  setState({
    conversations: state.conversations.map((row) =>
      row.id === conversation.id ? conversation : row,
    ),
  });
}

export async function hideDmConversation(conversationId: string): Promise<{ ok: boolean }> {
  const isCurrent = captureSessionScope();
  const result = await hideConversation(conversationId);
  if (isCurrent()) {
    inboxVersion++;
    openedConversations.delete(conversationId);
    const conversations = state.conversations.filter((row) => row.id !== conversationId);
    setState({
      conversations,
      unread: conversations.reduce((total, row) => total + row.unread, 0),
    });
    await refreshDm({ silent: true, afterMutation: true });
  }
  return result;
}

function notifyIncoming(event: DmIncoming): void {
  for (const fn of incomingListeners) fn(event);
}

function detectIncoming(rows: DmConversation[]): void {
  const seen = new Set<string>();
  for (const conv of rows) {
    seen.add(conv.id);
    const last = conv.lastMessage;
    const prev = lastSeenMessage.get(conv.id);
    if (last) lastSeenMessage.set(conv.id, last.id);
    if (!initialLoaded || !last || last.mine) continue;
    // A new message id is enough; a conversation that first appears already unread
    // is a genuinely new thread, not a replay of old history.
    if (prev ? prev !== last.id : conv.unread > 0)
      notifyIncoming({ conversation: conv, message: last });
  }
  for (const id of lastSeenMessage.keys()) {
    if (!seen.has(id)) lastSeenMessage.delete(id);
  }
}

function resetDmSession(): void {
  for (const entry of outgoing.values()) {
    if (entry.preview) URL.revokeObjectURL(entry.preview);
    entry.reject(new Error("Account changed"));
  }
  outgoing.clear();
  draining.clear();
  inboxVersion++;
  inboxController?.abort();
  inboxController = null;
  inFlight = null;
  openedConversations.clear();
  initialLoaded = false;
  lastSeenMessage.clear();
  clearDmDrafts();
  isStoreSessionCurrent = captureSessionScope();
  setState({
    authed: !!currentAuthor(),
    conversations: [],
    unread: 0,
    loading: false,
    error: null,
    outbox: [],
    capabilities: {},
    readReceipts: true,
  });
}

export async function refreshDm(
  opts: { silent?: boolean; signal?: AbortSignal; afterMutation?: boolean } = {},
): Promise<void> {
  if (!isStoreSessionCurrent()) resetDmSession();
  if (!currentAuthor()) {
    openedConversations.clear();
    initialLoaded = false;
    lastSeenMessage.clear();
    setState({ authed: false, conversations: [], unread: 0, loading: false, error: null });
    return;
  }
  if (inFlight) {
    if (opts.afterMutation) {
      const isCurrent = captureSessionScope();
      return inFlight.then(() => {
        if (isCurrent()) return refreshDm({ ...opts, afterMutation: false });
      });
    }
    return inFlight;
  }
  const version = inboxVersion;
  const isCurrent = captureSessionScope();
  if (!opts.silent) setState({ loading: true, error: null });
  const controller = new AbortController();
  inboxController = controller;
  const signal = opts.signal
    ? AbortSignal.any([controller.signal, opts.signal])
    : controller.signal;
  const request = listDmConversations(signal)
    .then((res) => {
      if (signal.aborted || !isCurrent() || version !== inboxVersion) return;
      if (!currentAuthor()) {
        initialLoaded = false;
        lastSeenMessage.clear();
        setState({ authed: false, conversations: [], unread: 0, loading: false, error: null });
        return;
      }
      const conversations = Array.isArray(res.conversations) ? res.conversations : [];
      for (const conversation of conversations) {
        if (openedConversations.has(conversation.id))
          openedConversations.set(conversation.id, conversation);
      }
      const unread = Number(res.unread) || 0;
      detectIncoming(conversations);
      initialLoaded = true;
      setState({
        authed: true,
        conversations,
        unread,
        loading: false,
        error: null,
        capabilities: res.capabilities ?? {},
        readReceipts: res.readReceipts !== false,
      });
    })
    .catch((err: unknown) => {
      if (signal.aborted || !isCurrent() || version !== inboxVersion) return;
      if ((err as { name?: string }).name === "AbortError") return;
      setState({
        loading: false,
        error: err instanceof Error ? err.message : "Messages could not be loaded.",
      });
    })
    .finally(() => {
      if (inFlight === request) {
        inFlight = null;
        inboxController = null;
        if (signal.aborted) setState({ loading: false });
      }
    });
  inFlight = request;
  return request;
}

// Account isolation belongs to the shared store, including when polling is not mounted.
subscribeAuthor(() => {
  if (isStoreSessionCurrent()) return;
  resetDmSession();
  if (stopPolling) void refreshDm();
});

/** Idempotent process-wide polling. The launcher owns the mount for the app's lifetime. */
export function startDmPolling(): () => void {
  if (stopPolling) return stopPolling;

  void refreshDm();
  const tick = () => {
    if (document.hidden) return;
    void refreshDm({ silent: true });
  };
  const timer = window.setInterval(tick, POLL_MS);
  const onVisible = () => {
    if (!document.hidden) void refreshDm({ silent: true });
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", tick);

  stopPolling = () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", tick);
    stopPolling = null;
  };
  return stopPolling;
}

/** A navigation or share surface can ask the launcher to open without prop drilling. */
const openRequests = new Set<(conversationId?: string) => void>();

export function requestOpenDm(conversationId?: string): void {
  for (const fn of openRequests) fn(conversationId);
}

export function subscribeOpenDm(fn: (conversationId?: string) => void): () => void {
  openRequests.add(fn);
  return () => {
    openRequests.delete(fn);
  };
}
