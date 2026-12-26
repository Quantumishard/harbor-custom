import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Copy } from "@/components/icons/music-icons";
import { copyText } from "@/lib/clipboard-text";
import { useT } from "@/lib/i18n";
import { getMusicState } from "@/lib/music/player";
import { SECONDARY_BUTTON } from "./music-connections/buttons";

type DiagnosticContext = { failure?: string | null; connector?: string | null };

export function MusicPlaybackDiagnostics({
  context,
  compact = false,
}: {
  context?: DiagnosticContext;
  compact?: boolean;
}) {
  const t = useT();
  const inFlight = useRef(false);
  const [diagnostics, setDiagnostics] = useState<{
    status: "idle" | "copying" | "copied" | "failed";
    report?: string;
  }>({ status: "idle" });

  const copyDiagnostics = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setDiagnostics({ status: "copying" });
    let report: string | undefined;
    try {
      // Read the live player at click time, rather than subscribing the Sources page
      // to every playback position update. Recovery supplies the failed track instead.
      const state = context ? null : getMusicState();
      report = await invoke<string>("music_playback_diagnostics", {
        failure: context
          ? (context.failure ?? "")
          : state?.phase === "error"
            ? (state.error ?? "")
            : "",
        connector: context ? (context.connector ?? null) : (state?.current?.connectorId ?? null),
      });
      const copied = await copyText(report);
      setDiagnostics({ status: copied ? "copied" : "failed", report });
    } catch {
      setDiagnostics({ status: "failed", report });
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <div className={compact ? "mt-2" : "min-w-0"}>
      <button
        type="button"
        disabled={diagnostics.status === "copying"}
        onClick={() => void copyDiagnostics()}
        className={
          compact
            ? "inline-flex min-h-9 items-center gap-2 text-xs text-ink underline-offset-4 hover:underline disabled:opacity-50"
            : SECONDARY_BUTTON
        }
      >
        {!compact && <Copy size={16} aria-hidden="true" />}
        {t("music.recovery.copyDiagnostics")}
      </button>
      <p role="status" className="text-xs leading-relaxed text-ink-muted">
        {diagnostics.status === "copied"
          ? t("music.recovery.diagnosticsCopied")
          : diagnostics.status === "failed"
            ? t("music.recovery.diagnosticsFailed")
            : diagnostics.status === "copying"
              ? t("music.recovery.diagnosticsCollecting")
              : null}
      </p>
      {diagnostics.status === "failed" && diagnostics.report && (
        <textarea
          readOnly
          aria-label={t("music.recovery.copyDiagnostics")}
          value={diagnostics.report}
          onFocus={(event) => event.currentTarget.select()}
          className="mt-2 h-24 w-full rounded-md bg-canvas p-2 font-mono text-xs text-ink"
        />
      )}
    </div>
  );
}
