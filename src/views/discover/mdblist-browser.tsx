import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useSettings } from "@/lib/settings";
import { useSectionBack } from "@/lib/section-back";
import { useT } from "@/lib/i18n";
import { randomUuid } from "@/lib/uuid";
import { discoverLists, type DirectoryList } from "@/lib/providers/mdblist-discovery";
import { GroupListRow } from "../library/groups/group-list-row";
import { groupButtonClass as button } from "../library/groups/group-editor";

const sorts = [
  ["rank", "As listed"],
  ["title", "Title"],
  ["released", "games.release"],
  ["added", "Date added"],
  ["score", "MDBList"],
  ["imdbrating", "IMDb"],
  ["imdbvotes", "IMDb votes"],
  ["tmdbpopular", "TMDB popularity"],
  ["letterrating", "Letterboxd"],
  ["rtomatoes", "Rotten Tomatoes"],
  ["metacritic", "Metacritic"],
  ["runtime", "Runtime"],
];
const field =
  "min-w-0 rounded-xl border border-edge bg-canvas px-4 py-2 text-sm text-ink focus:border-ink";

function Preview({ list, back }: { list: DirectoryList; back: () => void }) {
  const t = useT();
  const { settings, update } = useSettings();
  const [sort, setSort] = useState(
    { recent: "added", title: "title", year: "released" }[settings.librarySort] ?? "rank",
  );
  const [order, setOrder] = useState<"asc" | "desc">(
    sort === "title" || sort === "rank" ? "asc" : "desc",
  );
  const [title, setTitle] = useState("");
  const [draft, setDraft] = useState("");
  const options = useMemo(() => ({ sort, order, title }), [sort, order, title]);
  const existing = settings.libraryGroups.find(
    (g) => g.lists.length === 1 && g.lists[0].url === list.url,
  );
  function save(pin: boolean) {
    const name = list.name.slice(0, 100);
    const group = {
      id: randomUuid(),
      name,
      pinnedToHome: pin,
      lists: [{ id: randomUuid(), name, url: list.url }],
    };
    update({
      libraryGroups: existing
        ? settings.libraryGroups.map((g) =>
            g.id === existing.id ? { ...g, pinnedToHome: pin } : g,
          )
        : [...settings.libraryGroups, group],
    });
  }
  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setTitle(draft.trim());
          }}
        >
          <input
            type="search"
            className={field}
            aria-label={t("Title")}
            placeholder={t("Title")}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (!e.target.value) setTitle("");
            }}
          />
          <button className={button} aria-label={t("Search")}>
            <Search size={16} />
          </button>
        </form>
        <select
          aria-label={t("games.dock.sort")}
          className={field}
          value={sort}
          onChange={(e) => {
            const value = e.target.value;
            setSort(value);
            setOrder(value === "rank" || value === "title" ? "asc" : "desc");
          }}
        >
          {sorts.map(([key, label]) => (
            <option key={key} value={key}>
              {t(label)}
            </option>
          ))}
        </select>
        <button className={button} onClick={() => setOrder(order === "asc" ? "desc" : "asc")}>
          {order === "asc" ? t("Ascending") : t("Descending")}
        </button>
        <button className={button + " ms-auto"} disabled={!!existing} onClick={() => save(false)}>
          {existing ? t("Saved") : t("Save to My Groups")}
        </button>
        <button className={button} disabled={!!existing?.pinnedToHome} onClick={() => save(true)}>
          {existing?.pinnedToHome ? t("Pinned to Home") : t("Add to Home")}
        </button>
      </div>
      <GroupListRow
        list={list}
        options={options}
        refresh={0}
        expanded
        onExpand={() => {}}
        onBack={back}
      />
    </section>
  );
}

