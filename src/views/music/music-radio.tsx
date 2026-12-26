import { useEffect, useState } from "react";
import { Dropdown } from "@/components/dropdown";
import { MusicGlyph } from "@/components/icons/music-glyph";
import { MusicCoverCard } from "@/components/music/music-cover-card";
import { MusicTrackPlaybackMark } from "@/components/music/music-now-playing-mark";
import { MusicPlaylistSearch } from "@/components/music/music-playlist-search";
import { MusicCardsSkeleton } from "@/components/music/music-skeletons";
import {
  MusicSectionEmpty,
  MusicSectionError,
  MusicSectionHead,
} from "@/components/music/music-track-grid";
import { activeProfileId } from "@/lib/active-profile-id";
import { useT } from "@/lib/i18n";
import { getMusicState, playMusic, toggleMusicPlayback } from "@/lib/music/player";
import { radioFilters, searchStations } from "@/lib/music/radio/directory";
import { radioFavorites, toggleRadioFavorite } from "@/lib/music/radio/favorites";
import { stationTrack, type Station } from "@/lib/music/radio/stations";

// Opening Audio settings replaces this tab, so the search waits here for the way back.
const searched = new Map<string, { query: string; country: string; tag: string }>();

export function MusicRadio() {
  const profile = activeProfileId();
  return <RadioBrowser key={profile} profile={profile} />;
}

function RadioBrowser({ profile }: { profile: string }) {
  const t = useT();
  const [query, setQuery] = useState(() => searched.get(profile)?.query ?? "");
  const [country, setCountry] = useState(() => searched.get(profile)?.country ?? "");
  const [tag, setTag] = useState(() => searched.get(profile)?.tag ?? "");
  const [countries, setCountries] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<Station[] | null>(null);
  const [results, setResults] = useState<Station[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filterError, setFilterError] = useState(false);
  const [retry, setRetry] = useState(0);
  const name = query.trim();

  useEffect(() => {
    searched.set(profile, { query, country, tag });
  }, [profile, query, country, tag]);

  useEffect(() => {
    void radioFavorites(profile).then(setFavorites);
  }, [profile]);

  useEffect(() => {
    let active = true;
    setFilterError(false);
    for (const kind of ["countries", "tags"] as const) {
      void radioFilters(kind).then(
        (values) => {
          if (active) (kind === "countries" ? setCountries : setTags)(values);
        },
        () => {
          if (active) setFilterError(true);
        },
      );
    }
    return () => {
      active = false;
    };
  }, [retry]);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setResults(null);
    const timer = window.setTimeout(
      () => {
        void searchStations({ name, country, tag }).then(
          (rows) => {
            if (active) setResults(rows);
          },
          () => {
            if (active) setFailed(true);
          },
        );
      },
      name ? 350 : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [name, country, tag, retry]);

  const saved = new Set(favorites?.map((station) => station.stationuuid));
  const filtered = Boolean(name || country || tag);
  const rows = filtered
    ? results
        ?.slice()
        .sort((a, b) => Number(saved.has(b.stationuuid)) - Number(saved.has(a.stationuuid)))
    : results?.filter((station) => !saved.has(station.stationuuid));

  function cards(items: Station[]) {
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(135px,45%),1fr))] gap-x-4 gap-y-6">
        {items.map((station) => {
          const track = stationTrack(station);
          const liked = saved.has(station.stationuuid);
          return (
            <div key={track.id} className="relative min-w-0">
              <MusicCoverCard
                item={{
                  kind: "station",
                  id: track.id,
                  connectorId: "radio",
                  name: track.title,
                  artwork: track.artwork,
                  subtitle: track.artist,
                }}
                overlay={<MusicTrackPlaybackMark track={track} />}
                onPlay={() => {
                  if (getMusicState().current?.id === track.id) toggleMusicPlayback();
                  else void playMusic(track).catch(() => {});
                }}
              />
              <button
                type="button"
                disabled={!favorites}
                aria-label={t("music.radio.favorite", { name: station.name })}
                aria-pressed={liked}
                className="absolute end-1 top-1 grid size-10 place-items-center rounded-full bg-canvas/85 text-ink hover:text-accent aria-pressed:text-accent"
                onClick={() => {
                  if (favorites) setFavorites(toggleRadioFavorite(profile, favorites, station));
                }}
              >
                <MusicGlyph name={liked ? "heart-filled" : "heart"} size={19} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <div data-tv-text-field className="min-w-0 flex-[1_1_240px]">
          <MusicPlaylistSearch query={query} onChange={setQuery} label={t("music.radio.search")} />
        </div>
        <Dropdown
          className="min-w-0 flex-[1_1_150px]"
          ariaLabel={t("music.radio.countries")}
          value={country}
          options={[
            { value: "", label: t("music.radio.countries") },
            ...countries.map((value) => ({ value, label: value })),
          ]}
          onChange={setCountry}
        />
        <Dropdown
          className="min-w-0 flex-[1_1_150px]"
          ariaLabel={t("music.genre.eyebrow")}
          value={tag}
          options={[
            { value: "", label: t("music.rollingStone.allGenres") },
            ...tags.map((value) => ({ value, label: value })),
          ]}
          onChange={setTag}
        />
      </div>
      {!filtered && favorites && favorites.length > 0 && (
        <section className="flex flex-col gap-4">
          <MusicSectionHead title={t("music.radio.favorites")} />
          {cards(favorites)}
        </section>
      )}
      <section className="flex flex-col gap-4">
        <MusicSectionHead title={t(filtered ? "music.radio.results" : "music.radio.popular")} />
        {(failed || filterError) && (
          <MusicSectionError
            message={t("music.error.search")}
            onRetry={() => setRetry(retry + 1)}
          />
        )}
        {!failed && !rows && <MusicCardsSkeleton />}
        {rows && rows.length > 0 && cards(rows)}
        {rows?.length === 0 && <MusicSectionEmpty label={t("music.radio.empty")} />}
      </section>
    </>
  );
}
