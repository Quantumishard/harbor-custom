import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocalDay } from "@/hooks/use-local-day";
import { christmasHomeRows } from "@/lib/christmas";
import type { Meta } from "@/lib/cinemeta";
import type { HomeRow } from "@/views/home/home-types";
import { pushBigPicture } from "@/lib/big-picture";
import { isTvDevice, isWebOsTv, isTvBuild } from "@/lib/platform";
import { useSettings, type StreamingService } from "@/lib/settings";
import { useMobileCwReady } from "@/views/mobile/mobile-cw-row";
import { useBpResume } from "./bp-resume";
import { BpPageSkeleton } from "./bp-page-skeleton";
import { BpSpotlight } from "./bp-spotlight";
import { useBpHeroCycle } from "./use-bp-hero-cycle";
import { BpCwRow, cwMeta } from "./bp-cw-row";
import { SceneHome } from "../home/scene-home";
import { orderSceneRows, type SceneRow } from "../home/scene-model";
import { collectionShelf } from "./bp-collections-band";
import { useBpCuratedRow } from "./use-bp-collection-feed";
import { BpLiveHero } from "./bp-live-hero";
import { BpSceneCatalog } from "./bp-scene-catalog";
import { seedBpMeta, unpinBpMeta } from "./bp-focus-meta";
import { BpRail, type BpRailEntry } from "./bp-rail";
import { useBpPagePhase, type BpPagePhase } from "./bp-catalog-page";
import { useBpRail } from "./use-bp-rail";
import { BpRow, bpRowShape, useBpNumerals } from "./bp-row";
import { BpBandIdentity } from "./bp-section";
import { BpCollectionsRow } from "./bp-collections-row";
import { BpLiveRow, useGuideShelf } from "./bp-live-row";
import { BpServiceRow, useServiceShelf } from "./bp-service-row";
import type { BpCatalog } from "./use-bp-catalog";
import {
  bpHomeSignature,
  bpRailSignature,
  useBpLayoutReflow,
  useBpPinnedRows,
} from "./use-bp-row-layout";
import { useBpT } from "./bp-i18n";
import {
  forgetBpPosition,
  forgetBpRowPosition,
  readBpPosition,
  readBpRowPosition,
} from "./bp-restore";
import { BpPageMessage } from "./bp-page-message";
import type { BpRowLead } from "./bp-row-header";
import { BAND_SETTLE_MS, publishBpBand, useBpBandState } from "./use-bp-sections";

const VISIBLE_ROWS = 60;
const SERVICES_SLOT = 2;

