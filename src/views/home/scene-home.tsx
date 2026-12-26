import type { TrackSize } from "@/lib/scene/card-template";
import {
  useContext,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { BP_TILE_BOX, bpBoxCss, CW_CARD_BOX } from "../big-picture/bp-art";
import {
  BP_ROW_HEADER,
  BP_ROW_TITLE,
  BP_ROW_TRACK,
  BpRowSeeAll,
  type BpRowLead,
} from "../big-picture/bp-row-header";
import { currentLead, observeSceneShelf } from "../big-picture/bp-scene-shelf";
import { useBigPictureActive } from "@/lib/big-picture";
import { useSettings } from "@/lib/settings";
import { subscribeCustomThemes } from "@/lib/custom-themes";
import { layoutScene, type SceneRow } from "./scene-model";
import { episodePosters, firstPosters } from "./first-posters";
import type { SceneController } from "./scene-renderer";

import { approachShelf } from "@/lib/scene/panel-window";
import {
  sceneHomeEnabled,
  sceneThemeKey,
  supportsSceneTheme,
  SuspendScene,
} from "@/lib/scene/scene-page";
export { sceneHomeEnabled, supportsSceneTheme } from "@/lib/scene/scene-page";

// A group of consecutive shelves can share one viewport in a mixed rail.
// The parent keeps its own row indices, headings and fallback controls.
export type EmbeddedShelves = {
  primary?: boolean;
  scope: string;
  onShelfChange: (key: string | null) => void;
  wrap: (surface: ReactNode) => ReactNode;
};

// Construct the native controls only when they will actually be mounted.
type NativeContent = ReactNode | (() => ReactNode);
function nativeContent(children: NativeContent) {
  return typeof children === "function" ? children() : children;
}

type Props = {
  rows: SceneRow[];
  picture: boolean;
  search?: boolean;
  catalog?:
    | "detail"
    | `service:${string}`
    | "christmas"
    | "movies"
    | "shows"
    | "anime"
    | "standard-home"
    | "standard-movies"
    | "standard-shows"
    | "standard-anime"
    | "standard-feed"
    | "grid";
  feed?: { width: number; caption: number; scope: string };
  inline?: { start?: number; scope: string; heading?: ReactNode };
  embedded?: EmbeddedShelves;
  scope?: string;
  onShelfChange?: EmbeddedShelves["onShelfChange"];
  leads?: ReadonlyMap<string, BpRowLead>;
  children: NativeContent;
  gridFooter?: ReactNode;
  onBackdrop?: (mounted: boolean) => void;
};

// Measure the real CSS cells before allocating one inline surface for
// adjacent rows. Keep the native buttons for a theme with custom markup.
export function SceneTracks({
  rows,
  scope,
  start,
  children,
}: {
  rows: (SceneRow & { trackClass: string; sample?: ReactNode })[];
  scope: string;
  start?: number;
  children: NativeContent;
}) {
  const { settings } = useSettings();
  const eligible = sceneHomeEnabled() && supportsSceneTheme(settings);
  const probe = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ key: string; cells: TrackSize[] | null }>();
  const key = JSON.stringify([
    scope,
    settings.theme.preset,
    rows.map((r) => [r.key, r.trackClass]),
  ]);
  const current = useRef(rows);
  current.current = rows;
  useLayoutEffect(() => {
    const el = probe.current;
    if (!eligible || !el || !import.meta.env.HARBOR_TV) return;
    let live = true;
    let cancel: (() => void) | undefined;
    void import("@/lib/scene/card-template")
      .then(({ measureSceneTracks }) => {
        if (!live) return;
        const samples = current.current.map((row) => {
          const first = row.items[0];
          const template = first.template ?? row.template;
          return { className: row.trackClass, sample: row.sample ?? template?.(first, true) };
        });
        cancel = measureSceneTracks(el, samples, (cells) => {
          cancel = undefined;
          if (live) setSizes({ key, cells });
        });
      })
      .catch(() => {
        if (live) setSizes({ key, cells: null });
      });
    return () => {
      live = false;
      cancel?.();
    };
  }, [eligible, key]);
  if (!eligible || !rows.length) return nativeContent(children);
  if (sizes?.key !== key) return <div ref={probe} className="relative" aria-hidden />;
  const cells = sizes.cells;
  if (!cells) return nativeContent(children);
  const shelves = rows.map((row, i) => ({ ...row, trackHeading: true, cell: cells[i] }));
  return (
    <SceneHome picture catalog="detail" inline={{ start, scope }} rows={shelves}>
      {children}
    </SceneHome>
  );
}

