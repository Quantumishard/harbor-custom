import { useBpRowPages } from "./use-bp-row-pages";
import { useMemo, type ReactNode } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { LibraryItem } from "@/lib/stremio";
import type { SceneCatalogRow, SceneRow } from "../home/scene-model";
import { SceneHome, sceneHomeEnabled, type EmbeddedShelves } from "../home/scene-home";
import { catalogPosters, sceneRows } from "../home/scene-model";
import { activateBpResume, cwMeta } from "./bp-cw-row";
import type { BpRowLead } from "./bp-row-header";
import { useBpT } from "./bp-i18n";
import { useBpSceneMarks } from "./use-bp-scene-marks";
import { posterFace } from "./bp-tile-face";

const EMPTY: LibraryItem[] = [];
type Props = {
  catalog?: "christmas" | "movies" | "shows" | "anime" | `service:${string}`;
  embedded?: EmbeddedShelves;
  tracks?: SceneRow[];
  renderShelves?: (
    rows: SceneRow[],
    leads: Map<string, BpRowLead>,
    fallback: ReactNode,
  ) => ReactNode;
  resumeTitle?: string;
  rows: SceneCatalogRow[];
  leads: Map<string, BpRowLead>;
  ranks: ReadonlySet<string>;
  cw?: LibraryItem[];
  onSelect: (meta: Meta) => void;
  children: ReactNode;
};

export function BpSceneCatalog(props: Props) {
  if (!sceneHomeEnabled() || props.rows.some((row) => row.sourceRow || row.libraryGroups))
    return props.children;
  return <Catalog {...props} />;
}

function Catalog({
  catalog,
  embedded,
  tracks,
  renderShelves,
  rows,
  leads,
  ranks,
  cw = EMPTY,
  resumeTitle,
  onSelect,
  children,
}: Props) {
  const t = useBpT();
  const marks = useBpSceneMarks(catalog === "anime");
  const paged = useBpRowPages(rows, ranks);
  const posters = useMemo(() => catalogPosters(onSelect, marks), [onSelect, marks]);
  const { links, shelves } = useMemo(() => {
    const resume = cw.map((item) => {
      const meta = cwMeta(item);
      const progress = (item.state?.timeOffset ?? 0) / (item.state?.duration || 1);
      return {
        meta,
        resumeItem: item,
        progress,
        activate: () => activateBpResume(item, meta, progress, onSelect),
      };
    });
    const title = resumeTitle ?? t("Jump back in");
    const links = new Map(leads);
    if (resume.length && catalog !== "anime")
      links.set("cw", { rowKey: "cw", title, action: t("Your library"), tab: "library" });
    const localized = paged.map((row) => ({ ...row, name: links.get(row.key)?.title ?? row.name }));
    const shelves = sceneRows(localized, ranks, resume, title, posters);
    for (const row of shelves) {
      if (row.wide) continue;
      row.template = posterFace;
    }
    return { links, shelves: tracks?.length ? tracks.concat(shelves) : shelves };
  }, [catalog, tracks, paged, leads, ranks, cw, resumeTitle, onSelect, t, posters]);
  if (renderShelves) return renderShelves(shelves, links, children);
  return (
    <SceneHome picture catalog={catalog} embedded={embedded} leads={links} rows={shelves}>
      {children}
    </SceneHome>
  );
}

export function BpRelatedShelves({
  rows,
  anime,
  inline,
  children,
}: {
  rows: SceneRow[];
  anime: boolean;
  inline: { start: number; scope: string };
  children: ReactNode;
}) {
  const marks = useBpSceneMarks(anime);
  const shelves = useMemo(
    () =>
      rows.map((row) =>
        row.cast
          ? row
          : {
              ...row,
              template: posterFace,
              items: row.items.map((item) => ({ ...item, resolveMarks: marks })),
            },
      ),
    [rows, marks],
  );
  return (
    <SceneHome picture catalog="detail" inline={inline} rows={shelves}>
      {children}
    </SceneHome>
  );
}
