import { Camera, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { useProfiles } from "@/lib/profiles";
import { removeAvatar, uploadAvatar } from "@/lib/social/avatar";
import { fileToAvatarWebp } from "@/lib/social/avatar-image";
import { markAvatarSynced } from "@/lib/account/avatar-sync";
import { captureSessionScope, currentAuthor } from "@/lib/theme-auth";
import { Avatar } from "./profile-bits";
import type { ProfileSummary } from "./profile-types";

export function ProfileMedia({
  summary,
  onSaved,
}: {
  summary: ProfileSummary;
  onSaved: (next: ProfileSummary) => void;
}) {
  const t = useT();
  const { activeProfile, updateProfile } = useProfiles();
  const [avatarUrl, setAvatarUrl] = useState(
    summary.avatarUrl || currentAuthor()?.avatar || undefined,
  );
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [draft, setDraft] = useState<{ blob: Blob; url: string }>();
  const [error, setError] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const profileId = useRef(activeProfile?.id);
  profileId.current = activeProfile?.id;
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(
    () => () => {
      if (draft) URL.revokeObjectURL(draft.url);
    },
    [draft],
  );
  useEffect(() => {
    generation.current++;
    setAvatarUrl(summary.avatarUrl || currentAuthor()?.avatar || undefined);
    setDraft(undefined);
    setPreparing(false);
    setBusy(false);
    setError(undefined);
  }, [summary.avatarUrl, summary.handle, activeProfile?.id]);

  const pickAvatar = async (file?: File) => {
    if (!file || busy) return;
    const request = ++generation.current;
    const isCurrent = captureSessionScope();
    setPreparing(true);
    setError(undefined);
    try {
      const blob = await fileToAvatarWebp(file);
      if (request === generation.current && isCurrent())
        setDraft({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      if (request === generation.current && isCurrent()) setError(t((e as Error).message));
    } finally {
      if (request === generation.current) setPreparing(false);
    }
  };
  const save = async (remove = false) => {
    if (busy || preparing || (!remove && !draft)) return;
    const isCurrent = captureSessionScope();
    const targetProfile = activeProfile?.id;
    const request = generation.current;
    setBusy(true);
    setError(undefined);
    try {
      const result = remove ? await removeAvatar() : await uploadAvatar(draft!.blob);
      if (!isCurrent() || profileId.current !== targetProfile || request !== generation.current)
        return;
      const next = result.avatarUrl ?? null;
      if (!remove && !next) throw new Error("Could not update photo.");
      setAvatarUrl(next ?? undefined);
      if (activeProfile) updateProfile(activeProfile.id, { avatar: next });
      markAvatarSynced(next);
      setDraft(undefined);
      onSaved({ ...summary, avatarUrl: next ?? undefined });
    } catch (e) {
      if (isCurrent() && request === generation.current)
        setError(t((e as Error).message || "Could not update photo."));
    } finally {
      if (isCurrent() && request === generation.current) setBusy(false);
    }
  };
  return (
    <div className="space-y-3" aria-busy={busy || preparing}>
      <div className="text-[13.5px] font-medium text-ink">{t("Profile picture")}</div>
      <div className="flex items-center gap-4">
        <Avatar src={draft?.url ?? avatarUrl} size={72} alias={summary.alias} />
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy || preparing}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-elevated px-3 text-[13px] font-medium text-ink ring-1 ring-edge-soft hover:bg-raised disabled:opacity-50"
            >
              <Camera size={15} />
              {t(preparing ? "Preparing image…" : "Upload photo")}
            </button>
            {draft && (
              <>
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={busy || preparing}
                  className="min-h-9 rounded-md bg-ink px-3 text-[13px] font-medium text-canvas disabled:opacity-50"
                >
                  {t(busy ? "Saving…" : "Save photo")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDraft(undefined)}
                  className="min-h-9 rounded-md px-3 text-[13px] text-ink-muted hover:bg-elevated disabled:opacity-50"
                >
                  {t("Cancel")}
                </button>
              </>
            )}
            {avatarUrl && !draft && (
              <button
                type="button"
                onClick={() => void save(true)}
                disabled={busy || preparing}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-ink-muted hover:text-danger disabled:opacity-50"
              >
                <Trash2 size={15} />
                {t(busy ? "Saving…" : "Remove")}
              </button>
            )}
          </div>
          <span className="text-[12px] text-ink-subtle">
            {t("PNG, JPG, WebP, or GIF · up to 8 MB.")}
          </span>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void pickAvatar(file);
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
