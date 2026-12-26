import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usesAndroidMpv } from "@/lib/platform";
import harborDiscord from "@/assets/harbor-discord.svg";
import { Dropdown } from "@/components/dropdown";
import { ModalShell, useModalExit } from "@/components/modal-shell";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { LANGUAGES } from "@/lib/i18n/languages";
import { searchAnime, searchCinemeta } from "@/lib/search";
import {
  DISCORD_LINK_SITES,
  PROFILE_DEFAULTS,
  discordLinkSite,
  profileFor,
  type DiscordTitleProfile,
} from "@/lib/discord/title-profiles";
import { discordCardChoice, useDiscordCardOn, useHarborAuthor } from "@/lib/discord/account-link";
import { useView } from "@/lib/view";
import { DiscordAccountRow } from "./discord-account-row";
import { SettingRow } from "../kit";
import { ROW_DESC, Section, Segmented, ToggleRow } from "../shared";
import { PrivacyRow } from "../privacy-row";
import { isTauri } from "../player-panel/internals";

const ACTION_BUTTON =
  "inline-flex min-h-10 items-center rounded-md bg-ink px-3.5 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90";
const QUIET_BUTTON =
  "inline-flex min-h-10 items-center rounded-md px-3 text-[13px] font-medium text-ink-muted transition-colors hover:bg-elevated hover:text-ink";
const TEXT_INPUT =
  "h-11 rounded-md bg-canvas px-3.5 text-[15.5px] leading-[22px] text-ink placeholder:text-ink-subtle transition-colors focus:bg-elevated focus:outline-none";

export function PrivacyTab() {
  const t = useT();
  return (
    <>
      <Section
        title={t("Privacy")}
        subtitle={t(
          "Choose whether to block requests to known advertising, analytics, and tracking services.",
        )}
      >
        <PrivacyRow />
      </Section>

      {isTauri && (
        <Section
          title={t("Discord Rich Presence")}
          subtitle={t("Control what appears on your Discord profile while you use Harbor.")}
        >
          <DiscordPresenceRow />
        </Section>
      )}
    </>
  );
}

