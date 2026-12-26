import { changeSession, ownerOf, readProfileSession } from "@/lib/auth";
import { StremioRefusal, getUser } from "@/lib/stremio";
import { postSecret, SecretRequestError, type Scope } from "./secret-api";
import { readNote, writeNote, type SignIn } from "./secret-edits";

export type StremioRow = { profile: string; userId: string; authKey: string; savedAt: number };

export async function syncStremio(
  scope: Scope,
  id: string,
  profile: string,
  shared: boolean,
  remote: StremioRow | undefined,
  on: boolean,
  unlink: () => void,
) {
  const note = readNote<SignIn>(id, "stremio");
  const local = readProfileSession(id);
  const { account } = scope;
  if (note.signedOut || !scope.current()) return;
  if (!local && remote && note.account === account) {
    if (remote.savedAt <= (note.refusedRevision ?? 0)) return;
    if (note.refusedUserId && note.refusedUserId !== remote.userId) return;
  }
  if (local && note.account && note.account !== account) return;
  const current = () =>
    scope.current() &&
    readProfileSession(id)?.authKey === local?.authKey &&
    !readNote<SignIn>(id, "stremio").signedOut;
  if (!on) {
    if (local) writeNote(id, "stremio", { account });
    return;
  }
  if (local) {
    if (shared) return;
    if (note.edited || !remote) {
      if (!note.edited && note.revision) return;
      try {
        const { revision } = await postSecret<{ revision: number }>(
          scope,
          "stremio/sessions",
          "save",
          {
            profile,
            authKey: local.authKey,
            onlyIfEmpty: !note.edited,
          },
        );
        if (current()) writeNote(id, "stremio", { account, revision });
        return;
      } catch (error) {
        // A rejected upload still needs confirmation from Stremio on this device.
        if (!(error instanceof SecretRequestError) || error.status !== 422 || !current())
          throw error;
      }
    }
    if (!note.account) writeNote(id, "stremio", { account });
    try {
      await getUser(local.authKey);
      return;
    } catch (error) {
      if (!(error instanceof StremioRefusal)) throw error;
    }
    if (!current()) return;
  }
  function refused(revision = note.revision ?? 0) {
    if (!current()) return;
    writeNote(id, "stremio", {
      account,
      refusedRevision: revision,
      refusedUserId: local?.user._id ?? remote?.userId,
    });
    if (!local) return;
    changeSession(id, null);
    window.dispatchEvent(new Event("harbor:session-restored"));
  }
  if (!remote || (local && remote.userId !== local.user._id)) {
    if (local) refused();
    return;
  }
  try {
    const user = await ownerOf(remote.authKey);
    if (!current() || user._id !== remote.userId) return;
    if (shared) unlink();
    changeSession(id, { authKey: remote.authKey, user });
    writeNote(id, "stremio", { account, revision: remote.savedAt, restored: true });
    window.dispatchEvent(new Event("harbor:session-restored"));
  } catch (error) {
    if (!(error instanceof StremioRefusal)) throw error;
    if (!current()) return;
    refused(remote.savedAt);
    await postSecret(scope, "stremio/sessions", "remove", { profile }, remote.savedAt);
  }
}
