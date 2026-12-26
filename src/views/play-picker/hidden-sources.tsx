import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import type { Rejection } from "@/lib/streams/trust";
import { groupRejections } from "./picker-utils";
import { useRejectionWords } from "./use-rejection-words";

/** One quiet line for what Harbor left out of a list that has sources. */
export function HiddenSources({
  rejected,
  onShowAll,
}: {
  rejected: Rejection[];
  onShowAll: () => void;
}) {
  const t = useT();
  const nameOf = useRejectionWords();
  const groups = useMemo(() => groupRejections(rejected), [rejected]);
  if (groups.length === 0) return null;
  const count = groups.reduce((sum, group) => sum + group.count, 0);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-muted">
      <p>
        <span className="font-semibold text-ink">{t("{n} hidden", { n: count })}</span>
        {groups.map((group) => ` · ${group.count} ${nameOf(group.label)}`).join("")}
      </p>
      <button
        type="button"
        onClick={onShowAll}
        className="rounded-full px-2 py-1 font-semibold text-ink-muted underline-offset-4 transition-colors hover:text-ink hover:underline"
      >
        {t("Show everything anyway")}
      </button>
    </div>
  );
}
