import { searchTemplate, type SearchFace } from "./bp-search-face";
import type { SceneItem } from "../../home/scene-model";
import { posterFace } from "../bp-tile-face";
import type { useBpLivePlay } from "../use-bp-live";
import { requestMusicHit } from "@/lib/music/navigation";
import { SFX } from "@/lib/sfx";
import { addonLogoSrc, resolveAddonLogo } from "@/components/addon-logo";
import { addonBaseUrl } from "@/lib/addon-url";
import type { EBook } from "@/lib/ebook/api";
import type { Meta } from "@/lib/cinemeta";
import { exitBigPicture, pushBigPicture } from "@/lib/big-picture";
import { resolveMangaIdByTitle } from "@/lib/search-manga-resolve";
import { BpResultCard, resultTemplate } from "../bp-result-card";
import { BpTile } from "../bp-tile";
import { BpSearchCard, animeMeta, HEADSHOT, playSearchChannel } from "../bp-search-rows";
import { bpSectionItems, type BpSearchSection } from "../use-bp-search";
import type { BpGroupCell } from "./bp-search-group";

export type BpCellHandlers = {
  onSelect: (m: Meta) => void;
  onCommit: () => void;
  playChannel: ReturnType<typeof useBpLivePlay>;
  openManga: (mangaId?: string) => void;
  openEBook: (book: EBook) => void;
  openMusic: () => void;
};

const WIDE = "clamp(230px, 19vw, 380px)";
const HERO = "clamp(360px, 30vw, 620px)";

function addonBase(transportUrl: string): string {
  return addonBaseUrl(transportUrl);
}

// A franchise row's manga entries carry an AniList id, and the reader is keyed by
// manga source id, so the id has to be resolved back by title before anything can
// open. Handing the AniList id straight to openManga opens nothing at all, which
// is what made every franchise manga poster a dead card.
async function openMangaMeta(meta: Meta, h: BpCellHandlers): Promise<void> {
  const id = meta.id.startsWith("anilist:")
    ? await resolveMangaIdByTitle(meta.name ?? "")
    : meta.id;
  h.onCommit();
  h.openManga(id);
  exitBigPicture();
}

function titleCell(m: Meta, width: string, h: BpCellHandlers): BpGroupCell {
  const activate = () => (m.type === "manga" ? void openMangaMeta(m, h) : h.onSelect(m));
  return cell(
    m,
    activate,
    <BpResultCard width={width} meta={m} onSelect={activate} />,
    m.logo ? undefined : resultTemplate,
  );
}

function searchCell(
  kind: SearchFace,
  meta: Meta,
  open: () => void,
  installed = false,
): BpGroupCell {
  const activate = () => {
    SFX.click();
    open();
  };
  return {
    key: meta.id,
    node: <BpSearchCard kind={kind} meta={meta} activate={activate} installed={installed} />,
    scene: {
      meta,
      activate,
      template: searchTemplate(kind, installed),
      paintKey: installed ? "installed" : undefined,
    },
  };
}

function cell(
  meta: Meta,
  open: () => void,
  node: BpGroupCell["node"],
  template?: SceneItem["template"],
): BpGroupCell {
  return {
    key: meta.id,
    node,
    scene: {
      meta,
      template,
      activate: () => {
        SFX.click();
        open();
      },
    },
  };
}

