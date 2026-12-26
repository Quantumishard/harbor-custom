import { lazy } from "react";
import { preloadableView } from "@/lib/lazy-view";

/**
 * What a split route shows while its chunk resolves.
 *
 * The ambient backdrop and the top bar both live outside the route, so this
 * only has to fill the body, and it deliberately does not draw a page shell:
 * a skeleton that guesses wrong is worse than a held frame. Almost nobody ever
 * sees it, because bpWarmRoutes resolves the chunks during the first idle.
 */
export function BpRouteFallback() {
  return (
    <div className="absolute inset-0 grid place-items-center" aria-hidden>
      <span
        className="block rounded-full border-2 border-[var(--bp-edge-2)] border-t-[var(--bp-touch)] [animation:bp-intro-spin_1100ms_linear_infinite] motion-reduce:[animation:none]"
        style={{ width: "clamp(26px, 3.2vh, 42px)", height: "clamp(26px, 3.2vh, 42px)" }}
      />
    </div>
  );
}

/**
 * Every Big Picture surface except the home screen, split out of the boot.
 *
 * Statically importing these put about sixty chunks on the television's
 * critical path: they were fetched and parsed before the first paint even
 * though a cold start only ever shows home. Live TV alone dragged in the whole
 * channel hydration graph, and the streams picker dragged in season download.
 *
 * The cost of splitting is a first navigation that has to wait for a chunk, so
 * bpWarmRoutes below pulls them in the moment the home screen is up. By the
 * time anyone presses a direction a warmed route can render synchronously,
 * without suspending for another dynamic import of the same module.
 */
export const BpChristmas = lazy(() => import("./bp-christmas"));
export const BpAnime = preloadableView<Parameters<typeof import("./bp-anime").BpAnime>[0]>(() =>
  import("./bp-anime").then((m) => m.BpAnime),
);
export const BpShows = preloadableView<Parameters<typeof import("./bp-shows").BpShows>[0]>(() =>
  import("./bp-shows").then((m) => m.BpShows),
);
export const BpMovies = preloadableView<Parameters<typeof import("./bp-movies").BpMovies>[0]>(() =>
  import("./bp-movies").then((m) => m.BpMovies),
);
export const BpLive = lazy(() => import("./bp-live").then((m) => ({ default: m.BpLive })));
export const BpSports = lazy(() => import("./bp-sports").then((m) => ({ default: m.BpSports })));
export const BpSportsEvent = lazy(() =>
  import("./sports/bp-sports-event").then((m) => ({ default: m.BpSportsEvent })),
);
export const BpDiscover = preloadableView<Parameters<typeof import("./bp-discover").BpDiscover>[0]>(
  () => import("./bp-discover").then((m) => m.BpDiscover),
);
export const BpSearch = preloadableView<Parameters<typeof import("./bp-search").BpSearch>[0]>(() =>
  import("./bp-search").then((m) => m.BpSearch),
);
export const BpLibrary = preloadableView<Parameters<typeof import("./bp-library").BpLibrary>[0]>(
  () => import("./bp-library").then((m) => m.BpLibrary),
);
export const BpDetail = preloadableView<Parameters<typeof import("./bp-detail").BpDetail>[0]>(() =>
  import("./bp-detail").then((m) => m.BpDetail),
);
export const BpPerson = lazy(() => import("./bp-person").then((m) => ({ default: m.BpPerson })));
export const BpCollection = lazy(() =>
  import("./bp-collection").then((m) => ({ default: m.BpCollection })),
);
export const BpCollections = lazy(() =>
  import("./bp-collections").then((m) => ({ default: m.BpCollections })),
);
export const BpCollectionDetail = lazy(() =>
  import("./bp-collection-detail").then((m) => ({ default: m.BpCollectionDetail })),
);
export const BpService = lazy(() => import("./bp-service").then((m) => ({ default: m.BpService })));
export const BpDevices = lazy(() => import("./bp-devices").then((m) => ({ default: m.BpDevices })));
export const BpAddon = lazy(() =>
  import("./addons/bp-addon").then((m) => ({ default: m.BpAddon })),
);
export const BpSettings = lazy(() =>
  import("./bp-settings").then((m) => ({ default: m.BpSettings })),
);
export const BpStreams = lazy(() => import("./bp-streams").then((m) => ({ default: m.BpStreams })));

// Ordered by how soon a viewer can reach it. The top bar tabs are one press
// away, a title is two, and settings is buried. Sequential on purpose: firing
// sixteen imports at once on a television puts the parse cost straight back
// onto the frame budget the home screen is still using to draw itself.
const PRIMARY = [
  BpDetail.preload,
  BpSearch.preload,
  BpShows.preload,
  BpMovies.preload,
  BpAnime.preload,
  BpLibrary.preload,
  BpDiscover.preload,
];
const WARM: Array<() => Promise<unknown>> = [
  ...PRIMARY,
  () => import("./bp-streams"),
  () => import("./bp-live"),
  () => import("./bp-sports"),
  () => import("./bp-collections"),
  () => import("./bp-person"),
  () => import("./bp-settings"),
];

let warmed = false;

export function bpWarmRoutes(primaryOnly = false): void {
  if (warmed) return;
  warmed = true;
  let i = 0;
  const idle: (cb: () => void) => void =
    typeof requestIdleCallback === "function"
      ? (cb) => requestIdleCallback(() => cb(), { timeout: 2000 })
      : (cb) => window.setTimeout(cb, 120);
  const next = () => {
    if (primaryOnly && i >= PRIMARY.length) return;
    const step = WARM[i];
    i += 1;
    if (!step) return;
    void step()
      .catch(() => {})
      .then(() => idle(next));
  };
  idle(next);
}
