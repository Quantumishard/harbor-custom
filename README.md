# Harbor Custom

This unofficial Windows fork is based on [Harbor v1.1.0-beta](https://github.com/HarborCommunity/Harbor/releases/tag/v1.1.0-beta) at commit `ff67bcf66179735c1070a96931f67d69a743cb16`. The default branch tracks the latest custom source. Each release tag identifies the corresponding source snapshot.

## Windows download

Download the Windows x64 portable ZIP and `SHA256SUMS.txt` from [the latest release](https://github.com/Quantumishard/harbor-custom/releases/latest). Quit Harbor completely, extract the **entire ZIP into a new folder**, and run `harbor.exe`. Update any shortcuts. Keep the DLLs and resources together. Windows WebView2 is required. Settings and HDR Toys configuration use the existing AppData location.

**Older downloads** may include the removed Stremboxd integration. Avoid signing in or generating links through those builds. This version reads public Letterboxd movie reviews independently. An optional public username can be used for friends' reviews.

## AI picks for movies and series

In the Windows desktop app, open **Settings → AI search → Continue with ChatGPT**. Sign in through your browser with your own eligible account and allow plan usage. Use **Manage usage** to review limits and credit permissions. No account or API key is included in the download.

Open a movie or series and look under **More Like This**. The default matches the title's format. Choose **Movies**, **Series** or **Both** to change the results. Both requests 20 recommendations in total. Results appear as Harbor verifies them. Some lists may be shorter because of metadata matches, duplicates or watched filters. Try **Include watched**, **Similar mood**, **Hidden gems**, or type a refinement such as “slower, with a smaller cast.” **More picks** excludes previous results. **Classic** switches to the usual Trakt or metadata recommendations.

Automatic picks are on by default. Turn off **Use AI picks by default** to make requests manually. **Automatic · Fast** prefers an available Instant or mini model. You can select a specific model instead.

### Accounts and privacy

- Each Harbor profile has its own ChatGPT connection on this Windows installation. Use separate Harbor profiles for different accounts. Windows protects saved credentials with DPAPI. Anyone who can access your signed-in Harbor profile can use that connection. Sign out before sharing a profile.
- Requests send the starting title, release information, requested format, refinements and excluded titles to the provider. Harbor filters watched entries locally and looks up suggested titles through TMDB or Cinemeta. Recommendation lists and refinements are cached locally by profile for up to 30 days.
- **Free backup** uses the OpenRouter free router with your configured OpenRouter key if ChatGPT is unavailable. Turn it off to prevent fallback requests to OpenRouter. If AI is unavailable, Harbor can still show classic recommendations.

## What's in this build

- Type a country, language, year or genre into the main search bar and select the Browse result. Country pages offer the complete movie genre list. Use See all beside language row headings for a paginated grid. Most language rows require 25 votes, with a 5-vote minimum for new releases and genre rows.
- Subtitle sync supports embedded reference timing and audio analysis. Available methods depend on the stream. The custom SubRip sizing and HDR Toys changes are retained.
- Local playback uses the custom `libmpv-2.dll`. Windows casting uses a separate `harbor-processor-mpv.dll` for the newer rendering API. The Windows media versions and hashes are in [windows-media.mjs](scripts/windows-media.mjs).
- Continue Watching keeps durable frames, storage limits and Clear all. Other custom features include remembered grid position, Trakt recommendations, local catalogs, episode ratings, AIOStreams and Easynews changes.

## Continue Watching frames and TorBox date order (2026-10-22)

Captured video frames now recover space from disposable caches, survive title-ID changes, and save even when a native screenshot finishes just after the exit timeout. The TorBox cloud page has a Date added selector that orders torrents, Usenet and web downloads together, newest or oldest first. See [release notes](docs/release-notes/cw-thumbnails-torbox-date-20261022.md).

## HDR Toys film switching (2026-10-19)

Leaving playback now recreates native player sessions that used shaders, preventing HDR output settings from making subtitles grey on the next SDR film. See [release notes](docs/release-notes/hdr-toys-sdr-handoff-20261019.md).

## HDR Toys subtitle-white correction (2026-10-19)

HDR Toys remains enabled for PQ HDR and now preserves white text subtitles. The PQ shader chain is bypassed for SDR/HLG sources, and its temporary output/subtitle properties are restored when inactive. PGS placement and subtitle style settings are unchanged. See [release notes](docs/release-notes/hdr-toys-subtitle-white-20261019.md).

## Catalog filters: TMDB title and year (2026-10-18)

Catalog filters on the AIOMetadata backend now use **TMDB metadata only, with no AI interpretation, semantic review, grounding, or token spending**. The main search bar is unchanged. Ordinary filter text is a literal title substring, matched against TMDB's localized and original titles with case/accent/punctuation normalization. A year constrains the original movie release or first series premiere.

Examples: `The Bear`, `The Bear 2023`, `2023`, `2023-`, `2020-2024`, `Bear since 2023`, `before 2020`, or `between 2020 and 2024`. Quote numeric titles (`"1917"`) or use `title:1917` to distinguish them from years. Append `sort:newest` or `sort:oldest` for global year ordering; default order follows the catalog. These are explicit title/year filters, not general natural-language thematic searches.

The backend scans only members of the selected catalog, uses cached TMDB details, and excludes unverified mappings from matches. Missing TMDB title/year evidence is counted as unknown. Stop returns a frozen sorted partial snapshot; results remain cached for 30 minutes after last use. Catalog-page and metadata failures still report errors without invoking AI fallback.

No Harbor download is required. The user's backend is updated. Existing installations at the October 18 11:44 version can apply `packaging/aiometadata/tmdb-title-year-filters.patch`, rebuild and restart AIOMetadata; new installations use `packaging/aiometadata/natural-catalog-filter.patch`. Older incremental patches in this directory are historical and should not be applied on top of this version. Tests reject AI module imports and cover parsing, metadata mapping, a 1,200-title scan, sorting, pagination, cache and Stop. No paid AI tests were run.

The earlier subtitle color/brightness overrides remain reverted after the PGS placement regression; this backend change does not alter playback or subtitle behavior.

## Community backend (source update, 2026-10-19)

Harbor API requests now use `https://harborcommunity.site`, matching the official community source. The episode-rating response format remains compatible; live checks returned all 20 Making a Murderer ratings and all 44 Ozark ratings. Existing custom features and the OMDb fallback are retained. The Windows package includes this backend update and the preceding HDR Toys fixes.

## Episode-rating recovery (source update, 2026-10-17)

Episode IMDb ratings are now saved locally, shown immediately when returning to a season, and retained if a provider fails. Empty responses can recover after a short backoff; requests have timeouts and missing badges retry automatically. The configured OMDb key remains private, and the existing API-limit handling is preserved. This repair is included in the October 17 packaged build.

TVDB ordering and story arcs now request IMDb ratings for the seasons actually displayed, independently of the main season selector. Cards and rows use matching season/episode coordinates, and multi-season lists fetch at most four seasons concurrently.

Badges still depend on provider coverage. OMDb may omit individual episode ratings even with a premium key; Harbor preserves available IMDb scores and does not invent missing ones or label TMDB scores as IMDb.

## Episode ratings and season return

Cinemeta episode cards and rows now use the configured OMDb key for episode IMDb ratings independently of the retired Harbor service. Desktop episode lists restore the last selected valid season when returning from episode selection, including after the detail view is recreated.

## Remembered search position

Search returns to the same scroll position when reopened or when using Back from a title. A different query, profile, mode, or filter starts at the top. Position memory lasts for the current Harbor session.

## Local catalogs and detail IMDb ratings

Catalogs and Discover now offer **Account + device**, **Stremio account**, and **Local / no login** sources. While signed in, choose **Save account catalogs locally** before signing out. Local mode combines the remembered collection with device addons; use **Catalogs → Customize** to move or hide catalogs. The remembered addon definitions, genre filters, source choice, and local order are preserved per Harbor profile and included in addon backups. Catalog requests still depend on the addon provider. Successful empty account collections replace stale snapshots; network failures preserve the last usable snapshot.

The title detail IMDb badge now recognizes Cinemeta ratings as IMDb, uses matching full metadata, and can fetch a Cinemeta score independently of the title/description provider toggle. A TMDB score is never relabeled as IMDb. Existing rating visibility preferences are retained.

## Source and build information

This repository began as a fresh snapshot of the customized working tree, including its source changes and local source tests. The October 21 and November 6 updates merge the upstream v1.0.1-beta and v1.0.2-beta histories, keeping a shared release ancestor for future updates. It is based on local commit `45f30a4e016ba0f161b1c45aa40107cf64a5d7fb` from October 7, 2026. Historical Git metadata, private app data, login sessions, provider keys, dependency caches, and build outputs are not part of this repository.

See [the preserved upstream README](README-UPSTREAM.md) for architecture and setup details, and [AGENTS.md](AGENTS.md) for contributor instructions. The upstream instructions may refer to services or downloads that are no longer available. The custom Windows builds are rebuilt and packaged with the preserved runtime files. An entirely offline rebuild is not yet verified.

Upstream GitHub workflows are preserved under `docs/upstream-workflows` as inactive reference files. Review and adapt them before enabling automation for this repository.

## Service availability

The desktop application still depends on external services for online features. Harbor-hosted sync, account/community features, relays, authentication proxies, update feeds, and downloaded assets can fail if their hosts disappear. Stremio login, catalog addons, metadata providers, and playback providers also have independent availability. A saved session or cached offline catalog does not establish that a fresh login or fresh catalog will work after shutdown.

## Licensing

Harbor source is distributed under the [MIT License](LICENSE), retaining the original copyright and permission notice. Bundled libraries, binaries, and assets retain their own licenses; see `src-tauri/THIRD-PARTY-NOTICES.txt` and the notices shipped with the Windows package. This repository supplies a player, not a media library or account access.
