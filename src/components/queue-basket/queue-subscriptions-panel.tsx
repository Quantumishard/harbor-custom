import { useEffect, useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { removeQueueSubscriptions, useQueueSubscriptions, queueScope } from "@/lib/queue";
import { Poster } from "@/components/poster";
import { X } from "lucide-react";

export function QueueSubscriptionsPanel() {
  const t = useT();
  const subscriptions = useQueueSubscriptions();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [error, setError] = useState("");
  const owner = queueScope();
  useEffect(() => {
    setSelected(new Set());
    setQuery("");
    setError("");
  }, [owner]);
  const filtered = useMemo(
    () =>
      subscriptions.filter((entry) =>
        entry.meta.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      ),
    [subscriptions, query],
  );
  const remove = (ids: string[]) => {
    try {
      removeQueueSubscriptions(ids);
      setSelected(new Set());
      setError("");
    } catch {
      setError(t("Could not save your changes. Try again."));
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-3">
      <p className="text-xs leading-relaxed text-ink-subtle">
        {t(
          "New episodes are added while Harbor is open. Removing a show here keeps episodes already in your queue.",
        )}
      </p>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("Search auto-added shows")}
        aria-label={t("Search auto-added shows")}
        className="w-full rounded-lg border border-edge bg-surface p-2 text-sm text-ink"
      />
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <button
          type="button"
          onClick={() => setSelected(new Set(filtered.map((entry) => entry.id)))}
          disabled={!filtered.length}
          className="rounded px-1 py-1 text-ink-muted hover:text-ink disabled:opacity-40"
        >
          {t("Select visible")}
        </button>
        <button
          type="button"
          disabled={selected.size === 0}
          onClick={() => remove([...selected])}
          className="text-danger disabled:opacity-40"
        >
          {t("Remove selected")} ({selected.size})
        </button>
        <button
          type="button"
          disabled={subscriptions.length === 0}
          onClick={() => remove(subscriptions.map((entry) => entry.id))}
          className="rounded px-1 py-1 text-ink-subtle hover:text-danger disabled:opacity-40"
        >
          {t("Remove all")}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <ul className="min-h-0 flex-1 divide-y divide-edge-soft overflow-y-auto">
        {filtered.map((entry) => (
          <li key={entry.id} className="flex items-center gap-3 py-2.5">
            <input
              type="checkbox"
              aria-label={t("Select {title}", { title: entry.meta.name })}
              checked={selected.has(entry.id)}
              onChange={(event) =>
                setSelected((previous) => {
                  const next = new Set(previous);
                  if (event.target.checked) next.add(entry.id);
                  else next.delete(entry.id);
                  return next;
                })
              }
            />
            <div className="h-12 w-8 shrink-0 overflow-hidden rounded bg-elevated">
              <Poster
                src={entry.meta.poster}
                seed={entry.meta.name}
                ratio="portrait"
                className="rounded"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p
                className="line-clamp-2 break-words text-sm font-medium leading-snug"
                dir="auto"
                title={entry.meta.name}
              >
                {entry.meta.name || entry.meta.id}
              </p>
              {entry.meta.releaseInfo && (
                <p className="mt-1 text-xs text-ink-subtle" dir="auto">
                  {entry.meta.releaseInfo}
                </p>
              )}
            </div>
            <button
              type="button"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-subtle hover:bg-elevated hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={`${t("Remove")} ${entry.meta.name || entry.meta.id}`}
              title={t("Remove")}
              onClick={() => remove([entry.id])}
            >
              <X size={15} aria-hidden />
            </button>
          </li>
        ))}
        {filtered.length === 0 && (
          <li className="py-8 text-center text-sm text-ink-subtle">
            {t(
              subscriptions.length
                ? "No matching shows."
                : "No shows are set to add new episodes automatically.",
            )}
          </li>
        )}
      </ul>
    </div>
  );
}
