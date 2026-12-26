import { useMemo, type ReactNode } from "react";
import { CssGridScene } from "@/components/catalog/css-grid-scene";
import type { Meta } from "@/lib/cinemeta";
import { sceneHomeEnabled } from "../home/scene-home";
import type { GridSection, SceneItem } from "../home/scene-model";
import type { BpLibSection } from "./bp-library-types";
import { BP_GRID_GAP, BP_POSTER_COLUMNS } from "./bp-grid";
import { activateBpResume, cwMeta } from "./bp-cw-row";
import { useBpSceneMarks } from "./use-bp-scene-marks";
import { useBpT } from "./bp-i18n";
import { posterFace, wideFace } from "./bp-tile-face";

type GridProps = {
  title: string;
  columns?: string;
  gap?: string;
  onSelect: (meta: Meta) => void;
  onBackdrop?: (mounted: boolean) => void;
  more?: () => void;
  children: ReactNode;
} & (
  | { metas: Meta[]; groups?: never; wide?: never }
  | { groups: BpLibSection[]; wide: boolean; metas?: never }
);

export function BpMediaGrid(props: GridProps) {
  if (!sceneHomeEnabled() || !(props.metas ?? props.groups).length) return props.children;
  return <MediaGrid {...props} />;
}

function MediaGrid({
  title,
  columns = BP_POSTER_COLUMNS,
  gap = BP_GRID_GAP,
  metas,
  groups,
  wide,
  onSelect,
  more,
  onBackdrop,
  children,
}: GridProps) {
  const t = useBpT();
  const marks = useBpSceneMarks(false);
  const sections = useMemo<GridSection[]>(() => {
    const poster = (meta: Meta): SceneItem => ({
      meta,
      template: wide ? wideFace : posterFace,
      resolveMarks: marks,
      activate: () => onSelect(meta),
    });
    if (metas) return [{ key: "grid", items: metas.map(poster) }];
    return groups.map((group) => ({
      key: group.label || "all",
      heading: group.label ? t(group.label) + "  " + group.total : undefined,
      wide,
      items: group.items.map((entry) => {
        const item = entry.item;
        if (!wide || !item) return poster(entry.meta);
        const meta = cwMeta(item);
        const duration = item.state?.duration ?? 0;
        const progress =
          duration > 0 ? Math.min(1, Math.max(0, (item.state?.timeOffset ?? 0) / duration)) : 0;
        return {
          meta,
          progress,
          resumeItem: item,
          activate: () => activateBpResume(item, meta, progress, onSelect),
        };
      }),
    }));
  }, [metas, groups, wide, onSelect, marks, t]);
  return (
    <CssGridScene
      picture
      title={title}
      columns={columns}
      gap={gap}
      sections={sections}
      more={more}
      onBackdrop={onBackdrop}
    >
      {children}
    </CssGridScene>
  );
}