export function BpHome({ catalog, onSelect }: { catalog: BpCatalog; onSelect: (m: Meta) => void }) {
  const { rows, loading, failed } = catalog;
  const cwAll = useBpResume();
  const cwReady = useMobileCwReady();
  const { cwHidden, collectionsHidden, servicesHidden } = useBpPinnedRows();
  const cw = cwReady && !cwHidden ? cwAll.slice(0, 16) : [];
  const t = useBpT();
  const { settings } = useSettings();
  const numerals = useBpNumerals();
  const services = useMemo(
    () =>
      settings.tmdbKey && !servicesHidden
        ? (Object.keys(settings.streaming) as StreamingService[]).filter(
            (s) => settings.streaming[s],
          )
        : [],
    [settings.tmdbKey, settings.streaming, servicesHidden],
  );
  const showServices = services.length > 0;
  const showCollections = Boolean(settings.tmdbKey) && !collectionsHidden;
  const cwShown = !cwHidden && (!cwReady || cw.length > 0);
  const seasonal = christmasHomeRows(useLocalDay(true), settings.christmasBanner);
  const signature = bpHomeSignature(cwShown, showServices, showCollections, [...seasonal, ...rows]);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const phase = useBpPagePhase(pageRef);
  const head = rows.slice(0, SERVICES_SLOT);
  const tail = rows.slice(SERVICES_SLOT, VISIBLE_ROWS);

  const seedItem = cw[0];
  const seedMeta = seasonal[0]?.metas[0] ?? rows[0]?.metas[0];
  const seed = useMemo(() => (seedItem ? cwMeta(seedItem) : seedMeta), [seedItem, seedMeta]);

  const heroPool = useMemo(
    () => (seasonal[0]?.metas ?? rows[0]?.metas ?? []).slice(0, 8),
    [seasonal, rows],
  );
  useBpHeroCycle(heroPool, heroPool.length > 1 && (!isTvDevice() || isWebOsTv()));

  // Continue watching and the catalogs resolve at different moments. Emitting a
  // seed before both have settled hands data-bp-autofocus from one row to
  // another mid-flight, and the settle pass then drags the ring across with it.
  // Live only ever holds the seed provisionally: BpLiveRow renders nothing
  // without playlists, so latching it would leave the view with no autofocus at
  // all and park the ring in the top bar.
  const seedRowRef = useRef<"cw" | "catalog" | null>(null);
  if (seedRowRef.current === null && cwReady && (!loading || seasonal.length > 0)) {
    if (cw.length > 0) seedRowRef.current = "cw";
    else if (seasonal.length || rows.length > 0) seedRowRef.current = "catalog";
  }
  const seedRow: "cw" | "catalog" | "live" = seedRowRef.current ?? "live";

  // Continue watching reorders by recency. Keep its fresh start, but let
  // TV remotes return to the catalog card that opened a detail page.
  useEffect(() => {
    if (!isTvDevice() || readBpPosition("home")?.key === readBpRowPosition("home", "cw")) {
      forgetBpPosition("home");
    }
    forgetBpRowPosition("home", "cw");
    unpinBpMeta();
  }, []);

  useEffect(() => {
    unpinBpMeta();
    seedBpMeta(seed ?? null);
  }, [seed?.id]);

  // Every row declares the tab it belongs to, and that is the whole link-out
  // now: Left at the start of the row lands the ring on that tab rather than on
  // whichever tab is active, so a movies row reaches Movies in two presses where
  // the lead tile took three. The header prints the destination while the row
  // holds the ring, so the binding is taught rather than hidden.
  const catalogLead = (row: HomeRow): BpRowLead => ({
    rowKey: row.key,
    title: row.name,
    action: row.type === "series" ? t("All shows") : t("All movies"),
    tab: row.type === "series" ? "shows" : "movies",
  });

  if (loading && !seasonal.length && rows.length === 0 && cw.length === 0)
    return <BpPageSkeleton topClass="pt-[var(--bp-page-top)]" />;

  if (failed && !seasonal.length && rows.length === 0 && cw.length === 0) {
    return (
      <BpPageMessage
        title={t("Couldn't load your catalogs")}
        body={t("Check your connection and try again.")}
        action={t("Try again")}
        onAction={catalog.retry}
      />
    );
  }

  // Indices come from position in this list, never from arithmetic: a gap in
  // data-bp-rail-row is what breaks vertical navigation outright.
  const cwLead: BpRowLead = {
    rowKey: "cw",
    title: t("Jump back in"),
    action: t("Your library"),
    tab: "library",
  };
  const servicesLead: BpRowLead = {
    rowKey: "services",
    title: t("Your streaming"),
    action: t("Manage"),
    tab: "settings",
  };
  const liveLead: BpRowLead = {
    rowKey: "live",
    title: t("Guide"),
    action: t("Live TV"),
    tab: "live",
  };
  const collectionsLead: BpRowLead = {
    rowKey: "collections",
    title: t("Collections"),
    action: t("View all"),
    tab: "collections",
  };
  const entries: BpRailEntry[] = [];

  // Pushed UNCONDITIONALLY, so a hidden row keeps its index (BpCwRow returns null and
  // empty:hidden collapses the wrapper) instead of renumbering every row below it.
  // settings.update is a live context: a synced layout hiding "cw" arrives mid-session,
  // which is exactly the renumber under a live ring that useBpLayoutReflow must survive.
  {
    entries.push({
      key: "cw",
      band: "resume",
      node: (
        <BpCwRow
          items={cw}
          loading={!cwReady && !cwHidden}
          onSelect={onSelect}
          autofocusFirst={seedRow === "cw"}
          lead={cwLead}
        />
      ),
    });
  }

  entries.push({
    key: "services",
    band: "services",
    node: showServices ? (
      <BpServiceRow
        services={services}
        onOpen={(s) => pushBigPicture({ kind: "service", service: s })}
        lead={servicesLead}
      />
    ) : null,
  });

  const visible = rows.slice(0, VISIBLE_ROWS);
  const links = new Map(visible.map((row) => [row.key, catalogLead(row)]));
  for (const row of seasonal) {
    const lead = {
      rowKey: row.key,
      title: t(row.name),
      action: t("christmas.enter"),
      open: () => pushBigPicture({ kind: "christmas" }),
    };
    links.set(row.key, lead);
    entries.push({
      key: row.key,
      band: "catalog",
      catalogCards: true,
      node: (
        <BpRow
          title={lead.title}
          metas={row.metas}
          row={row}
          onSelect={onSelect}
          autofocusFirst={seedRow === "catalog"}
          lead={lead}
        />
      ),
    });
  }

  // Pushed unconditionally: BpLiveRow renders nothing without playlists, and the
  // empty wrapper collapses via empty:hidden, so rail indices stay contiguous
  // without bp-home having to duplicate the playlist fetch to predict it.
  entries.push({
    key: "live",
    band: "live",
    node: <BpLiveRow autofocusFirst={seedRow === "live"} lead={liveLead} />,
  });

  head.forEach((row, i) => {
    entries.push({
      key: row.key,
      band: "catalog",
      catalogCards: row.metas.length > 0,
      node: (
        <BpRow
          title={row.name}
          metas={row.metas}
          row={row}
          shape={bpRowShape(row, numerals)}
          onSelect={onSelect}
          autofocusFirst={seedRow === "catalog" && !seasonal.length && i === 0}
          lead={catalogLead(row)}
        />
      ),
    });
  });

  entries.push({
    key: "collections",
    band: "collections",
    node: showCollections ? (
      <BpCollectionsRow
        onOpen={(c) =>
          pushBigPicture({
            kind: "tmdb-collection",
            collectionId: c.collectionId,
            name: c.name,
            image: c.image,
          })
        }
        lead={collectionsLead}
      />
    ) : null,
  });

  for (const row of tail) {
    entries.push({
      key: row.key,
      band: "more",
      catalogCards: row.metas.length > 0,
      node: (
        <BpRow
          title={row.name}
          metas={row.metas}
          row={row}
          shape={bpRowShape(row, numerals)}
          onSelect={onSelect}
          lead={catalogLead(row)}
        />
      ),
    });
  }

  for (const lead of [cwLead, servicesLead, liveLead, collectionsLead])
    links.set(lead.rowKey, lead);

  return (
    <div ref={pageRef} className="relative flex h-full flex-col">
      <HomeHero phase={phase} />
      <BpSceneCatalog
        renderShelves={(shelves, leads, fallback) => (
          <HomeShelves
            shelves={shelves}
            leads={leads}
            services={services}
            showCollections={showCollections}
            order={entries}
          >
            {fallback}
          </HomeShelves>
        )}
        rows={[...seasonal, ...visible]}
        leads={links}
        ranks={numerals}
        cw={cw}
        onSelect={onSelect}
      >
        <HomeRail entries={entries} signature={signature} resumeCount={cw.length} />
      </BpSceneCatalog>
    </div>
  );
}

