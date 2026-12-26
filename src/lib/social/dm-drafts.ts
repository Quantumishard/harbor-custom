import type { DmMessage } from "./dm";

// An unsent message per conversation: its text, the message it answers and the picture it holds,
// so closing or minimizing Messages does not throw it away. Held in memory only: it is gone when
// Harbor closes or the account changes. A picture's preview lives as long as its draft.
export type DmDraft = {
  text: string;
  replyTo: DmMessage | null;
  image: { file: File; preview: string } | null;
};

const EMPTY: DmDraft = { text: "", replyTo: null, image: null };
const drafts = new Map<string, DmDraft>();

export function dmDraft(conversationId: string): DmDraft {
  return drafts.get(conversationId) ?? EMPTY;
}

export function rememberDmDraft(conversationId: string, draft: DmDraft): void {
  if (draft.text || draft.replyTo || draft.image) drafts.set(conversationId, draft);
  else drafts.delete(conversationId);
}

export function clearDmDrafts(): void {
  for (const draft of drafts.values()) {
    if (draft.image) URL.revokeObjectURL(draft.image.preview);
  }
  drafts.clear();
}