export function MdblistBrowser({ active, close }: { active: boolean; close: () => void }) {
  const t = useT();
  const { settings } = useSettings();
  const [draft, setDraft] = useState("");
  const [request, setRequest] = useState({ term: "", offset: 0 });
  const [page, setPage] = useState<Awaited<ReturnType<typeof discoverLists>>>();
  const [error, setError] = useState("");
  const [list, setList] = useState<DirectoryList>();
  const root = useRef<HTMLElement>(null);
  const previous = useRef(0);
  function back() {
    if (!list) {
      close();
      return;
    }
    setList(undefined);
    requestAnimationFrame(() => root.current?.scrollTo(0, previous.current));
  }
  useSectionBack(back, active, true);
  useEffect(() => {
    let live = true;
    setPage(undefined);
    setError("");
    void discoverLists(settings.mdblistKey, request.term, request.offset)
      .then((result) => {
        if (live) setPage(result);
      })
      .catch((reason) => {
        if (live)
          setError(
            reason instanceof Error &&
              /^(MDBList |Add an MDBList |Invalid MDBList )/.test(reason.message)
              ? reason.message
              : "Could not load this list.",
          );
      });
    return () => {
      live = false;
    };
  }, [settings.mdblistKey, request]);
  function go(term: string, offset = 0) {
    setRequest({ term, offset });
    root.current?.scrollTo(0, 0);
  }
  return (
    <main ref={root} className="flex-1 overflow-y-auto px-12 pb-20 pt-28">
      <header className="mb-6 flex flex-wrap items-center gap-4">
        <button className={button} onClick={back}>
          <ArrowLeft size={16} />
          {list ? t("MDBList lists") : t("Discover")}
        </button>
        <h1 className="text-2xl font-bold text-ink">{list ? list.name : t("MDBList lists")}</h1>
      </header>
      {list ? (
        <Preview list={list} back={back} />
      ) : (
        <>
          <form
            className="mb-6 flex flex-wrap items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              go(draft.trim());
            }}
          >
            <button
              type="button"
              className={button}
              aria-pressed={!request.term}
              onClick={() => {
                setDraft("");
                go("");
              }}
            >
              {t("Popular")}
            </button>
            <input
              className={field + " flex-1"}
              type="search"
              aria-label={t("Search lists")}
              placeholder={t("Search lists")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button className={button}>
              <Search size={16} />
              {t("Search")}
            </button>
          </form>
          {error ? (
            <p role="alert" className="text-ink-muted">
              {t(error)}
            </p>
          ) : !page ? (
            <p role="status">{t("Loading…")}</p>
          ) : (
            <>
              {!page.lists.length && <p>{t("No results found")}</p>}
              <div
                className="grid gap-4"
                style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,280px),1fr))" }}
              >
                {page.lists.map((entry) => (
                  <button
                    key={entry.id}
                    className="flex flex-col gap-2 rounded-2xl border border-edge bg-elevated/40 p-5 text-start hover:bg-raised"
                    onClick={() => {
                      previous.current = root.current?.scrollTop ?? 0;
                      setList(entry);
                      root.current?.scrollTo(0, 0);
                    }}
                  >
                    <span className="text-xs font-semibold text-ink-muted">
                      {[
                        entry.author,
                        entry.media === "show"
                          ? t("TV Shows")
                          : entry.media === "movie"
                            ? t("Movies")
                            : "",
                        entry.count?.toLocaleString(),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span className="text-lg font-semibold text-ink [overflow-wrap:anywhere]">
                      {entry.name}
                    </span>
                    <span className="line-clamp-2 text-sm text-ink-muted">{entry.description}</span>
                  </button>
                ))}
              </div>
              <div className="mt-5 flex gap-3">
                {request.offset > 0 && (
                  <button className={button} onClick={() => go(request.term, request.offset - 30)}>
                    <ChevronLeft size={16} />
                    {t("Previous")}
                  </button>
                )}
                {page.more && (
                  <button className={button} onClick={() => go(request.term, request.offset + 30)}>
                    {t("Next")}
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
