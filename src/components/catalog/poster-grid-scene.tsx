import { type ReactNode } from "react";
import type { Meta } from "@/lib/cinemeta";
import { isCardAnimeId } from "@/lib/card-anime";
import { useContextMenuActions } from "@/lib/context-menu";
import { useViewActions } from "@/lib/view";
import { useCatalogFaces } from "./catalog-faces";
import { CssGridScene } from "./css-grid-scene";

type Props = {
  title: string;
  metas: Meta[];
  more?: () => void;
  children: ReactNode;
  columns: string;
  className: string;
};
export function PosterGridScene({
  title,
  metas,
  columns,
  className,
  more,
  children,
  onSelect,
  contextMenu,
}: Props & {
  onSelect: (meta: Meta) => void;
  contextMenu?: (event: MouseEvent, meta: Meta) => void;
}) {
  const faces = useCatalogFaces(metas.some((m) => isCardAnimeId(m.id)));
  const items = metas.map((meta) => ({
    meta,
    ...faces(),
    activate: () => onSelect(meta),
    contextMenu: (event: MouseEvent) => contextMenu?.(event, meta),
  }));
  return (
    <CssGridScene
      title={title}
      sections={[{ key: "grid", items }]}
      columns={columns}
      className={className}
      more={more}
    >
      {children}
    </CssGridScene>
  );
}
export function StandardPosterGrid(props: Props) {
  const { openMeta, openManga } = useViewActions();
  const { open } = useContextMenuActions();
  return (
    <PosterGridScene
      {...props}
      onSelect={(m) =>
        m.type === "manga"
          ? openManga(m.id)
          : openMeta(m, isCardAnimeId(m.id) ? { exact: true } : undefined)
      }
      contextMenu={(event, meta) => open(event, { kind: "meta", meta })}
    />
  );
}