// Measure the same responsive CSS that lays out a catalog rail. One
// invisible sample covers every row without mounting a poster subtree.
function RailSample() {
  return (
    <span
      aria-hidden
      data-scene-metrics=""
      className="pointer-events-none invisible absolute inset-x-0 top-0 flex flex-col gap-[var(--bp-row-gap)]"
    >
      <span className={BP_ROW_HEADER}>
        <span className={BP_ROW_TITLE}>M</span>
      </span>
      <span className={BP_ROW_TRACK}>
        <span style={{ width: bpBoxCss(BP_TILE_BOX.poster) }} className="shrink-0" />
        <span style={{ width: bpBoxCss(CW_CARD_BOX) }} className="shrink-0" />
      </span>
    </span>
  );
}

export function SceneHome({
  gridFooter,
  feed,
  rows,
  picture,
  search,
  children,
  onBackdrop,
  onShelfChange,
  catalog,
  leads,
  inline,
  embedded,
  scope,
}: Props) {
  const { settings } = useSettings();
  const [failed, fail] = useState(false);
  const [revision, bump] = useState(0);
  const bigPicture = useBigPictureActive();
  const suspended = useContext(SuspendScene);
  // The renderer samples CSS at mount. A palette edit can leave the
  // preset unchanged. Ignore wallpaper changes and unrelated settings.
  const { theme, posterRadius } = settings;
  const appearance = useMemo(
    () =>
      JSON.stringify([
        theme.preset,
        theme.fontPair,
        theme.customFontId,
        theme.preset === "custom" ? theme.customColors : null,
        picture ? null : posterRadius,
      ]),
    [theme, picture, posterRadius],
  );
  useEffect(() => subscribeCustomThemes(() => bump((n) => n + 1)), []);
  if (suspended) return null;
  if (failed || !rows.length || !supportsSceneTheme(settings)) return nativeContent(children);
  // Standard Home stays mounted behind Big Picture in the main app.
  if (!picture && bigPicture) return null;
  const themeKey = sceneThemeKey(settings, appearance);
  const surface = (
    <Surface
      key={
        themeKey +
        "/" +
        revision +
        (feed ? "/" + feed.width + "/" + feed.caption : "") +
        (inline ? JSON.stringify([inline.scope, rows.map((r) => r.key)]) : "")
      }
      themeKey={themeKey}
      feed={feed}
      inline={inline}
      embedded={embedded}
      scope={scope}
      gridFooter={gridFooter}
      search={search}
      catalog={catalog}
      leads={leads}
      onShelfChange={onShelfChange}
      onBackdrop={onBackdrop}
      rows={rows}
      picture={picture}
      fallback={() => fail(true)}
    />
  );
  return embedded ? embedded.wrap(surface) : surface;
}

