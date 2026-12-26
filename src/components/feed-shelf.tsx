import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { useSettings } from "@/lib/settings";
import { sceneHomeEnabled, supportsSceneTheme } from "@/lib/scene/scene-page";
import { FeedFaces, useCatalogFaces, type ShelfBadge } from "./catalog/catalog-faces";
import { CatalogSurface } from "./catalog/catalog-rows";
import type { Meta } from "@/lib/cinemeta";
import { posterTitleHeight } from "./poster-title";
import { PickCard } from "./pick-card";
import { Row, RowSkeletonCard, usePosterRow } from "./row";
import { withSpotlight } from "@/themes/harbor/spotlight-row";

const FeedSignedIn = createContext(false);

function SceneFaces({ children, anime }: { children: ReactNode; anime: boolean }) {
  const faces = useCatalogFaces(anime);
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor, currentAuthor);
  return (
    <FeedSignedIn.Provider value={!!author}>
      <FeedFaces.Provider value={faces}>{children}</FeedFaces.Provider>
    </FeedSignedIn.Provider>
  );
}

// Scope the shared subscriptions to the active feed. Editing and variable
// width poster effects require the original per-card DOM.
export function FeedSurfaces({
  enabled,
  children,
  anime = false,
}: {
  enabled: boolean;
  children: ReactNode;
  anime?: boolean;
}) {
  const { settings } = useSettings();
  if (
    !enabled ||
    !sceneHomeEnabled() ||
    !supportsSceneTheme(settings) ||
    settings.rowCardStyle === "tv" ||
    settings.posterBackdropExpansion ||
    settings.posterDockMagnification
  )
    return children;
  return <SceneFaces anime={anime}>{children}</SceneFaces>;
}

function UseNativeTrack({ disable }: { disable: (value: boolean) => void }) {
  useEffect(() => disable(true), [disable]);
  return null;
}

export type ShelfMeta = {
  id: string;
  title: string;
  kicker?: string;
};

export function FeedShelf({
  shelf,
  items,
  onEndReached,
  flagRerun = false,
  hero = false,
  spotlight = false,
  scrollKey,
  onViewAll,
  heading,
  min,
  badge,
  fallback,
}: {
  shelf: ShelfMeta;
  items: Meta[] | null;
  onEndReached?: () => void | Promise<unknown>;
  flagRerun?: boolean;
  hero?: boolean;
  /** Opens with one large title where a theme has such a card. */
  spotlight?: boolean;
  scrollKey?: string;
  onViewAll?: () => void;
  heading?: ReactNode;
  min?: number;
  badge?: ShelfBadge;
  fallback?: () => ReactNode;
}) {
  const sizing = usePosterRow(min);
  const faces = useContext(FeedFaces);
  const { settings } = useSettings();
  const signedIn = useContext(FeedSignedIn);
  const [native, setNative] = useState(false);

  const title = hero ? undefined : (heading ?? <ShelfTitle shelf={shelf} />);
  if (items === null) {
    // No scrollKey yet: a row puts its saved place back once, and the loading boxes are too short for it.
    return (
      <Row {...sizing} title={title} alwaysActive>
        {Array.from({ length: 6 }, (_, i) => (
          <RowSkeletonCard key={i} shape={sizing.shape} />
        ))}
      </Row>
    );
  }

  if (items.length === 0) return null;
  const friendRow = signedIn && settings.showPosterFriendRatings;
  const caption =
    (settings.hidePosterTitles ? 0 : 10 + Math.ceil(posterTitleHeight(settings.cardTitleScale))) +
    (friendRow ? 24 : 0);
  const renderTrack =
    // A curated track with live friend avatars still needs the original interactive cards.
    faces && !native && !flagRerun && scrollKey && !(friendRow && badge)
      ? (width: number, near: boolean) =>
          // The single strip embedded in a hero is revisited on every return
          // to the top. Keep its bounded slot window in the page canvas.
          hero || near ? (
            <CatalogSurface
              catalog="standard-feed"
              feed={{ width, caption, scope: scrollKey }}
              faces={faces}
              badge={badge}
              rows={[
                {
                  row: { key: shelf.id, title: shelf.title, metas: items },
                  stageRefresh: hero,
                  title: shelf.title,
                  header: true,
                  onEndReached,
                },
              ]}
              fallback={() => <UseNativeTrack disable={setNative} />}
            />
          ) : (
            <div aria-hidden style={{ height: Math.round(width * 1.5) + caption }} />
          )
      : undefined;

  if (!renderTrack && fallback) return fallback();
  return (
    <Row
      {...(hero ? {} : sizing)}
      title={title}
      renderTrack={renderTrack}
      retainWindow={hero && !!renderTrack}
      onEndReached={onEndReached}
      scrollKey={scrollKey}
      onViewAll={onViewAll}
    >
      {withSpotlight(spotlight, items, (m) => (
        <PickCard key={m.id} meta={m} flagRerun={flagRerun} />
      ))}
    </Row>
  );
}

function ShelfTitle({ shelf }: { shelf: ShelfMeta }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="harbor-row-heading text-[17px] font-medium tracking-tight text-ink">
        {shelf.title}
      </span>
      {shelf.kicker && (
        <span className="text-[12px] font-medium text-ink-subtle">{shelf.kicker}</span>
      )}
    </span>
  );
}