function DiscordPresenceRow() {
  const t = useT();
  const { settings, update } = useSettings();
  const on = useDiscordCardOn(settings);
  const author = useHarborAuthor();
  const signedIn = author !== null;
  const linked = !!author?.discordPresence;
  const profiles = settings.discordTitleProfiles;
  const [selected, setSelected] = useState("global");
  const [adding, setAdding] = useState(false);
  const profile = settings.discordTitleProfilesEnabled
    ? (profiles.find((entry) => entry.id === selected) ?? null)
    : null;
  const site = discordLinkSite(profile?.linkSite ?? settings.discordLinkSite).label;
  const titleLinkLabel = t(`View on ${site}`);
  const episodeLinkLabel = t(`View Episode on ${site}`);
  // The title on screen now, so the panel can say whether the picked title matches it.
  const { meta: viewMeta, picker } = useView();
  const onScreen = viewMeta ?? picker?.meta;
  const matchedNow = profile
    ? profileFor([profile], onScreen?.id, onScreen?.name, onScreen?.poster) === profile
    : false;

  const patchProfile = (patch: Partial<DiscordTitleProfile>) => {
    if (!profile) return;
    update({
      discordTitleProfiles: profiles.map((entry) =>
        entry.id === profile.id ? { ...entry, ...patch } : entry,
      ),
    });
  };

  // The app may name a title in another language, so link it to what is on screen now.
  const linkToOnScreen = () => {
    if (!profile || !onScreen) return;
    const nextIds = [...new Set([...profile.ids, onScreen.id].filter(Boolean))];
    update({
      discordTitleProfiles: profiles.map((entry) =>
        entry.id === profile.id
          ? {
              ...entry,
              ids: nextIds,
              name: onScreen.name || entry.name,
              poster: onScreen.poster ?? entry.poster,
            }
          : entry,
      ),
    });
  };

  const removeProfile = () => {
    if (!profile) return;
    update({ discordTitleProfiles: profiles.filter((entry) => entry.id !== profile.id) });
    setSelected("global");
  };

  const addTitle = (hit: TitleHit) => {
    const existing = profiles.find((entry) => entry.id === hit.id || entry.ids.includes(hit.id));
    if (!existing) {
      const next: DiscordTitleProfile = {
        ...PROFILE_DEFAULTS,
        id: hit.id,
        ids: hit.ids,
        name: hit.name,
        type: hit.type,
      };
      if (hit.poster) next.poster = hit.poster;
      if (hit.year) next.year = hit.year;
      update({ discordTitleProfiles: [...profiles, next] });
      setSelected(hit.id);
      return;
    }
    setSelected(existing.id);
  };

  return (
    <>
      <ToggleRow
        label={t("Show on Discord")}
        sub={
          usesAndroidMpv()
            ? !linked && t("Link your Discord account to share activity.")
            : t(
                "Display what you are watching on your Discord profile, with the show poster and a live progress bar. Needs the Discord app open on this computer, or a linked Discord account.",
              )
        }
        leading={
          <img
            src={harborDiscord}
            alt=""
            draggable={false}
            className="h-5 w-5 shrink-0 object-contain"
          />
        }
        value={on}
        onChange={(next) => update(discordCardChoice(next))}
      />
      <DiscordAccountRow />
      {usesAndroidMpv() && <DiscordLink enabled={on} offer={!signedIn} />}
      {on && (
        <>
          <ToggleRow
            label={t("Titles")}
            sub={t("Give a single show or movie its own card, or keep it off Discord completely.")}
            value={settings.discordTitleProfilesEnabled}
            onChange={(discordTitleProfilesEnabled) => update({ discordTitleProfilesEnabled })}
          />
          {settings.discordTitleProfilesEnabled && (
            <>
              <SettingRow
                label={t("Settings for")}
                desc={t("Global is the card for every title. A title has its own choices.")}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Dropdown
                    value={profile ? profile.id : "global"}
                    onChange={(value) => setSelected(value)}
                    options={[
                      { value: "global", label: t("Global") },
                      ...profiles.map((entry) => ({
                        value: entry.id,
                        label: entry.year ? `${entry.name} (${entry.year})` : entry.name,
                      })),
                    ]}
                    className="w-[240px] max-w-full"
                  />
                  <button type="button" onClick={() => setAdding(true)} className={ACTION_BUTTON}>
                    {`+ ${t("Add a title")}`}
                  </button>
                  {profile && (
                    <button
                      type="button"
                      onClick={removeProfile}
                      className="inline-flex items-center rounded-[8px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-[15px] font-medium text-red-400 transition hover:bg-red-500/20"
                    >
                      {t("Remove this title")}
                    </button>
                  )}
                </div>
              </SettingRow>
            </>
          )}
          {profile ? (
            <>
              <ToggleRow
                label={t("Never show it")}
                sub={t("The card clears while this title plays or is on screen.")}
                value={profile.hidden}
                onChange={(hidden) => patchProfile({ hidden })}
              />
              <ToggleRow
                label={t("Show while paused")}
                sub={t("Keep the presence visible when playback is paused.")}
                value={profile.showWhenPaused}
                onChange={(showWhenPaused) => patchProfile({ showWhenPaused })}
              />
              <ToggleRow
                label={t("Show poster")}
                sub={t("Reveal the artwork for this title.")}
                value={profile.showPoster}
                onChange={(showPoster) => patchProfile({ showPoster })}
              />
              <ToggleRow
                label={t("Fit the poster")}
                sub={t(
                  "Keep the whole poster inside a square with empty sides, so Discord does not crop it. Uses the public wsrv.nl image resizer.",
                )}
                value={profile.squarePosters ?? settings.discordSquarePosters}
                onChange={(squarePosters) => patchProfile({ squarePosters })}
              />
              <ToggleRow
                label={t("Show the name")}
                sub={t("Off keeps 'Watching something'.")}
                value={profile.showName}
                onChange={(showName) => patchProfile({ showName })}
              />
              <ToggleRow
                label={t("Episode description")}
                sub={t("Show the description of the episode that plays.")}
                value={profile.showDescription}
                onChange={(showDescription) => patchProfile({ showDescription })}
              />
              <ToggleRow
                label={t("Show elapsed time")}
                sub={t("Display the progress bar for this title.")}
                value={profile.showTimestamp}
                onChange={(showTimestamp) => patchProfile({ showTimestamp })}
              />
              <Segmented
                label={t("Open links on")}
                sub={t("The site that the card's title and episode buttons open.")}
                value={profile.linkSite}
                options={DISCORD_LINK_SITES}
                onChange={(linkSite) => patchProfile({ linkSite })}
              />
              <ToggleRow
                label={titleLinkLabel}
                sub={t("Add a button that opens the title on the site above.")}
                value={profile.showTitleLink ?? profile.showLinks}
                onChange={(showTitleLink) => patchProfile({ showTitleLink })}
              />
              <ToggleRow
                label={episodeLinkLabel}
                sub={t("Add a button that opens the episode that plays on the site above.")}
                value={profile.showEpisodeLink ?? profile.showLinks}
                onChange={(showEpisodeLink) => patchProfile({ showEpisodeLink })}
              />
              <ToggleRow
                label={t("Get Harbor button")}
                sub={t("Add a button that opens the Harbor website.")}
                value={profile.showWebsiteButton}
                onChange={(showWebsiteButton) => patchProfile({ showWebsiteButton })}
              />
              <ToggleRow
                label={t("Wishlist note")}
                sub={t(
                  "Add 'On your wishlist' to the card when the title you browse is on your watchlist.",
                )}
                value={profile.showWishlist}
                onChange={(showWishlist) => patchProfile({ showWishlist })}
              />
              <SettingRow
                label={t("Card language")}
                desc={t(
                  "Language of the text Harbor writes on your Discord card. Titles and episodes keep the language of their own metadata.",
                )}
              >
                <Dropdown
                  value={profile.language}
                  onChange={(value) =>
                    patchProfile({ language: value as DiscordTitleProfile["language"] })
                  }
                  options={[
                    { value: "app", label: t("Match app language") },
                    ...LANGUAGES.map((language) => ({
                      value: language.code,
                      label: language.nativeLabel,
                    })),
                  ]}
                  className="w-[280px] max-w-full"
                />
              </SettingRow>
              <p className={`max-w-[70ch] ${ROW_DESC}`}>
                {onScreen?.name
                  ? `${t("On screen now: {name}").replace("{name}", onScreen.name)} — ${
                      matchedNow ? t("matched") : t("not matched")
                    }`
                  : t("This title is not on screen now.")}
              </p>
              {onScreen && !matchedNow && (
                <SettingRow
                  label={t("Use the title on screen")}
                  desc={t(
                    "Link this entry to the title you look at now, so the card finds it in any language.",
                  )}
                >
                  <button type="button" onClick={linkToOnScreen} className={ACTION_BUTTON}>
                    {t("Link it")}
                  </button>
                </SettingRow>
              )}
            </>
          ) : (
            <>
              <ToggleRow
                label={t("Hide the title")}
                sub={t("Show 'Watching something' with no show name or poster.")}
                value={settings.discordHideTitle}
                onChange={(discordHideTitle) => update({ discordHideTitle })}
              />
              <ToggleRow
                label={t("Show while paused")}
                sub={t("Keep the presence visible when playback is paused.")}
                value={settings.discordShowWhenPaused}
                onChange={(discordShowWhenPaused) => update({ discordShowWhenPaused })}
              />
              <ToggleRow
                label={t("Show while browsing")}
                sub={t("Display 'Browsing Harbor' when nothing is playing.")}
                value={settings.discordShowWhenBrowsing}
                onChange={(discordShowWhenBrowsing) => update({ discordShowWhenBrowsing })}
              />
              <ToggleRow
                label={t("Show poster")}
                sub={t(
                  "Reveal the show or movie artwork. Off keeps the title but hides the poster.",
                )}
                value={settings.discordShowPoster}
                onChange={(discordShowPoster) => update({ discordShowPoster })}
              />
              <ToggleRow
                label={t("Fit the poster")}
                sub={t(
                  "Keep the whole poster inside a square with empty sides, so Discord does not crop it. Uses the public wsrv.nl image resizer.",
                )}
                value={settings.discordSquarePosters}
                onChange={(discordSquarePosters) => update({ discordSquarePosters })}
              />
              <ToggleRow
                label={t("Show elapsed time")}
                sub={t("Display the live progress bar showing how far into the title you are.")}
                value={settings.discordShowTimestamp}
                onChange={(discordShowTimestamp) => update({ discordShowTimestamp })}
              />
              <ToggleRow
                label={t("Episode description")}
                sub={t(
                  "Show the episode's description on the card. Off keeps the card short: the name, the score, and the season or year.",
                )}
                value={settings.discordShowDescription}
                onChange={(discordShowDescription) => update({ discordShowDescription })}
              />
              <SettingRow
                label={t("Card language")}
                desc={t(
                  "Language of the text Harbor writes on your Discord card. Titles and episodes keep the language of their own metadata.",
                )}
              >
                <Dropdown
                  value={settings.discordLanguage}
                  onChange={(discordLanguage) =>
                    update({ discordLanguage: discordLanguage as typeof settings.discordLanguage })
                  }
                  options={[
                    { value: "app", label: t("Match app language") },
                    ...LANGUAGES.map((language) => ({
                      value: language.code,
                      label: language.nativeLabel,
                    })),
                  ]}
                  className="w-[280px] max-w-full"
                />
              </SettingRow>
              <ToggleRow
                label={t("Get Harbor button")}
                sub={t("Add a button that opens the Harbor website.")}
                value={settings.discordShowWebsiteButton}
                onChange={(discordShowWebsiteButton) => update({ discordShowWebsiteButton })}
              />
              <Segmented
                label={t("Open links on")}
                sub={t("The site that the card's title and episode buttons open.")}
                value={settings.discordLinkSite}
                options={DISCORD_LINK_SITES}
                onChange={(discordLinkSite) => update({ discordLinkSite })}
              />
              <ToggleRow
                label={titleLinkLabel}
                sub={t("Add a button that opens the title on the site above.")}
                value={settings.discordShowLinkButton}
                onChange={(discordShowLinkButton) => update({ discordShowLinkButton })}
              />
              <ToggleRow
                label={episodeLinkLabel}
                sub={t("Add a button that opens the episode that plays on the site above.")}
                value={settings.discordShowEpisodeLinkButton}
                onChange={(discordShowEpisodeLinkButton) =>
                  update({ discordShowEpisodeLinkButton })
                }
              />
              <ToggleRow
                label={t("Show what you are listening to")}
                sub={t(
                  "Share the track, artist and album art while music plays, with a Listen in Harbor button.",
                )}
                value={settings.discordMusicPresence}
                onChange={(discordMusicPresence) => update({ discordMusicPresence })}
              />
              {settings.discordMusicPresence && settings.discordShowWhenPaused && (
                <ToggleRow
                  label={t("Hide music after pausing")}
                  sub={t(
                    "Clear the music presence a few seconds after pausing instead of leaving 'Paused' visible. It comes back when playback resumes.",
                  )}
                  value={settings.discordHideMusicWhenPaused}
                  onChange={(discordHideMusicWhenPaused) => update({ discordHideMusicWhenPaused })}
                />
              )}
              <ToggleRow
                label={t("Watch party join button")}
                sub={t("Add a Join button with your room link while you're in a watch party.")}
                value={settings.discordShowPartyJoin}
                onChange={(discordShowPartyJoin) => update({ discordShowPartyJoin })}
              />
              <ToggleRow
                label={t("Wishlist note")}
                sub={t(
                  "Add 'On your wishlist' to the card when the title you browse is on your watchlist.",
                )}
                value={settings.discordShowWishlist}
                onChange={(discordShowWishlist) => update({ discordShowWishlist })}
              />
              <p className={`max-w-[70ch] ${ROW_DESC}`}>
                {t("Activity from adult addons is never shown on Discord.")}
              </p>
            </>
          )}
        </>
      )}
      {adding && <AddTitleDialog onPick={addTitle} onClose={() => setAdding(false)} />}
    </>
  );
}

