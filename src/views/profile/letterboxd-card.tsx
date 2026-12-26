import { ExternalLink, Settings2 } from "lucide-react";
import letterboxdLogo from "@/assets/addon-logos/letterboxd.png";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";
import { openLinkOut } from "@/lib/social/link-out";
import { useLetterboxd } from "@/lib/letterboxd/use-letterboxd";

const CENTERED = "flex flex-col items-center gap-3.5 px-5 py-5 text-center";

function profileUrlFor(username: string): string {
  return `https://letterboxd.com/${encodeURIComponent(username)}/`;
}

function LetterboxdMark({ size }: { size: number }) {
  return (
    <img
      src={letterboxdLogo}
      alt=""
      draggable={false}
      className="shrink-0 object-contain ring-1 ring-edge-soft"
      style={{ width: size, height: size, borderRadius: Math.max(6, Math.round(size * 0.26)) }}
    />
  );
}

function Identity({ username }: { username: string }) {
  const t = useT();
  const url = profileUrlFor(username);
  return (
    <button
      type="button"
      onClick={() => openLinkOut(url)}
      aria-label={t("Open Letterboxd profile")}
      className="group flex min-h-[86px] w-full shrink-0 items-center gap-3.5 bg-canvas/40 px-4 text-start transition-colors hover:bg-canvas/70"
    >
      <LetterboxdMark size={54} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-[19px] leading-tight text-ink">
          {username}
        </span>
      </span>
      <ExternalLink
        size={15}
        className="shrink-0 text-ink-subtle opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      />
    </button>
  );
}

function Shell({ hideTitle, children }: { hideTitle?: boolean; children: React.ReactNode }) {
  const t = useT();
  return (
    <section
      aria-label={t("Letterboxd")}
      className="overflow-hidden rounded-lg bg-surface ring-1 ring-edge-soft"
    >
      {!hideTitle && (
        <div className="flex items-center gap-2 px-4 pb-3 pt-4 text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-subtle">
          <LetterboxdMark size={20} /> {t("Letterboxd")}
        </div>
      )}
      <div className="flex min-h-[172px] flex-col justify-center">{children}</div>
    </section>
  );
}

/** Built from the username in Settings for the profile owner; nothing is uploaded. */
export function LetterboxdCard({ hideTitle }: { hideTitle?: boolean }) {
  const t = useT();
  const { openSettings } = useView();
  const { username } = useLetterboxd();

  if (!username) {
    return (
      <Shell hideTitle={hideTitle}>
        <div className={CENTERED}>
          <LetterboxdMark size={44} />
          <p className="text-[13.5px] leading-relaxed text-ink-muted">
            {t("Add your Letterboxd username to link your profile here.")}
          </p>
          <button
            type="button"
            onClick={() => openSettings("letterboxd")}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-ink px-4 text-[14px] font-semibold text-canvas transition-transform hover:scale-[1.02] active:scale-[0.97]"
          >
            <Settings2 size={16} strokeWidth={2.2} /> {t("Open settings")}
          </button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell hideTitle={hideTitle}>
      <Identity username={username} />
    </Shell>
  );
}
