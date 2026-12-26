import type { RemoteCommand } from "./protocol";

type ChapterScopedCommand = Extract<RemoteCommand, { scope?: string }>;

export function isChapterScopedCommand(command: RemoteCommand): command is ChapterScopedCommand {
  switch (command.action) {
    case "mangaTurnPage":
    case "mangaSetPage":
    case "mangaJumpChapter":
    case "mangaPan":
    case "mangaFlipProgress":
    case "mangaFlipEnd":
    case "mangaDownloadPage":
    case "mangaBookmark":
    case "mangaJumpBookmark":
    case "mangaBookmarkRemove":
    case "mangaCloseReader":
      return true;
    default:
      return false;
  }
}

export function readingScope(mangaId: string, chapterId: string, generation?: string): string {
  return JSON.stringify(
    generation === undefined ? [mangaId, chapterId] : [mangaId, chapterId, generation],
  );
}

type Anchor = { page: number; fraction?: number };

/** Offline edits can be replayed only if the shared reading position did not
 * change while this device was disconnected. Prefer the host on conflicts. */
export function canReplayReadingPosition(base: Anchor, current: Anchor): boolean {
  return (
    base.page === current.page &&
    (base.fraction === current.fraction ||
      (base.fraction !== undefined &&
        current.fraction !== undefined &&
        Math.abs(base.fraction - current.fraction) < 0.015))
  );
}

/** A desktop preview is hidden until the last requesting device releases it. */
export class RemoteReadingDevices {
  private readonly requests = new Set<number>();
  get hidden() {
    return this.requests.size > 0;
  }
  setHidden(clientId: number, hidden: boolean): boolean {
    const before = this.hidden;
    if (hidden) this.requests.add(clientId);
    else this.requests.delete(clientId);
    return before !== this.hidden;
  }
  release(clientId: number): boolean {
    return this.setHidden(clientId, false);
  }
  clear() {
    this.requests.clear();
  }
}
