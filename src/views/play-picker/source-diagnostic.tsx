import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Facts } from "@/components/facts";
import { useT } from "@/lib/i18n";
import type { PipelineResult } from "@/lib/streams/pipeline";
import type { Stream } from "@/lib/streams/types";
import { startsAtOnce } from "./modern/modern-rules";

export function SourceDiagnostic({ result }: { result: PipelineResult }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const counts = useMemo(() => {
    const fromRaw: Stream[] = [...result.raw.library, ...result.raw.addon];
    const all: Stream[] = fromRaw.length > 0 ? fromRaw : result.picker.all;
    const m = new Map<string, number>();
    for (const s of all) {
      const key = s.addonName ?? s.addonId ?? "";
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [result]);
  const totalRaw = counts.reduce((a, [, n]) => a + n, 0);
  const ready = result.picker.all.filter(startsAtOnce).length;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center gap-2 self-start text-[12px] text-ink-muted transition-colors hover:text-ink"
      >
        <span className="font-semibold text-ink-muted">
          {t("{ready} ready to start at once", { ready })}
        </span>
        <span className="text-ink-subtle/40">·</span>
        <span>
          {counts.length === 1
            ? t("{total} found across 1 source", { total: totalRaw })
            : t("{total} found across {n} sources", { total: totalRaw, n: counts.length })}
        </span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          className={`transition-transform ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      {expanded && (
        <Facts className="gap-y-1 text-[11px] text-ink-muted">
          <span>{t("{n} kept after dedupe", { n: result.picker.all.length })}</span>
          {counts.length === 0 ? (
            <span className="text-ink-muted">{t("no sources returned anything")}</span>
          ) : (
            counts.map(([name, n]) => (
              <span key={name || "__unknown"}>
                {name || t("Unknown")} {n}
              </span>
            ))
          )}
        </Facts>
      )}
    </div>
  );
}
