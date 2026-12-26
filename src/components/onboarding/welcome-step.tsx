import { ArrowRight, Check, Loader2 } from "lucide-react";
import { Suspense, lazy, useState, useSyncExternalStore } from "react";
import { HarborMark } from "@/components/icons/harbor-mark";
import { useT } from "@/lib/i18n";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";

const HarborAccountDialog = lazy(() =>
  import("@/views/account/harbor-account-dialog").then((m) => ({ default: m.HarborAccountDialog })),
);

type Progress = { waiting: boolean; services: string[] };

export function WelcomeStep(progress: Progress) {
  const t = useT();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-ink">
          <HarborMark className="h-12 w-12 shrink-0" />
          <span
            className="font-display text-[44px] font-medium leading-none tracking-tight"
            style={{ transform: "translateY(2px)" }}
          >
            Harb
            <span
              className="inline-block"
              style={{ transform: "rotate(7deg)", transformOrigin: "50% 65%" }}
            >
              o
            </span>
            r
          </span>
        </div>
        <p className="text-[15.5px] leading-relaxed text-ink-muted">
          {t(
            "A client for the Stremio protocol. Two minutes to set up; most of it optional. You stay in control of every key.",
          )}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-3 pt-2">
        <Bullet title={t("Current")}>
          {t("Trending, in theaters, what's on every streamer.")}
        </Bullet>
        <Bullet title={t("Yours")}>{t("Your Stremio library + addons sync in untouched.")}</Bullet>
        <Bullet title={t("Quiet")}>{t("You choose your sources. No bundled keys.")}</Bullet>
      </div>
      <HarborAccount {...progress} />
    </div>
  );
}

function HarborAccount({ waiting, services }: Progress) {
  const t = useT();
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor);
  const [open, setOpen] = useState(false);
  const detail = t("sync.setupHint");
  if (author && !open) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-edge-soft bg-canvas/60 p-4">
        <Label
          title={t("Signed in as {name}", { name: author.handle || author.username })}
          detail={waiting ? t("Bringing your things over") : services.join(" · ") || detail}
        />
        {waiting ? (
          <Loader2 size={18} className="shrink-0 animate-spin text-accent" />
        ) : (
          <Check size={18} strokeWidth={2.4} className="shrink-0 text-accent" />
        )}
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-3 rounded-xl border border-edge-soft bg-canvas/60 p-4 text-start transition-colors hover:bg-raised"
      >
        <Label title={t("Sign in to Harbor")} detail={detail} />
        <ArrowRight size={18} className="dir-icon shrink-0 text-ink-subtle" />
      </button>
      {open && (
        <Suspense fallback={null}>
          <HarborAccountDialog onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

function Label({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-[14px] font-semibold text-ink">{title}</span>
      <span role="status" className="text-[12.5px] leading-snug text-ink-muted">
        {detail}
      </span>
    </span>
  );
}

function Bullet({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-edge-soft bg-canvas/60 p-4">
      <span className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-ink">
        {title}
      </span>
      <span className="text-[12.5px] leading-snug text-ink-muted">{children}</span>
    </div>
  );
}
