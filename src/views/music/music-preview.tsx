import { useEffect, useRef, useState } from "react";
import { useScrollMemory } from "@/lib/view";
import { MusicCoverCard } from "@/components/music/music-cover-card";
import { MusicSectionHead } from "@/components/music/music-track-grid";
import { MUSIC_SEARCH_EVENT, takeMusicSearchRequest } from "@/lib/music/navigation";
import { previewAlbums as albums, searchPreviewAlbums } from "@/lib/music/preview";
import { useT } from "@/lib/i18n";

export function MusicPreview({ active }: { active: boolean }) {
  const main = useRef<HTMLElement>(null);
  useScrollMemory("music", main, active);
  const t = useT();
  const [selected, select] = useState(albums[0]);
  useEffect(() => {
    function selectResult() {
      const query = takeMusicSearchRequest();
      if (!query) return;
      const [album] = searchPreviewAlbums(query, 1);
      if (album) select(album);
    }
    selectResult();
    window.addEventListener(MUSIC_SEARCH_EVENT, selectResult);
    return () => window.removeEventListener(MUSIC_SEARCH_EVENT, selectResult);
  }, []);
  return (
    <main ref={main} className="flex-1 overflow-y-auto px-12 pt-28 pb-14">
      <h1 className="mb-8 text-4xl font-bold text-ink">{t("Music")}</h1>
      <MusicSectionHead title={t("music.library.albums")} subtitle={t("Preview")} />
      <div
        className="my-5 grid grid-cols-6 gap-5"
        data-css-artwork=""
        data-tv-nav-zone="music-preview"
      >
        {albums.map((album, index) => (
          <div key={album.item.id} className="min-w-0">
            <MusicCoverCard
              item={album.item}
              subtitle=""
              overlay={
                <span
                  aria-hidden
                  className="absolute inset-0 flex items-end p-4 text-xl font-bold text-white"
                  style={{
                    background: `radial-gradient(circle at ${28 + index * 9}% 37%, transparent 13%, rgba(255,255,255,.32) 13.5%, transparent 28%),
                repeating-radial-gradient(circle at ${28 + index * 9}% 37%, transparent 0 10px, rgba(255,255,255,.15) 11px 12px),
                linear-gradient(${120 + index * 30}deg, hsl(${196 + index * 51},60%,55%), #11131e)`,
                  }}
                >
                  <span>{album.item.title}</span>
                </span>
              }
              onOpen={() => select(album)}
              className={
                album === selected
                  ? "text-ink"
                  : "opacity-75 hover:opacity-100 focus-within:opacity-100"
              }
            />
            <span className="mt-px text-[13px] text-ink-subtle">{album.item.artist}</span>
          </div>
        ))}
      </div>
      <section aria-live="polite" className="pt-5">
        <MusicSectionHead title={selected.item.title} subtitle={selected.item.artist} />
        <ol className="mt-3 divide-y divide-edge-soft">
          {selected.tracks.map((title, index) => (
            <li key={title} className="flex items-center gap-5 py-3 text-ink">
              <span className="text-sm tabular-nums text-ink-subtle">{index + 1}</span>
              {title}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
