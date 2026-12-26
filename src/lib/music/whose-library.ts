import { invoke } from "@tauri-apps/api/core";
import { activeProfileIsPrimary, activeScopedProfileId } from "@/lib/active-profile-id";
import { t } from "@/lib/i18n";

/** The library of whoever is there. The first person on this PC has the one without a name. */
export function musicLibraryName(): string | null {
  return activeProfileIsPrimary() ? null : activeScopedProfileId();
}

/** The name under which whoever is there keeps a list of theirs next to the library. */
export function inOwnName(list: string): string {
  const whose = musicLibraryName();
  return whose ? `${list}.${whose}` : list;
}

/** Somebody else has music open by now, so this went no further. */
export class AnotherListener extends Error {
  override name = "AnotherListener";

  constructor() {
    super(t("music.library.anotherListener"));
  }
}

let opened: { name: string | null | undefined; ready: Promise<unknown> } | null = null;
let openTheirs: () => void = () => {};

/** Only one library is open at a time, and every command goes into that one. The player opens it. */
export function openMusicLibrary<T>(name: string | null, ready: Promise<T>): Promise<T> {
  const now: NonNullable<typeof opened> = { name, ready };
  opened = now;
  // It may still be the one before that is open, so nothing goes into it until this has worked.
  ready.catch(() => (now.name = undefined));
  return ready;
}

/** `open` opens the library of whoever is there. */
export function onMusicLibraryNeeded(open: () => void): void {
  openTheirs = open;
}

/** A command for the library `whose`, by default that of whoever is there. */
export async function inMusicLibrary<T>(
  command: string,
  args?: Record<string, unknown>,
  whose = musicLibraryName(),
): Promise<T> {
  if (opened && opened.name !== whose && whose === musicLibraryName()) openTheirs();
  // While one opens, somebody else may be chosen, so that the next one has to open first.
  for (let last = null; opened && opened !== last;) {
    last = opened;
    await last.ready;
  }
  if (opened && opened.name !== whose) throw new AnotherListener();
  return invoke<T>(command, args);
}

/** What the library of whoever is there holds, and nothing once somebody else is there. */
export async function readMusicLibrary<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const whose = musicLibraryName();
  const found = await inMusicLibrary<T>(command, args, whose);
  if (musicLibraryName() !== whose) throw new AnotherListener();
  return found;
}