type DiscordReply = { status: string; saved?: boolean; reason?: string };

/** This phone's own link, for people without a Harbor account and for links made before. */
function DiscordLink({ enabled, offer }: { enabled: boolean; offer: boolean }) {
  const t = useT();
  const [state, setState] = useState("idle");
  const [saved, setSaved] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const show = (result: DiscordReply) => {
    setState(result.status);
    setSaved(result.saved === true);
    setReason(result.reason ?? "");
  };
  useEffect(() => {
    let active = true;
    const poll = () =>
      void invoke<DiscordReply>("android_discord", { request: { cmd: "status" } })
        .then((result) => {
          if (active) show(result);
        })
        .catch(() => {
          if (active) setState("unavailable");
        });
    poll();
    const timer = window.setInterval(poll, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
  async function change(cmd: "unlink" | "link") {
    setBusy(true);
    try {
      show(await invoke<DiscordReply>("android_discord", { request: { cmd } }));
    } catch {
      setState("unavailable");
    } finally {
      setBusy(false);
    }
  }
  const connected = state === "ready" || state === "saved";
  const pending = state === "connecting";
  if (!saved && (!offer || (!enabled && state === "idle"))) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <span role="status" className="min-w-0 flex-1 text-sm text-ink-muted">
        {connected
          ? t("Linked")
          : pending
            ? t("Connecting...")
            : state === "idle"
              ? "Discord"
              : `${t("Connection failed")}${state === "error" && reason ? ` (${reason})` : ""}`}
      </span>
      {offer && enabled && !pending && !connected && (
        <button
          type="button"
          className="min-h-11 rounded-full bg-ink px-4 text-sm font-semibold text-canvas"
          disabled={busy}
          onClick={() => void change("link")}
        >
          {t("Link Discord")}
        </button>
      )}
      {(pending || connected || saved) && (
        <button
          type="button"
          className="min-h-11 rounded-full bg-elevated px-4 text-sm text-ink"
          disabled={busy}
          onClick={() => void change("unlink")}
        >
          {pending ? t("Cancel") : t("Unlink")}
        </button>
      )}
    </div>
  );
}

/** One row that the cover search can return. */
type TitleHit = {
  id: string;
  ids: string[];
  name: string;
  year?: string;
  poster?: string;
  type: NonNullable<DiscordTitleProfile["type"]>;
};

type HitKind = "all" | TitleHit["type"];

function cinemetaHits(metas: Awaited<ReturnType<typeof searchCinemeta>>): TitleHit[] {
  const out: TitleHit[] = [];
  for (const meta of [...metas.series, ...metas.movies]) {
    if (!meta.id) continue;
    const year = typeof meta.releaseInfo === "string" ? meta.releaseInfo.slice(0, 4) : undefined;
    out.push({
      id: meta.id,
      ids: [meta.id],
      name: meta.name,
      year,
      poster: meta.poster ?? undefined,
      type: meta.type === "movie" ? "movie" : "series",
    });
  }
  return out;
}

/**
 * A search that still finds a title when the typed words are only close to its name.
 * The first try uses the whole query; the next tries drop words, so "stranger thing"
 * and "breaking brea" both land on the right show.
 */
async function findTitles(query: string, kind: HitKind, signal: AbortSignal): Promise<TitleHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const variants = new Set<string>([q]);
  const parts = q.split(/\s+/);
  if (parts.length > 1) {
    variants.add(parts.slice(0, -1).join(" "));
    variants.add(parts[0]);
  } else if (q.length >= 5) {
    variants.add(q.slice(0, Math.ceil(q.length * 0.7)));
  }
  const lists = await Promise.all(
    [...variants].map(async (variant) => {
      const jobs: Array<Promise<TitleHit[]>> = [];
      if (kind === "all" || kind === "movie" || kind === "series") {
        jobs.push(searchCinemeta(variant, signal).then(cinemetaHits));
      }
      if (kind === "all" || kind === "anime") {
        jobs.push(
          searchAnime(variant, 12, signal)
            .then((hits) =>
              hits.map((hit): TitleHit | null => {
                const ids = [
                  hit.kitsuId ? `kitsu:${hit.kitsuId}` : "",
                  hit.malId ? `mal:${hit.malId}` : "",
                  hit.anilistId ? `anilist:${hit.anilistId}` : "",
                ].filter(Boolean);
                if (ids.length === 0) return null;
                return {
                  id: ids[0],
                  ids,
                  name: hit.name,
                  year: hit.year ?? undefined,
                  poster: hit.poster ?? undefined,
                  type: "anime",
                };
              }),
            )
            .then((hits) => hits.filter((hit): hit is TitleHit => hit !== null))
            .catch(() => [] as TitleHit[]),
        );
      }
      const groups = await Promise.all(jobs.map((job) => job.catch(() => [] as TitleHit[])));
      return groups.flat();
    }),
  );
  const seen = new Set<string>();
  const merged: TitleHit[] = [];
  for (const hit of lists.flat()) {
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    merged.push(hit);
  }
  const key = q.toLowerCase();
  const score = (hit: TitleHit) => {
    const name = hit.name.toLowerCase();
    if (name === key) return 3;
    if (name.startsWith(key)) return 2;
    if (name.includes(key)) return 1;
    return 0;
  };
  return merged.sort((a, b) => score(b) - score(a)).slice(0, 24);
}

/** A cover search, so a title is picked by sight, not by typing its exact name. */
function AddTitleDialog({
  onPick,
  onClose,
}: {
  onPick: (hit: TitleHit) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<HitKind>("all");
  const [results, setResults] = useState<TitleHit[]>([]);
  const [busy, setBusy] = useState(false);
  const { closing, close } = useModalExit(onClose);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    const id = window.setTimeout(() => {
      void findTitles(q, kind, controller.signal)
        .then((found) => {
          if (!controller.signal.aborted) setResults(found);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(id);
    };
  }, [query, kind]);

  return (
    <ModalShell closing={closing} onDismiss={close} width={760} labelledBy="discord-add-title">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 id="discord-add-title" className="text-[17px] font-semibold text-ink">
          {t("Add a title")}
        </h2>
        <button type="button" onClick={close} className={QUIET_BUTTON}>
          {t("Close")}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
        {(
          [
            { value: "all", label: t("All") },
            { value: "movie", label: t("Movie") },
            { value: "series", label: t("TV show") },
            { value: "anime", label: t("Anime") },
          ] as Array<{ value: HitKind; label: string }>
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setKind(option.value)}
            className={
              kind === option.value
                ? "inline-flex min-h-9 items-center rounded-md bg-ink px-3 text-[13px] font-semibold text-canvas"
                : QUIET_BUTTON
            }
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="px-5 py-4">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search shows and movies")}
          className={`${TEXT_INPUT} w-full`}
        />
      </div>
      <div className="min-h-[240px] overflow-y-auto px-5 pb-5">
        {busy && <p className={ROW_DESC}>{t("Searching…")}</p>}
        {!busy && query.trim().length >= 2 && results.length === 0 && (
          <p className={ROW_DESC}>{t("No matches.")}</p>
        )}
        {results.length > 0 && (
          <div className="grid grid-cols-4 gap-3">
            {results.map((hit) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => {
                  onPick(hit);
                  close();
                }}
                className="group text-start"
              >
                <PosterTile poster={hit.poster} name={hit.name} />
                <p className="mt-1 line-clamp-2 text-[13px] font-medium text-ink">{hit.name}</p>
                {hit.year && <p className="text-[12px] text-ink-subtle">{hit.year}</p>}
              </button>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/** A 2:3 cover. A missing or broken cover shows a question mark, never a black hole. */
function PosterTile({ poster, name }: { poster?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex aspect-[2/3] w-full items-center justify-center overflow-hidden rounded-md bg-elevated">
      {poster && !failed ? (
        <img
          src={poster}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]"
        />
      ) : (
        <span aria-hidden="true" title={name} className="text-3xl font-semibold text-ink-subtle/60">
          ?
        </span>
      )}
    </div>
  );
}
