/** @jsxImportSource @/lib/scene */
import type { SpriteStrip } from "@/lib/scene/jsx-runtime";
import { RankNumeral } from "@/components/rank-numeral";
import { memo } from "react";
import { ShelfHeading } from "@/components/shelf-heading";
import { BpRowHeader } from "../big-picture/bp-row-header";
import { BP_DETAIL_HEADING } from "../big-picture/detail/bp-detail-chrome";
import type { layoutScene, SceneRow } from "./scene-model";

// A single scene root stays mounted as the catalog changes. Only the
// retained node transforms change while the remote is moving.
export function SceneTree({
  detail = false,
  retained = 0,
  rows,
  layout,
  width,
  height,
  picture,
  limits,
}: {
  detail?: boolean;
  retained?: number;
  rows: SceneRow[];
  layout: ReturnType<typeof layoutScene>;
  width: number;
  height: number;
  picture: boolean;
  limits: number[];
}) {
  const top = picture ? layout.hero : 0;
  const artHeight = Math.round(layout.hero * 1.22);

  return (
    <main
      className={!layout.hero || layout.overlap ? "overflow-hidden" : "bg-canvas overflow-hidden"}
      style={{ width, height }}
    >
      {layout.hero > 0 && !layout.overlap && (
        <div data-node="hero" style={{ width, height: artHeight }}>
          <div data-node="back0" style={{ ...sprite, width, height: artHeight }} />
          <div data-node="back1" style={{ ...sprite, width, height: artHeight }} />
          <div data-node="shade" style={{ ...sprite, width, height: artHeight }} />
          <div
            data-node="label"
            style={{
              ...sprite,
              ...layout.heroCaption,
            }}
          />
        </div>
      )}
      <div style={{ width, height: height - top, top }}>
        <div data-node="rail" style={{ width, height: layout.height }}>
          {rows.map((row, i) => (
            <Shelf
              detail={detail}
              retained={i < retained}
              key={layout.search ? i : row.key}
              row={row}
              i={i}
              limit={limits[i]}
              layout={layout}
              width={width}
              picture={picture}
            />
          ))}
        </div>
      </div>
    </main>
  );
}

const sprite = { backgroundColor: "#ffffff", opacity: 0 };
const Shelf = memo(
  function Shelf({
    row,
    i,
    limit,
    layout,
    width,
    picture,
    detail,
  }: {
    retained: boolean;
    row: SceneRow;
    i: number;
    limit: number;
    layout: ReturnType<typeof layoutScene>;
    width: number;
    picture: boolean;
    detail: boolean;
  }) {
    const s = layout.shelves[i];
    // The renderer culls children by their parents' bounds. Slots are
    // recycled, but their coordinates cover the whole logical track.
    const trackWidth = s.step * Math.max(row.itemCount ?? row.items.length, row.capacity ?? 0);
    const top = picture ? layout.hero : 0;
    return (
      <section
        data-node={"row" + i}
        style={{ width, height: s.h + s.label + s.caption, top: s.top - top }}
      >
        {row.gridHeading ? (
          <h3
            style={{ left: layout.inset, top: 10 }}
            className="text-[clamp(11px,1.5vh,17px)] font-bold uppercase tracking-[0.18em] text-ink-subtle"
          >
            {row.gridHeading}
          </h3>
        ) : row.gridColumns ||
          row.episodes ||
          (row.trackClass && !row.trackHeading) ||
          row.header ? null : detail ? (
          <h2 className={BP_DETAIL_HEADING}>{row.title}</h2>
        ) : picture ? (
          <BpRowHeader
            title={
              layout.search
                ? row.title + "  ·  " + (row.searchFailure ?? row.items.length)
                : row.title
            }
          />
        ) : (
          <div
            className="flex items-center gap-4"
            style={{ left: layout.inset, width: width - layout.inset * 2, height: 34 }}
          >
            <ShelfHeading
              title={row.viewAll ? row.title + "  ›" : row.title}
              size={17}
              className="text-ink"
            />
          </div>
        )}
        <div
          data-node={"track" + i}
          data-scene-strip={
            {
              prefix: i + "/",
              ring: { id: "ring" + i, margin: 7, height: s.h },
              count: limit,
              step: s.step,
              offset: s.pad,
              width: s.w,
              height: s.h + s.caption,
            } satisfies SpriteStrip
          }
          style={{
            left: layout.inset,
            top: s.label,
            width: trackWidth,
            height: s.h + s.caption,
          }}
        >
          {row.ranked &&
            row.items.map(
              (item, j) =>
                !item.seeAll && (
                  <RankNumeral
                    key={j}
                    rank={j + 1}
                    picture={picture}
                    frame={{ left: j * s.step, width: s.pad + s.w, height: s.h }}
                  />
                ),
            )}
        </div>
      </section>
    );
  },
  (before, after) => {
    if (after.retained && before.i === after.i) return true;
    // Search providers settle in different orders. The shelf is a visual
    // slot indexed by position. The controller replaces artwork and actions
    // even when the slot's layout and heading are unchanged.
    if (before.layout.search && after.layout.search)
      return (
        before.i === after.i &&
        before.width === after.width &&
        before.limit === after.limit &&
        before.row.title === after.row.title &&
        before.row.searchShape === after.row.searchShape &&
        before.row.searchFailure === after.row.searchFailure &&
        before.row.items.length === after.row.items.length &&
        before.layout.shelves[before.i].top === after.layout.shelves[after.i].top
      );
    // Grid cells own no text or input callbacks. A page append only changes
    // the last partial row and new rows. The renderer owns texture changes.
    if (!before.row.gridColumns || before.row.gridColumns !== after.row.gridColumns) return false;
    return (
      before.width === after.width &&
      before.picture === after.picture &&
      before.i === after.i &&
      before.row.gridHeading === after.row.gridHeading &&
      before.row.wide === after.row.wide &&
      before.layout.shelves[before.i].top === after.layout.shelves[after.i].top &&
      before.layout.shelves[before.i].step === after.layout.shelves[after.i].step &&
      before.limit === after.limit &&
      before.row.items.length === after.row.items.length &&
      before.row.items.every((item, j) => item.meta.id === after.row.items[j].meta.id)
    );
  },
);