// Every section kind produces cells. A kind with no branch here renders a heading
// and a count over an empty track, which is exactly the "search found less than it
// should" the owner reported: manga and the addon index counted toward hasResults
// while nothing on screen drew them.
export function bpSearchCells(section: BpSearchSection, h: BpCellHandlers): BpGroupCell[] {
  switch (section.kind) {
    case "top":
      return section.meta ? [titleCell(section.meta, HERO, h)] : [];

    case "titles":
      return section.metas.map((m) => titleCell(m, WIDE, h));

    case "people":
      return section.people.map((p) => {
        const open = () => {
          h.onCommit();
          pushBigPicture({ kind: "person", personId: p.id, name: p.name });
        };
        return searchCell(
          "person",
          {
            type: "other",
            id: "person:" + p.id,
            name: p.name,
            poster: p.profile ? HEADSHOT + p.profile : undefined,
            description: p.knownFor ?? undefined,
          },
          open,
        );
      });
    case "anime":
      return section.anime.map((hit) => {
        const meta = animeMeta(hit);
        return cell(
          meta,
          () => h.onSelect(meta),
          <BpTile meta={meta} onSelect={h.onSelect} />,
          posterFace,
        );
      });
    // The desktop reader owns manga ids. Never route these through title details.
    case "manga":
      return section.manga.map((m) => {
        const open = () => {
          h.onCommit();
          h.openManga(m.id);
          exitBigPicture();
        };
        return searchCell(
          "manga",
          { id: "manga:" + m.id, type: "manga", name: m.title, poster: m.cover ?? undefined },
          open,
        );
      });
    case "music":
      return section.music.map((hit) =>
        searchCell(
          "music",
          {
            id: "music:" + hit.id,
            type: "other",
            name: hit.title,
            description: hit.subtitle,
            poster: hit.artwork,
          },
          () => {
            h.onCommit();
            requestMusicHit(hit);
            h.openMusic();
            exitBigPicture();
          },
        ),
      );
    case "ebooks":
      return section.ebooks.map((book) =>
        searchCell(
          "ebook",
          {
            id: "ebook:" + book.id,
            type: "other",
            name: book.title,
            poster: book.cover ?? undefined,
          },
          () => {
            h.onCommit();
            h.openEBook(book);
            exitBigPicture();
          },
        ),
      );
    case "livetv":
      return section.channels.map((hit) => {
        const open = () => {
          h.onCommit();
          playSearchChannel(hit, h.playChannel);
        };
        return searchCell(
          "channel",
          {
            id: "iptv:" + hit.playlistId + ":" + hit.channelId,
            type: "channel",
            name: hit.name,
            poster: hit.logo ?? undefined,
            description: hit.group ? hit.group + " · " + hit.playlistName : hit.playlistName,
          },
          open,
        );
      });
    case "collections":
      return section.collections.map((hit) => {
        const open = () => {
          h.onCommit();
          pushBigPicture({
            kind: "collection",
            collectionId: hit.id,
            name: hit.name,
            image: hit.image,
          });
        };
        return searchCell(
          "collection",
          {
            id: "collection:" + hit.id,
            type: "other",
            name: hit.name,
            background: hit.image ?? undefined,
          },
          open,
        );
      });
    case "addonIndex":
      return section.addons.flatMap((hit) => {
        const url = hit.transportUrl;
        if (!url) return [];
        const open = () => {
          h.onCommit();
          pushBigPicture({
            kind: "addon",
            addonId: hit.id,
            name: hit.name,
            base: addonBase(url),
            logo: hit.logo,
          });
        };
        const poster =
          resolveAddonLogo(hit.logo, url) ?? addonLogoSrc(hit.id, hit.name) ?? undefined;
        return [
          searchCell(
            "addon",
            {
              id: "addonhit:" + hit.id,
              type: "other",
              name: hit.name,
              poster,
              description: hit.blurb ?? undefined,
            },
            open,
            hit.installed,
          ),
        ];
      });
  }
}

// A provider snapshot rebuilds the section objects, even for sources that
// have already finished. Keep their React faces and scene actions together.
// Scope this cache to one set of handlers so actions never commit an old query.
export function bpSearchCellReader(handlers: BpCellHandlers) {
  const previous = new Map<
    string,
    {
      kind: BpSearchSection["kind"];
      items: readonly unknown[];
      cells: BpGroupCell[];
    }
  >();
  return (section: BpSearchSection) => {
    const items = bpSectionItems(section);
    const last = previous.get(section.key);
    if (
      last?.kind === section.kind &&
      (items === last.items ||
        (items.length === last.items.length && items.every((item, i) => item === last.items[i])))
    )
      return last.cells;
    const cells = bpSearchCells(section, handlers);
    previous.set(section.key, { kind: section.kind, items, cells });
    return cells;
  };
}