function Surface({
  themeKey,
  gridFooter,
  feed,
  rows,
  picture,
  search,
  catalog,
  inline,
  embedded,
  scope,
  leads,
  fallback,
  onShelfChange = embedded?.onShelfChange,
  onBackdrop,
}: Omit<Props, "children"> & { fallback: () => void; themeKey: string }) {
  const host = useRef<HTMLElement | null>(null);
  const isInline = !!inline;
  const focused = useRef<HTMLButtonElement | null>(null);
  const [shelf, setShelf] = useState(rows[0].key);
  const lead = leads?.get(shelf);
  const ownHero = catalog === "anime" || catalog === "christmas";
  const sharedHero = picture && !search && !inline && !embedded && !ownHero && catalog !== "grid";
  useEffect(() => {
    if (!onShelfChange) return;
    onShelfChange(shelf);
  }, [shelf, onShelfChange]);
  useEffect(() => () => onShelfChange?.(null), [onShelfChange]);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || (!leads && !gridFooter)) return;
    return observeSceneShelf(
      el,
      rows[0].key,
      shelf,
      setShelf,
      onShelfChange || gridFooter ? undefined : leads,
    );
  }, [leads, rows, gridFooter, onShelfChange, shelf]);
  const controller = useRef<SceneController | null>(null);
  const layout = inline
    ? layoutScene(rows, window.innerWidth, window.innerHeight, true, true)
    : undefined;
  const latest = useRef({ rows, fallback, layout });
  latest.current = { rows, fallback, layout };
  // Suspend the DOM backdrop's downloads, decoding and masked composition
  // only while this surface owns the background. Fallback restores it.
  useEffect(() => {
    onBackdrop?.(true);
    return () => onBackdrop?.(false);
  }, [onBackdrop]);
  const opening = useRef<ReturnType<typeof firstPosters> | undefined>(undefined);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !import.meta.env.HARBOR_TV) return;
    if (!el.isConnected || el.closest("[data-layer-inactive],[hidden],[inert]")) return;
    const first = latest.current.rows[0];
    const shelf = latest.current.layout?.shelves[0];
    const posters =
      shelf && first?.episodes
        ? episodePosters(first, shelf)
        : el.dataset.sceneCatalog === "standard-feed" && first?.stageRefresh
          ? firstPosters(first, Number(el.dataset.sceneWidth))
          : undefined;
    opening.current = posters;
    return () => {
      posters?.clear();
      opening.current = undefined;
    };
  }, [picture, isInline]);
  useEffect(() => {
    const el = host.current;
    if (!el || !import.meta.env.HARBOR_TV) return;
    let disposed = false,
      starting = false;
    const fail = () => {
      if (!disposed) latest.current.fallback();
    };
    async function mount(target: HTMLElement) {
      if (disposed || starting) return;
      starting = true;
      try {
        const { mountScene } = await import("./scene-renderer");
        if (disposed) return;
        const scene = await mountScene(target, picture, fail, latest.current.rows, opening.current);
        if (disposed) {
          scene.dispose();
          return;
        }
        controller.current = scene;
        scene.update(latest.current.rows);
        if (focused.current) scene.focusRail(focused.current);
      } catch (error) {
        console.warn("Home scene unavailable", error);
        fail();
      }
    }
    const observer = new ResizeObserver(([entry]) => {
      if (disposed || !entry.contentRect.width || !entry.contentRect.height) return;
      if (controller.current) controller.current.update(latest.current.rows);
      else void mount(el);
    });
    const cancelApproach =
      isInline && typeof IntersectionObserver !== "undefined"
        ? approachShelf(el, el.closest<HTMLElement>("[data-bp-scroll-y]"), innerHeight, () =>
            observer.observe(el),
          )
        : undefined;
    if (!cancelApproach) observer.observe(el);
    return () => {
      disposed = true;
      cancelApproach?.();
      observer.disconnect();
      controller.current?.dispose();
      controller.current = null;
    };
  }, [picture, isInline]);
  useLayoutEffect(() => {
    // Hide the previous query before the browser paints the new input.
    if (search) controller.current?.update(rows);
  }, [search, rows]);
  useEffect(() => {
    if (search) return;
    // A retained catalog can keep receiving pages behind a detail view.
    // ResizeObserver applies the latest snapshot once the layer is shown.
    if (!host.current?.closest("[data-layer-inactive]")) controller.current?.update(rows);
  }, [search, rows]);
  useEffect(() => {
    const el = host.current;
    if (!inline || !el) return;
    const parent = el.parentElement?.parentElement;
    if (!parent) return;
    const buttons = parent.querySelectorAll<HTMLElement>(
      `[data-scene-home="inline"][data-scene-owner="${CSS.escape(inline.scope)}"]`,
    );
    const forward = (event: Event) => {
      const dir = (event as CustomEvent<string>).detail;
      if (dir !== "left" && dir !== "right") return;
      if (
        !el.dispatchEvent(new CustomEvent("harbor:scene-move", { detail: dir, cancelable: true }))
      )
        event.preventDefault();
    };
    buttons.forEach((button) => button.addEventListener("harbor:scene-move", forward));
    return () =>
      buttons.forEach((button) => button.removeEventListener("harbor:scene-move", forward));
  }, [inline?.scope]);
  if (inline && layout) {
    // One raster surface, with a focus target per shelf in the page's own
    // rail. Vertical movement and restoration stay in the BP focus engine.
    return (
      <>
        {inline.heading}
        {rows.map((row, index) => {
          const shelf = layout.shelves[index];
          const height = shelf.label + shelf.h + Math.round((window.innerWidth / 1920) * 20);
          const gap = (layout.shelves[index + 1]?.top ?? layout.height) - shelf.top - height;
          return (
            <div
              key={row.key}
              data-bp-rail-row={inline.start == null ? undefined : inline.start + index}
              className="relative shrink-0"
              style={{
                height,
                marginBottom: index === rows.length - 1 ? 0 : `calc(${gap}px - var(--bp-row-gap))`,
              }}
            >
              {index === 0 && (
                <div
                  ref={(el) => {
                    host.current = el;
                  }}
                  data-scene-theme={themeKey}
                  data-scene-catalog="detail"
                  data-scene-scope={inline.scope}
                  className="pointer-events-none absolute inset-x-0 top-0"
                  style={{ height: layout.height }}
                  aria-hidden
                />
              )}
              <button
                type="button"
                className="absolute inset-0 block w-full"
                data-bp-row
                data-scene-row
                data-bp-row-key={row.key}
                data-bp-focusable
                data-bp-autofocus={row.autofocus ? "true" : undefined}
                data-bp-restore-key={"related-" + row.key}
                data-scene-home="inline"
                data-scene-owner={inline.scope}
                aria-label={row.title}
                onFocus={(event) => {
                  focused.current = event.currentTarget;
                  controller.current?.focusRail(event.currentTarget);
                }}
                onBlur={() => {
                  focused.current = null;
                  controller.current?.blur();
                }}
                onClick={(event) => {
                  if (!host.current) return;
                  if (!event.detail) controller.current?.focusRail(event.currentTarget);
                  host.current.dispatchEvent(
                    new MouseEvent("click", {
                      detail: event.detail,
                      clientX: event.clientX,
                      clientY: event.clientY,
                    }),
                  );
                }}
              />
            </div>
          );
        })}
      </>
    );
  }
  if (feed) {
    return (
      <button
        ref={(el) => {
          host.current = el;
        }}
        type="button"
        data-scene-home="standard"
        data-scene-catalog={catalog}
        data-scene-theme={themeKey}
        data-scene-scope={feed.scope}
        data-scene-width={feed.width}
        data-scene-caption={feed.caption}
        data-tv-nav-cell
        aria-label={rows[0].title}
        className="relative -mx-2 -my-5 block text-start text-ink"
        style={{
          width: "calc(100% + 16px)",
          height: Math.round(feed.width * 1.5) + feed.caption + 40,
        }}
      />
    );
  }
  const pageScroll = !picture && !!catalog && catalog !== "grid";
  const headers = !picture && rows.some((r) => !!r.header) && (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div data-scene-headers className="absolute inset-x-0 top-0">
        {rows.map(
          (row, i) =>
            row.header && (
              <div
                key={row.key}
                data-scene-header={i}
                data-scroll-anchor={catalog === "standard-home" ? `row:${row.key}` : undefined}
                className="pointer-events-auto absolute flex h-[34px] items-center text-[17px] font-medium tracking-tight text-ink"
                onFocus={() =>
                  host.current?.dispatchEvent(
                    new CustomEvent("harbor:scene-jump", { cancelable: true, detail: row.key }),
                  )
                }
              >
                {row.header}
              </div>
            ),
        )}
      </div>
    </div>
  );
  const viewport = (
    <div
      className={
        embedded
          ? "relative h-[80vh] shrink-0"
          : sharedHero
            ? "relative -mt-[20vh] min-h-0 min-w-0 flex-1"
            : catalog === "grid"
              ? picture
                ? gridFooter
                  ? "relative -mx-[14px] min-h-0 flex-1"
                  : "relative -mx-[14px] min-h-0 flex-1 mb-[var(--bp-hint-h)]"
                : "relative -mx-[14px] h-[calc(100vh-182px)] shrink-0"
              : search
                ? "relative -mx-[var(--bp-gutter)] min-h-0 min-w-0 flex-1"
                : pageScroll
                  ? "sticky"
                  : "relative h-full min-h-0 min-w-0 flex-1"
      }
      data-bp-row={picture || undefined}
      data-scene-row=""
      data-bp-scene-viewport={picture && !embedded ? "" : undefined}
      data-bp-row-tab={lead?.tab}
      data-bp-row-key={lead?.rowKey}
    >
      <div data-bp-scroll-x={leads ? true : undefined} className="absolute inset-0">
        <button
          ref={(element) => {
            host.current = element;
          }}
          type="button"
          aria-label={rows[0].title}
          data-scene-home={
            embedded ? "shelves" : search ? "search" : picture ? "picture" : "standard"
          }
          data-scene-scope={embedded?.scope ?? scope}
          data-scene-shared-hero={sharedHero || undefined}
          data-scene-theme={themeKey}
          data-scene-catalog={catalog}
          data-tv-initial-focus={(catalog === "grid" && !picture) || undefined}
          data-home-page={(!picture && !catalog) || undefined}
          data-bp-restore-key={
            embedded
              ? "bp-shelves:" + embedded.scope
              : search
                ? "bp-search-results"
                : picture
                  ? "bp-catalog:" + (catalog ?? "home")
                  : undefined
          }
          data-bp-autofocus={
            picture && !search && (!embedded || embedded.primary) && !ownHero ? "true" : undefined
          }
          data-bp-focusable={picture || undefined}
          data-tv-nav-cell={!picture || undefined}
          className="absolute inset-0 block h-full w-full overflow-hidden text-start text-ink"
        >
          {picture && !search && catalog !== "grid" ? <RailSample /> : null}
        </button>
      </div>
      {!pageScroll && headers}
      {lead?.action && (
        <div
          onClickCapture={() => controller.current?.remember()}
          className="absolute end-[var(--bp-gutter)]"
          style={{ top: sharedHero ? "calc(20vh + 10px)" : "2vh" }}
        >
          <BpRowSeeAll
            {...lead}
            action={lead.action}
            open={
              lead.open && leads
                ? () => currentLead(host.current, shelf, leads)?.open?.()
                : undefined
            }
          />
        </div>
      )}
      {gridFooter && (
        <div
          className="absolute inset-x-0 top-full"
          hidden={!rows.slice(-4).some((row) => row.key === shelf)}
        >
          {gridFooter}
        </div>
      )}
    </div>
  );
  return pageScroll ? (
    <div data-scene-range className="relative -mx-12 shrink-0">
      {viewport}
      {headers}
    </div>
  ) : (
    viewport
  );
}