function HomeShelves({
  shelves,
  leads,
  services,
  showCollections,
  order,
  children,
}: {
  shelves: SceneRow[];
  leads: Map<string, BpRowLead>;
  services: StreamingService[];
  showCollections: boolean;
  order: BpRailEntry[];
  children: ReactNode;
}) {
  const t = useBpT();
  const { shelf: guide, hot, onHot } = useGuideShelf();
  const layout = useRef(order);
  layout.current = order;
  const onShelfChange = useCallback(
    (key: string | null) => {
      if (key !== "live") onHot(null);
      publishBpBand(layout.current.find((row) => row.key === key)?.band ?? null);
    },
    [onHot],
  );
  const { entries } = useBpCuratedRow(30, showCollections);
  const service = useServiceShelf(services, t("Your streaming"), (s) =>
    pushBigPicture({ kind: "service", service: s }),
  );
  const collections =
    showCollections && entries.length ? collectionShelf(entries, t, false) : undefined;
  // Discover uses a full-width band title. Home needs the same header and
  // action clearance as the adjacent poster rows.
  const rows = orderSceneRows(order, [...shelves, service, guide, collections]).map((row) =>
    row.trackClass ? { ...row, trackHeading: true } : row,
  );
  return (
    <>
      {guide && <BpLiveHero item={hot} />}
      <SceneHome picture leads={leads} rows={rows} onShelfChange={onShelfChange}>
        {children}
      </SceneHome>
    </>
  );
}

// Keep rail movement and delayed hero changes local. Recreating the catalog
// entries on each focus change makes every mounted row render again.
function HomeRail({
  entries,
  signature,
  resumeCount,
}: {
  entries: BpRailEntry[];
  signature: string;
  resumeCount: number;
}) {
  const { railRef, activeRow, railShift } = useBpRail(
    bpRailSignature([signature, String(resumeCount)]),
  );
  useBpLayoutReflow({ railRef, signature, routeKey: "home" });
  // On return the saved tile must exist before the focus engine restores it.
  const savedRow = useRef(readBpPosition("home")?.rowKey);
  const restoreIndex = isTvBuild()
    ? entries.findIndex((e) => e.key === savedRow.current)
    : undefined;
  return (
    <BpRail
      independentFocus
      restoreIndex={restoreIndex}
      railRef={railRef}
      entries={entries}
      activeRow={activeRow}
      railShift={railShift}
    />
  );
}

function HomeHero({ phase }: { phase: BpPagePhase }) {
  const { band, art: bandArt } = useBpBandState(BAND_SETTLE_MS);
  const [identityUp, setIdentityUp] = useState(false);

  useEffect(() => () => publishBpBand(null), []);

  // Only a band that owns its own backdrop has nothing better to put in the
  // hero. A card-owning band already has the focused title, so flashing its
  // label first just delays the hero and reads as the page loading twice.
  useEffect(() => {
    setIdentityUp(band?.owns === "band");
  }, [band]);

  return (
    <div data-bp-home-hero className="relative z-20 shrink-0 pt-[var(--bp-page-top)]">
      <div className="relative">
        <div
          className={`motion-reduce:transition-none ${
            identityUp
              ? "opacity-0 transition-opacity duration-[180ms] ease-[var(--bp-ease-in)]"
              : "opacity-100 transition-opacity duration-[300ms] delay-[140ms] ease-[var(--bp-ease)]"
          }`}
        >
          <BpSpotlight phase={phase} />
        </div>
        <BpBandIdentity band={band} art={bandArt} up={identityUp} />
      </div>
    </div>
  );
}
