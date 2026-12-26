import { currentAuthor } from "@/lib/theme-auth";

export type OwnProfileFields = {
  handle?: string;
  isOwner?: boolean;
  shareActivity?: boolean;
  private?: boolean;
};

type Sink = (summary: OwnProfileFields) => boolean;
let sink: Sink | null = null;
let sequence = 0;
const accepted = new Map<string, number>();

export function ownProfileWriteStart() {
  return { account: currentAuthor()?.id, sequence: ++sequence };
}

export function foldHandle(handle: string): string {
  return handle
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .toLowerCase();
}

/** Taken before a profile read is sent; a read that started before the latest write is stale. */
export function ownProfileReadStart(): number {
  return accepted.get(currentAuthor()?.id ?? "") ?? 0;
}

/** Profile reads report here without importing the sharing store, which depends on the session layer. */
export function reportOwnProfileRead(summary: OwnProfileFields, startedAt: number): void {
  if (startedAt === ownProfileReadStart()) sink?.(summary);
}

/** Order replies by dispatch, even when an older mutation finishes last. */
export function reportOwnProfileWrite(
  summary: OwnProfileFields,
  started = ownProfileWriteStart(),
): boolean {
  if (started.account !== currentAuthor()?.id || started.sequence < ownProfileReadStart()) {
    return false;
  }
  const informative = summary.shareActivity !== undefined || summary.private === true;
  if (sink?.(summary) && informative && started.account) {
    accepted.set(started.account, started.sequence);
  }
  return true;
}

export function setOwnProfileSink(next: Sink | null): void {
  sink = next;
}
