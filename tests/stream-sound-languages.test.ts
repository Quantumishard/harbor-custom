// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";
import { soundOf, sourceDubSub, streamDubSub } from "../src/components/dub-sub-pill.tsx";
import { parseStream } from "../src/lib/streams/parser.ts";
import { parseSound } from "../src/lib/streams/parser/parser-sound.ts";

// The pipeline reads the sound of anime sources only, after parsing.
const parsed = (stream: Parameters<typeof parseStream>[0]) => ({
  ...parseStream(stream),
  ...parseSound(stream),
});

const torrentio = (title: string, filename?: string) =>
  parsed({
    name: "Torrentio\n1080p",
    title,
    behaviorHints: filename ? { filename } : undefined,
  } as Parameters<typeof parseStream>[0]);

type Row = {
  title: string;
  filename?: string;
  /** What the source says it is, read by hand. */
  dubSub: "dub" | "sub" | "dual" | null;
  /** The languages it says are spoken, read by hand. */
  spoken: string[];
};

// Sources as Torrentio listed them on 2026-12-08: the names, the line of numbers and,
// where it has one, Torrentio's own line of words and flags.
const ROWS: Row[] = [
  // Jujutsu Kaisen S3E05
  {
    title:
      "Jujutsu Kaisen - S03 - Complete - 2160p HDR Ai 2.0 DualDub + MultiSubs MKV -Mesc\nJujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc/Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc.mkv\n👤 83 💾 1.38 GB ⚙️ ThePirateBay\nMulti Subs / 🇬🇧 / 🇷🇺 / 🇮🇹 / 🇵🇹 / 🇪🇸 / 🇨🇳 / 🇫🇷 / 🇩🇪 / 🇸🇦 / 🇻🇳 / 🇮🇩 / 🇲🇾 / 🇹🇭",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai U2.0 Multi MKV Ver2 -Mesc\nJujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc.mkv\n👤 7 💾 1.38 GB ⚙️ ThePirateBay\nDubbed / Multi Audio",
    dubSub: "dual",
    spoken: [],
  },
  {
    title: "Jujutsu Kaisen - 52 UHDRip\n👤 0 💾 1.36 GB ⚙️ NyaaSi",
    filename: "video.mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "[Feibanyama] JUJUTSU KAISEN S03E05 [IQIYI WebRip 2160p HEVC OPUS Multi-Subs]\n👤 29 💾 698.89 MB ⚙️ NyaaSi\nMulti Subs / 🇬🇧 / 🇷🇺 / 🇮🇹 / 🇵🇹 / 🇪🇸 / 🇲🇽 / 🇨🇳 / 🇫🇷 / 🇩🇪 / 🇸🇦 / 🇻🇳 / 🇮🇩 / 🇲🇾 / 🇹🇭",
    filename: "[Feibanyama] JUJUTSU KAISEN S3 - 05 [IQIYI WebRip 2160p HEVC OPUS Multi-Subs].mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "[Earendur] Jujutsu Kaisen - S03E05 - Passion (2160p Upscaled HEVC Dual-Audio) [Multi-Subs].mkv\n👤 8 💾 2.05 GB ⚙️ TokyoTosho\nDubbed / Multi Subs / Dual Audio / 🇬🇧 / 🇷🇺 / 🇮🇹 / 🇵🇹 / 🇪🇸 / 🇲🇽 / 🇨🇳 / 🇫🇷 / 🇩🇪 / 🇸🇦 / 🇮🇩 / 🇲🇾 / 🇹🇭",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "Jujutsu.Kaisen.S03E05.Passion.2160p.WEB-DL.Dual.AUDIO.x265.Eng.Subs-AniMeitantei\n👤 0 💾 744.48 MB ⚙️ nekoBT\nDubbed / Dual Audio / 🇬🇧 / 🇷🇺 / 🇫🇷 / 🇩🇪",
    filename:
      "Jujutsu.Kaisen.S03E05.Passion.2160p.WEB-DL.Dual.AUDIO.x265.Eng.Subs.AniMeitantei.mkv",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "[ToonsHub] Jujutsu Kaisen S03E05 1080p NF WEB-DL AAC2.0 H.264 (Multi-Subs)\n👤 400 💾 1005.37 MB ⚙️ NyaaSi\nMulti Subs / 🇬🇧 / 🇰🇷 / 🇨🇳 / 🇻🇳 / 🇮🇩 / 🇲🇾 / 🇹🇭",
    filename: "Jujutsu.Kaisen.S03E05.Fever.1080p.NF.WEB-DL.JPN.AAC2.0.H.264.MSubs-ToonsHub.mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title: "[SubsPlease] Jujutsu Kaisen - 52 (1080p) [70834558].mkv\n👤 313 💾 1.36 GB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "[Purple] Jujutsu Kaisen (2020) - S03 - The Culling Game Part 1 (BD 1080p HEVC x265 Opus 2.0) [Dual-Audio] | Jujutsu Kaisen: Shimetsu Kaiyuu Zenpen | 呪術廻戦 死滅回游 前編\n[Purple] JUJUTSU KAISEN - S03E05 (BD 1080p HEVC Opus 2.0).mkv\n👤 146 💾 4.13 GB ⚙️ NyaaSi\nDubbed / Dual Audio",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "Магическая битва: Смертельная миграция / Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen / Sorcery Fight: The Culling Game / JJK 3rd Season (ТВ-3 часть 1) [TV] [12 из 12] [RUS(ext) JAP+Sub] [2026 WEB-DL] [1080p]\n[BudLightSubs] Jujutsu Kaisen S3 - 05 [1080p].mkv\n👤 114 💾 1.37 GB ⚙️ Rutracker\n🇷🇺",
    // "(ext)": the Russian sound is a file of its own beside the video, which plays Japanese.
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "[Xspitfire911] Jujutsu Kaisen S01 >S03+FILM BDRIP 1080p X265 10b…\nJujutsu Kaisen S03/[Xspitfire911] Jujutsu Kaisen S03E05 BDRIP 1080p X265 10bit VOSTFR.mkv\n👤 111 💾 618.13 MB ⚙️ TorrentGalaxy\n🇫🇷",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "JUJUTSU.KAISEN.S03E05.Passion.1080p.CR.WEB-DL.ENG.ITA.JAP.H264-kARiDo\n👤 95 💾 1.47 GB ⚙️ ilCorSaRoNeRo\n🇬🇧 / 🇮🇹",
    filename: "JUJUTSU.KAISEN.S03E05.Passion.1080p.CR.WEB-DL.ENG.ITA.JAP.H264-kARiDo.mkv",
    dubSub: "dual",
    spoken: ["English", "Italian", "Japanese"],
  },
  {
    title:
      "[Anime Time] Jujutsu Kaisen (Episodes 3 4 5 (Fixed) 12) [BD] [Dual Audio][1080p][HEVC 10bit x265][OPUS][Eng Sub] [Batch]\nJujutsu Kaisen - S03E05 - Passion.mkv\n👤 67 💾 697.52 MB ⚙️ NyaaSi\nDubbed / Dual Audio / 🇬🇧",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "[Yameii] Jujutsu Kaisen - S03E05 [English Dub] [CR WEB-DL 1080p H264 AAC] [DB29B3C5] (Jujutsu Kaisen: Shimetsu Kaiyuu Zenpen | The Culling Game Part 1 | Season 3 | S3)\n👤 38 💾 1.36 GB ⚙️ NyaaSi\nDubbed / 🇬🇧",
    filename:
      "[Yameii] Jujutsu Kaisen - S03E05 [English Dub] [CR WEB-DL 1080p H264 AAC] [DB29B3C5].mkv",
    dubSub: "dub",
    spoken: ["English"],
  },
  {
    title:
      "[SonicMaster] Jujutsu Kaisen Season 3 (BD 1080p HEVC) [Multi-Audio] [Multi-Sub]\n[SonicMaster] JUJUTSU KAISEN - S03E05 (BD 1080p HEVC Multi-Language).mkv\n👤 35 💾 5.95 GB ⚙️ NyaaSi\nDubbed / Multi Audio / Multi Subs / 🇬🇧 / 🇷🇺 / 🇵🇹 / 🇪🇸 / 🇲🇽 / 🇨🇳 / 🇹🇼 / 🇫🇷 / 🇩🇪 / 🇵🇱",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "Jujutsu Kaisen S03 2026 WEB-DL 1080p x265 DUAL 2.0\nJujutsu Kaisen S03E05 WEB-DL 1080p x265 DUAL 2.0.mkv\n👤 29 💾 765.64 MB ⚙️ BluDV\nDubbed / Dual Audio / 🇵🇹",
    dubSub: "dual",
    spoken: ["Portuguese"],
  },
  {
    title:
      "Магическая битва: Смертельная миграция / Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen / Sorcery Fight: The Culling Game / JJK 3rd Season (ТВ-3 часть 1) [TV] [12 из 12] [RUS(int) ENG JAP+Sub] [2026 BDRemux] [1080p]\n[SonicMaster] Jujutsu Kaisen S3EP05 (BDRemux 1920x1080 AVC).mkv\n👤 27 💾 6.35 GB ⚙️ Rutracker\n🇬🇧 / 🇷🇺",
    dubSub: "dual",
    spoken: ["Russian", "English", "Japanese"],
  },
  {
    title:
      "Магическая битва / Jujutsu Kaisen [S03] (2026) WEB-DL 1080p от FortunaTV | D | Force Media\n[FortunaTV] Jujutsu Kaisen S3 - 05 (WEB-DL 1920x1080 x264 AAC Rus + Jap).mkv\n👤 24 💾 1.4 GB ⚙️ Rutor\n🇷🇺",
    dubSub: "dual",
    spoken: ["Russian", "Japanese"],
  },
  {
    title: "[Z-A] Jujutsu Kaisen - S03E05 (WEB 1080p AAC)\n👤 19 💾 1.46 GB ⚙️ nekoBT\n🇲🇽",
    filename: "[Z-A] Jujutsu Kaisen - S03E05 (WEB 1080p AAC) [87EA246F].mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "[ToonsHub] Jujutsu Kaisen S03E05 1080p AMZN WEB-DL DDP2.0 H.264 (English-Sub)\n👤 13 💾 724.2 MB ⚙️ NyaaSi",
    filename: "Jujutsu.Kaisen.S03E05.1080p.AMZN.WEB-DL.JPN.DDP2.0.H.264.ESub-ToonsHub.mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "JUJUTSU KAISEN S03E05 VOSTFR 1080p WEB x264 AAC -Tsundere-Raws (CR).mkv\n👤 11 💾 1.35 GB ⚙️ Torrent9\n🇫🇷",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Jujutsu.Kaisen.S03E05.MULTi.1080p.WEB.x264-AMB3R\n👤 10 💾 1.4 GB ⚙️ EXT\nDubbed / Multi Audio",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "[Breeze] JUJUTSU KAISEN S03E05 [1080p AV1] (weekly)\n👤 9 💾 608.22 MB ⚙️ NyaaSi\n🇬🇧 / 🇷🇺 / 🇮🇹 / 🇵🇹 / 🇪🇸 / 🇲🇽 / 🇨🇳 / 🇫🇷 / 🇩🇪 / 🇸🇦 / 🇮🇩 / 🇲🇾 / 🇹🇭",
    filename: "JUJUTSU.KAISEN.S03E05.1080p.CR.WEBRip.AAC2.0.AV1-Breeze.mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "Магическая битва / Jujutsu Kaisen [S03] (2026) WEBRip 1080p | AniPlague\n[AniPlague] Jujutsu Kaisen Shimetsu Kaiyuu Zenpen - 05.mkv\n👤 8 💾 1.41 GB ⚙️ Rutor\n🇷🇺",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "JUJUTSU KAISEN S03E52 DUBBED 1080p WEB H264-SKYANiME\n👤 3 💾 1.37 GB ⚙️ EZTV\nDubbed / 🇬🇧",
    filename: "jujutsu.kaisen.s03e52.dubbed.1080p.web.h264-skyanime[EZTVx.to].mkv",
    dubSub: "dub",
    spoken: ["English"],
  },
  {
    title:
      "Jujutsu Kaisen (2020) [tmdbid-95479]\nSeason 01/Jujutsu Kaisen - S01E52 - Pasión - [WEB-DL-1080p][Dolby Digital Plus 2.0][x264] - [spa, eng, jpn] - LasCositas.mkv\n👤 2 💾 1.53 GB ⚙️ EXT\n🇬🇧 / 🇪🇸",
    dubSub: "dual",
    spoken: ["Spanish", "English", "Japanese"],
  },
  {
    title:
      "JUJUTSU.KAISEN.S03E05.SUBFRENCH.1080p.CR.WEB.x264.AAC-Tsundere-Raws\n👤 2 💾 1.35 GB ⚙️ EXT\n🇫🇷",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "JUJUTSU.KAISEN.S03E52.DUBBED.1080p.WEB.H264-SKYANiME\n👤 1 💾 1.37 GB ⚙️ ThePirateBay\nDubbed",
    filename: "jujutsu.kaisen.s03e52.dubbed.1080p.web.h264-skyanime.mkv",
    dubSub: "dub",
    spoken: [],
  },
  {
    title:
      "[SonicMaster] Jujutsu Kaisen S03E01-E12 [Cantonese Dub] (WEB-DL 1080p VP9 Opus)\n[SonicMaster] Jujutsu Kaisen - S03E05 (WEB-DL 1080p VP9 Opus).mkv\n👤 0 💾 117.78 MB ⚙️ EXT\nDubbed",
    dubSub: "dub",
    spoken: ["Chinese"],
  },
  {
    title: "[Kaizen] Jujutsu Kaisen S3 52 (WEB)\n👤 2 💾 1.5 GB ⚙️ NyaaSi",
    filename: "[Kaizen] Jujutsu Kaisen S3 52 (WEB).mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title: "Jujustsu Kaisen (Serie Anime) 03x05 Lat\n👤 2 💾 127.22 MB ⚙️ Cinecalidad\n🇲🇽",
    dubSub: "dub",
    spoken: ["Spanish (Latin America)"],
  },
  // Chainsaw Man S1E05
  {
    title: "[SubsPlease] Chainsaw Man - 05 (1080p) [16CC6267].mkv\n👤 35 💾 1.36 GB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "ChainsawMan.S01E01-11.JAP.SUB-ITA.MaDCReW-STrEaM.MaDTiA91\nChainsawMan.S01E05.JAP.SUB-ITA.MaDCReW.@MaDTiA91.mp4\n👤 0 💾 241.38 MB ⚙️ 1337x\n🇮🇹",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "Chainsaw Man S01 COMPLETE 1080p 10Bit BluRay MULTI AUDIO Hindi ENG JAP x265 HEVC MSub [ProtonMovies]\nChainsaw Man S01E05 [Bluray 1080p x265 10bit] [Multi Audio] ESub.mkv\n👤 46 💾 426.03 MB ⚙️ 1337x\nDubbed / Multi Audio / Multi Subs / 🇬🇧 / 🇮🇳",
    dubSub: "dual",
    spoken: ["Hindi", "English", "Japanese"],
  },
  {
    title:
      "[MΔD MΔX] Chainsaw Man S01 (2022) HYBRID 1080p 10BITS JPN BDRip AV1 MULTi [ Japanese + GBR BD English + Org Unt. CR Hindi ] ESUBS\nChainsaw Man S01EP05 - Gun Devil HYD 1080p 10BITS SDR JPN BDRip AV1 MULTi [ Japanese + GBR BD English + Org Unt. CR Hindi ] ESUBS — MΔD MΔX.mkv\n👤 1 💾 480.56 MB ⚙️ nekoBT\nDubbed / Multi Audio / 🇬🇧 / 🇮🇳",
    dubSub: "dual",
    spoken: ["Japanese", "English", "Hindi"],
  },
  {
    title:
      "[Salieri] Chainsaw Man S1 - BD (1080p) (HDR) [Dual Audio]\n[Salieri] Chainsaw Man - 05 (1080p) (HDR) [Dual Audio].mkv\n👤 31 💾 1.84 GB ⚙️ NyaaSi\nDubbed / Dual Audio",
    dubSub: "dual",
    spoken: [],
  },
  // My Hero Academia S1E01
  {
    title:
      "[Majasato]MyHeroAcademia_S1_Vol1[German+Japanese_Dual_Audio][EP_1-5][DVD]\n01_Izuku Midoriya-Origin.mkv\n👤 0 💾 746.16 MB ⚙️ TorrentGalaxy\nDubbed / Dual Audio / 🇩🇪",
    dubSub: "dual",
    spoken: ["German", "Japanese"],
  },
  // Breaking Bad S3E07
  {
    title:
      "Breaking Bad S03e01-13 [1080p Ita Eng Spa h265 10bit SubS][MirCrewRelease] 2ndREPACK byMe7alh\nBreaking.Bad.S03e07.Ita.Eng.Spa.1080p.h265.SubS-Me7alh.mkv\n👤 17 💾 931.62 MB ⚙️ TorrentGalaxy\n🇬🇧 / 🇮🇹 / 🇪🇸",
    dubSub: "dual",
    spoken: ["Italian", "English", "Spanish"],
  },
  {
    title:
      "Breaking Bad Saison 3 FRENCH - VOSTFR HDlight 1080p HDTV\nBreaking Bad - S03E07 [1080p] MULTi Bluray x264-PopHD.mkv\n👤 2 💾 1.19 GB ⚙️ Torrent9\nMulti Audio / 🇫🇷",
    dubSub: "dual",
    spoken: ["French"],
  },
  {
    title:
      "Breaking.Bad.1.2.3.4.5.Temporada.2008a2012.720p.Dublado\nBreaking.Bad.3.Temporada.2010.720p.Dub-FLIXFILMESONLINE.COM/7 - One Minute.mp4\n👤 2 💾 484.76 MB ⚙️ MagnetDL\n🇵🇹",
    dubSub: "dub",
    spoken: ["Portuguese"],
  },
  // Dune: Part Two
  {
    title:
      "Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-FLUX[TGx]\n👤 609 💾 29.26 GB ⚙️ TorrentGalaxy",
    filename: "Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-FLUX.mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "Дюна: Часть вторая / Dune: Part Two [2024 UHD BDRemux 2160p HDR10 Dolby Vision] 4x Dub (Bravo Records Georgia RHS Jaskier HDrezka) + 3x MVO + AVO (Юрий Сербин) + VO + Dub Ukr + Sub Rus Ukr Eng Multi 4 + Original Eng\n👤 463 💾 69.35 GB ⚙️ Rutracker\nMulti Audio / 🇬🇧 / 🇷🇺 / 🇺🇦",
    filename: "Dune.Part.Two.2024.2160p.UHD.BDREMUX.HDR.DV.HEVC-Нечипорук.mkv",
    dubSub: "dual",
    spoken: ["Ukrainian", "English"],
  },
  {
    title:
      "Дюна: Часть вторая / Dune: Part Two [2024 WEB-DL 2160p HDR10+ Dolby Vision] Dub (Bravo Records Georgia RHS Jaskier HDrezka) + MVO (LostFilm 5.1 TVShows Jaskier) + AVO (Сербин Яроцкий) + (Ukr) + Original (Eng) + Sub (Rus Eng Ukr)\n👤 425 💾 34.82 GB ⚙️ Rutracker\n🇬🇧 / 🇷🇺 / 🇺🇦",
    filename: "Dune.Part.Two.2024.2160p.WEB-DL.DV.HDR.H.265.DDP5.1.Atmos.Rus.Dub.5.1.Gavrilla.mkv",
    dubSub: "dual",
    spoken: ["Ukrainian", "English", "Russian"],
  },
  {
    title:
      "Dune.Part.Two.2024.MULTI.VFF.2160p.4KLight.DV.HDR10Plus.WEBRip.DDP.5.1.Atmos.x265-ESPER\n👤 58 💾 7.26 GB ⚙️ Torrent9\nMulti Audio / 🇫🇷",
    filename:
      "[ Torrent911.pm ] Dune.Part.Two.2024.MULTI.VFF.2160p.4KLight.DV.HDR10Plus.WEBRip.DDP.5.1.Atmos.x265-ESPER.mkv",
    dubSub: "dual",
    spoken: ["French"],
  },
  {
    title:
      "Dune.Part.Two.2024.2160p.BluRay.REMUX.DV.HDR.ENG.LATINO.DDP5.1.H265.MP4-BEN.THE.MEN\n👤 26 💾 61.26 GB ⚙️ TorrentGalaxy\n🇬🇧 / 🇲🇽",
    filename:
      "Dune.Part.Two.2024.2160p.BluRay.REMUX.DV.HDR.ENG.LATINO.DDP5.1.H265.MP4-BEN.THE.MEN.mp4",
    dubSub: "dual",
    spoken: ["English", "Spanish (Latin America)"],
  },
  {
    title:
      "Dune Parte Due (2024) iTA-ENG.Bluray.2160p.HEVC.HDR.x265.mkv\n👤 15 💾 23.41 GB ⚙️ ilCorSaRoNeRo\n🇬🇧 / 🇮🇹",
    dubSub: "dual",
    spoken: ["Italian", "English"],
  },
  {
    title:
      "Dune - Parte Due (2024) 2160p H265 HDR10 DV ITA TrueHD DA 7.1 ENG ITA AC3 5.1 Sub Ita Eng NUIta NUEng - Raffyone iDN_CreW\n👤 14 💾 11.52 GB ⚙️ ilCorSaRoNeRo\n🇬🇧 / 🇮🇹",
    filename:
      "Dune - Parte Due (2024) 2160p H265 HDR10 DV ITA TrueHD DA 7.1 ENG ITA AC3 5.1 Sub Ita Eng NUIta NUEng - Raffyone iDN_CreW.mkv",
    dubSub: "dual",
    spoken: ["Italian", "English"],
  },
  {
    title:
      "Dune- Part Two (2024) 2160p 4K UHD HDR10 DV Blu-ray REMUX Dual Audio [Hindi English] ESub ~ RemuxDoc.mkv\n👤 4 💾 62.34 GB ⚙️ 1337x\nDual Audio / 🇬🇧 / 🇮🇳",
    filename:
      "Dune- Part Two (2024) 2160p 4K UHD HDR10 DV Blu-ray REMUX Dual Audio [Hindi + English] ESub ~ RemuxDoc.mkv",
    dubSub: "dual",
    spoken: ["Hindi", "English"],
  },
  {
    title:
      "Dune Part Two (2024) 2160p UHD iT WEB-DL DV HDR Hindi 5.1 English DDPA.5.1x 265 MSub~FLUX - [ProTonMovies]\n👤 2 💾 30.01 GB ⚙️ 1337x\nMulti Subs / 🇬🇧 / 🇮🇳",
    filename:
      "Dune.Part.Two.2024.2160p.WEB-DL.DV.HDR.[Hindi.DDP5.1_English.DDPA5.1].H.265_(FLUX -Ionicboy).mkv",
    dubSub: "dual",
    spoken: ["Hindi", "English"],
  },
  {
    title: "Dune: Part Two 2024 2160p WEBRip\n👤 330 💾 7.4 GB ⚙️ YTS",
    filename: "Dune.Part.Two.2024.2160p.4K.WEB.x265.10bit.AAC5.1-[YTS.MX].mkv",
    dubSub: null,
    spoken: [],
  },
  // Words met on those lists that the first reading missed.
  {
    title:
      "[FrixySubs] Jujutsu Kaisen - S03E05 (52) [1080p CR WEB-DL H.264 AAC] [Napisy PL].mkv\n👤 2 💾 1.38 GB ⚙️ nekoBT\n🇵🇱",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Chainsaw Man (2022) S01 [1080p x265 10bit BD ENG AAC + SUBS]\nSeason 01/Chainsaw Man - S01E05 - GUN DEVIL.mkv\n👤 3 💾 616.95 MB ⚙️ TorrentGalaxy",
    dubSub: "dub",
    spoken: ["English"],
  },
  {
    title:
      "Во все тяжкие / Breaking Bad / Сезон: 3 / Серии: 1-13 из 13 [2010 WEB-DL 2160p 4k] MVO (LostFilm FoxCrime) + DVO (Кубик в Кубе) + AVO (Юрий Сербин) + Original + Sub (Rus Eng)\nBreaking.Bad.S03E07.One.Minute.REPACK.2160p.AMZN.WEB-DL.DTS-HD.MA.5.1.SDR.HEVC.mkv\n👤 42 💾 9.46 GB ⚙️ Rutracker\n🇬🇧 / 🇷🇺",
    dubSub: "dub",
    spoken: [],
  },
  {
    title:
      "듄 파트2 Dune Part Two 2024.1080p.KORSUB.WEBRip.H264.AAC\n👤 5 💾 3.58 GB ⚙️ TorrentGalaxy\n🇰🇷",
    filename: "듄 파트2 Dune Part Two,2024.1080p.KORSUB.WEBRip.H264.AAC.mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Chainsaw Man - S01E05 [1080p x264 AAC][English Subtitles]\n👤 0 💾 251.98 MB ⚙️ TorrentGalaxy",
    filename: "Chainsaw Man - S01E05 [1080p x264 AAC][English Subtitles].mp4",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Chainsaw Man S01 JAPANESE 1080p WEBRip AAC2 0 x264-MIXED\nchainsaw.man.s01e05.1080p.web.h264-senpai[eztv.re].mkv\n👤 15 💾 1.35 GB ⚙️ ThePirateBay",
    filename: "chainsaw.man.s01e05.1080p.web.h264-senpai[eztv.re].mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "[Trix] Chainsaw Man - Season 1 (COMPLETE) [Dual Audio] [Multi Subs] (BD 720p AV1) - VOSTFR\n[Trix] Chainsaw Man S01E05 (BD 720p AV1) [8DEA92B3].mkv\n👤 21 💾 209.99 MB ⚙️ NyaaSi\nDubbed / Multi Subs / Dual Audio / 🇫🇷",
    filename: "[Trix] Chainsaw Man S01E05 (BD 720p AV1) [8DEA92B3].mkv",
    dubSub: "dual",
    spoken: [],
  },
  // Rows a second reader found misread (8 Dec): subtitle lists, glued words, dubs named by language.
  {
    title:
      "[Erai-raws] Chainsaw Man - 05 [1080p][Multiple Subtitle] [ENG][POR-BR][SPA-LA][SPA][ARA][FRE][GER][ITA][RUS]\n👤 7 💾 1.36 GB ⚙️ NyaaSi\nMulti Subs / 🇬🇧 / 🇷🇺 / 🇮🇹 / 🇵🇹 / 🇪🇸 / 🇲🇽 / 🇫🇷 / 🇩🇪 / 🇸🇦",
    filename: "[Erai-raws] Chainsaw Man - 05 [1080p][Multiple Subtitle][B21B9133].mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Chainsaw Man (2022) S01 FULL [JP-Dub] [Multi-Sub] [1080p WebDL H.265 AAC] [.mkv] caaboh\n[S01 E05] Chainsaw Man Season 1 Episode 05 GUN DEVIL.mkv\n👤 1 💾 614.29 MB ⚙️ TorrentGalaxy\nDubbed / Multi Subs",
    filename: "[S01 E05] Chainsaw Man Season 1 Episode 05 GUN DEVIL.mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "[CameEsp] Chainsaw Man - 05 [1080p][ESP-LAT-ENG][mkv].mkv\n👤 2 💾 1.35 GB ⚙️ NyaaSi\n🇬🇧 / 🇪🇸 / 🇲🇽",
    filename: "[CameEsp] Chainsaw Man - 05 [1080p][ESP-LAT-ENG][mkv].mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "Chainsaw Man Saison 1 FRENCH 1080p HDTV\nChainsaw Man - S01E05 - Le démon-flingues x265-Amen.mkv\n👤 6 💾 340.09 MB ⚙️ Torrent9\n🇫🇷",
    filename: "Chainsaw Man - S01E05 - Le démon-flingues x265-Amen.mkv",
    dubSub: "dub",
    spoken: ["French"],
  },
  {
    title:
      "Chainsaw.Man.S01.COMPLETE.SPANiSH.1080p.CR.WEB-DL.x264-dem3nt3\nChainsaw.Man.S01E05.SPANiSH.1080p.CR.WEB-DL.x264-dem3nt3.mkv\n👤 4 💾 1.38 GB ⚙️ TorrentGalaxy\n🇪🇸",
    filename: "Chainsaw.Man.S01E05.SPANiSH.1080p.CR.WEB-DL.x264-dem3nt3.mkv",
    dubSub: "dub",
    spoken: ["Spanish"],
  },
  {
    title:
      "[qiko] Chainsaw Man (WEB 1080p HEVC x265 10 bit) [EAC-3 2.0]\nSeason 01/Chainsaw Man (2022) - S01E05 - 005 - GUN DEVIL [HDTV-1080p][10bit][x265][EAC3 2.0][JA]-qiko.mkv\n👤 0 💾 680.7 MB ⚙️ NyaaSi",
    filename:
      "Chainsaw Man (2022) - S01E05 - 005 - GUN DEVIL [HDTV-1080p][10bit][x265][EAC3 2.0][JA]-qiko.mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "Chainsaw Man (2022) [S01-E05] [JP] [1080p] [H264] [MP4] Crunchyroll Anime\n👤 0 💾 1.35 GB ⚙️ TorrentGalaxy",
    filename: "[S01 E05] Chainsaw Man Season 1 Episode 05 GUN DEVIL.mp4",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "[zza] Boku no Hero Academia V2 (S1-S4) [1080p.x265][multisubs:eng fre por spa][Vostfr]\nBoku no Hero Academia - S01/[zza] Boku no Hero Academia - S01 - 01 [1080p.x265].mkv\n👤 2 💾 270.43 MB ⚙️ NyaaSi\nMulti Subs / 🇬🇧 / 🇵🇹 / 🇪🇸 / 🇫🇷",
    filename: "[zza] Boku no Hero Academia - S01 - 01 [1080p.x265].mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "[Rikudou] Boku no Hero Academia Season 1 [PT-BR+ENG+SPA] 1080p BD\nBoku no Hero Academia - 01.mkv\n👤 0 💾 1.16 GB ⚙️ NyaaSi\n🇬🇧 / 🇵🇹 / 🇪🇸",
    filename: "Boku no Hero Academia - 01.mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "[PuyaSubs!] Boku no Hero Academia S1 [Batch][1080p]\n[PuyaSubs!] Boku no Hero Academia - 01 [1080p][E004EAAE].mkv\n👤 0 💾 559.24 MB ⚙️ NyaaSi\n🇪🇸",
    filename: "[PuyaSubs!] Boku no Hero Academia - 01 [1080p][E004EAAE].mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "My Hero Academia Stagione 01 (2016) 1080p.H265.Flac.Ita.Jap.Sub.Ita.Eng.v2 [17.5GB] [stress]\nMy Hero Academia - 1x01 - Midoriya Izuku le origini - v2 by stress & sacchan.mkv\n👤 6 💾 1.35 GB ⚙️ ilCorSaRoNeRo\n🇬🇧 / 🇮🇹",
    filename: "My Hero Academia - 1x01 - Midoriya Izuku le origini - v2 by stress & sacchan.mkv",
    dubSub: "dual",
    spoken: ["Italian", "Japanese"],
  },
  {
    title:
      "My Hero Academia Season 1 Complete (EngDub) 720p Download\n[DigiMaza] My Hero Academia Ep.01.mkv\n👤 11 💾 193.9 MB ⚙️ ThePirateBay",
    filename: "[DigiMaza] My Hero Academia Ep.01.mkv",
    dubSub: "dub",
    spoken: ["English"],
  },
  {
    title:
      "My Hero Academia Integrale TRUEFRENCH HDTV 1080p 2016-2025\nMy.Hero.Academia.S01.FRENCH.1080p.WEBRip.CR.x265.10bits.AAC-Amen/My Hero Academia - S01E01 - Izuku Midoriya  Les origines x265-Amen.mkv\n👤 3 💾 350.55 MB ⚙️ Torrent9\n🇫🇷",
    filename: "My Hero Academia - S01E01 - Izuku Midoriya  Les origines x265-Amen.mkv",
    dubSub: "dub",
    spoken: ["French"],
  },
  {
    title:
      "Моя геройская академия / Boku no Hero Academia / My Hero Academia (ТВ-1) [TV] [13 из 13] [RUS(ext) JAP+Sub] [2016 BDRip] [720p]\n[W] Boku no Hero Academia 01 [BDrip 1280x720 x264 Vorbis].mkv\n👤 9 💾 813.29 MB ⚙️ Rutracker\n🇷🇺 / 🇹🇷",
    filename: "[W] Boku no Hero Academia 01 [BDrip 1280x720 x264 Vorbis].mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title:
      "Jujutsu Kaisen S03E05 2026 1080p Viu WEB-DL H 264 AAC-ADWeb\n👤 4 💾 340.99 MB ⚙️ ThePirateBay\n🇨🇳",
    filename: "Jujutsu Kaisen S03E05 2026 1080p Viu WEB-DL H 264 AAC-ADWeb.mkv",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "Dune.Part.Two.2024.PLSUB.HDR.2160p.WEB.DL.AC3-ChrisVPS.mkv\n👤 1 💾 23.71 GB ⚙️ BestTorrents\n🇬🇧 / 🇵🇱",
    filename: "Dune.Part.Two.2024.PLSUB.HDR.2160p.WEB.DL.AC3-ChrisVPS.mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Dune Part Two (2024) [3D.1080p.HOU.BDRip.AC3TrueHD.Atmos.x264] [Dubbing & Lektor & Napisy PL] by d666.mkv\n👤 2 💾 45.23 GB ⚙️ BestTorrents\n🇬🇧 / 🇵🇱",
    filename:
      "Diuna 2 - Dune Part Two (2024) [3D.1080p.HOU.BDRip.AC3TrueHD.Atmos.x264] [Dubbing & Lektor & Napisy PL] by d666.mkv",
    dubSub: "dub",
    spoken: ["Polish"],
  },
  {
    title:
      "Dune.Part.Two.2024.FRENCH.FANSUB.1080p.WEBRip.x265.10bit.AAC-NBDY.mkv\n👤 1 💾 2.47 GB ⚙️ ThePirateBay\n🇫🇷",
    filename: "Dune.Part.Two.2024.FRENCH.FANSUB.1080p.WEBRip.x265.10bit.AAC-NBDY.mkv",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Breaking Bad PT-BR Legendado 720p\n3 Temporada/Breaking Bad S3 E7.avi\n👤 0 💾 349.69 MB ⚙️ MagnetDL\n🇵🇹",
    filename: "Breaking Bad S3 E7.avi",
    dubSub: "sub",
    spoken: [],
  },
  {
    title: "Breaking Bad.S03E07.Subtitulado.Esp.SC.avi\n👤 0 💾 272.23 MB ⚙️ ThePirateBay\n🇪🇸",
    dubSub: "sub",
    spoken: [],
  },
  {
    title:
      "Breaking Bad (Complete Series 1-5 / PS3 Ready / No Subs)\ns3/Breaking.Bad.S03E07.mp4\n👤 0 💾 118.55 MB ⚙️ MagnetDL",
    filename: "Breaking.Bad.S03E07.mp4",
    dubSub: null,
    spoken: [],
  },
  {
    title:
      "Во все тяжкие / Breaking Bad [S03] (2010) BDRip-HEVC 1080p | D P P2\n07. Одна минута.mkv\n👤 16 💾 1.78 GB ⚙️ Rutor\n🇬🇧 / 🇷🇺",
    filename: "07. Одна минута.mkv",
    dubSub: "dub",
    spoken: ["English", "Russian"],
  },
];

// Not from a list: what the words themselves mean.
const WRITTEN: Row[] = [
  {
    // Two tracks of subtitles, not of sound.
    title: "Jujutsu Kaisen S03E05 1080p Dual Subs ENG JPN\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: [],
  },
  {
    title: "Jujutsu Kaisen S03E05 1080p [Dual-Sub]\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: [],
  },
  {
    // A show's name is no language: only what follows the episode or the year is read.
    title:
      "DAN DA DAN S01E05 1080p NF WEB-DL AAC2.0 H.264 (Multi-Subs)\n👤 9 💾 1 GB ⚙️ NyaaSi\nMulti Subs",
    filename: "DAN.DA.DAN.S01E05.1080p.NF.WEB-DL.JPN.AAC2.0.H.264.MSubs-ToonsHub.mkv",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    // A real row (jjk#115): its long name is cut off inside a bracket, after "Episodes".
    title:
      "[Anime Time] Jujutsu Kaisen (Episodes 3 4 5 12) [BD] [Dual Audio…\nJujutsu Kaisen - S03E05 - Passion.mkv\n👤 16 💾 691.94 MB ⚙️ TorrentGalaxy\nDubbed / Dual Audio",
    filename: "Jujutsu Kaisen - S03E05 - Passion.mkv",
    dubSub: "dual",
    spoken: [],
  },
  {
    // A real row (mha#82): a list of subtitles ends with its bracket; "[Dublado]" is the next one.
    title:
      "[IceBlue] Boku no Hero Academia 01 - (Season 1) [Multi-Dub][Multi-Sub][Dublado] 1080p BD\n👤 0 💾 1.11 GB ⚙️ NyaaSi\nDubbed / Multi Audio / Multi Subs / 🇵🇹",
    filename: "Boku no Hero Academia S1 - 01.mkv",
    dubSub: "dual",
    spoken: ["Portuguese"],
  },
  {
    // A real row (bb#89): French subtitles and French sound, "VOSTFR+FRENCH".
    title:
      "Breaking Bad (Integrale) VOSTFR + FRENCH 720p HDTV\nBreaking.Bad.S03.MULTi.VOSTFR+FRENCH.720p.BluRay.x264.mHD-GHoST/Breaking.Bad.S03E07.MULTi.VOSTFR+FRENCH.720p.BluRay.x264.mHD-GHoST.mkv\n👤 4 💾 673.47 MB ⚙️ Torrent9\nMulti Audio / 🇫🇷",
    filename: "Breaking.Bad.S03E07.MULTi.VOSTFR+FRENCH.720p.BluRay.x264.mHD-GHoST.mkv",
    dubSub: "dual",
    spoken: ["French"],
  },
  {
    // Torrentio says "Multi Subs" where the name it shows was cut short before it did.
    title:
      "Show S01E05 1080p WEB Dual Audio [Mul…\n👤 9 💾 1 GB ⚙️ NyaaSi\nDual Audio / Multi Subs / 🇬🇧",
    dubSub: "dual",
    spoken: [],
  },
  {
    // Three languages beside a word of sound are spoken, not subtitles.
    title: "Show S01E05 1080p [ENG-SPA-POR] Dubbed\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: "dual",
    spoken: ["English", "Spanish", "Portuguese"],
  },
  {
    title: "Show - 05 [1080p]\n👤 9 💾 1 GB ⚙️ NyaaSi",
    filename: "Show_-_05_[1080p]_[Dual_Audio].mkv",
    dubSub: "dual",
    spoken: [],
  },
  {
    // A real row (bb#61): the Mexican flag says Spanish, which "Lat" has named more closely.
    title: "Breaking.Bad.S03E07.2010.1080P-Dual-Lat\n👤 9 💾 1 GB ⚙️ Cinecalidad\nDual Audio / 🇲🇽",
    dubSub: "dual",
    spoken: ["Spanish (Latin America)"],
  },
  {
    // A group before the name is no end of it: "Italian" here is the film's own name.
    title: "[1080p] The Italian Job (2003) BluRay\n👤 9 💾 1 GB ⚙️ YTS",
    dubSub: null,
    spoken: [],
  },
  {
    // A name can come after a resolution: "Man" is a word there, not Mandarin.
    title:
      "05-1080P-.MKV.Chainsaw Man S01E01-05 WEB-DL 1080p DUAL 2.0\n👤 9 💾 1 GB ⚙️ TheRARBG\nDubbed / Dual Audio",
    dubSub: "dual",
    spoken: [],
  },
  {
    title: "[Group] Dan Da Dan S01 - 05 [1080p] Fin\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: null,
    spoken: [],
  },
  {
    title: "[Group] A Show - 05 [1080p] MAN DUB\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: "dub",
    spoken: ["Chinese"],
  },
  {
    title: "[Erai-raws] Chi - Chikyuu no Undou ni Tsuite - 05 [1080p][JPN]\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title: "[Group] Dual! Parallel Trouble Adventure - 05 [480p]\n👤 9 💾 300 MB ⚙️ NyaaSi",
    dubSub: null,
    spoken: [],
  },
  {
    // A Japanese dub is the original sound of an anime.
    title: "[Group] A Show - 05 (JAP DUB) (ENG SUB) [1080p]\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: ["Japanese"],
  },
  {
    title: "[Group] A Show - 05 [RAW] [No Subs] [1080p]\n👤 9 💾 1 GB ⚙️ NyaaSi",
    dubSub: null,
    spoken: [],
  },
  {
    title: "A.Show.S01E05.1080p.WEB-DL.AAC.softsubs.eng\n👤 9 💾 1 GB ⚙️ ThePirateBay",
    dubSub: "sub",
    spoken: [],
  },
  {
    title: "A Show S01E05 1080p [Subs: ENG | ITA]\n👤 9 💾 1 GB ⚙️ ThePirateBay",
    dubSub: "sub",
    spoken: [],
  },
  {
    // Two languages are spoken, so three flags cannot all be sound.
    title:
      "[Group] A Show - 05 [1080p][Dual Audio]\n👤 4 💾 700 MB ⚙️ NyaaSi\nDual Audio / 🇬🇧 / 🇫🇷 / 🇩🇪",
    dubSub: "dual",
    spoken: [],
  },
  {
    title:
      "[Group] A Show - 05 [1080p][Dual Audio]\n👤 4 💾 700 MB ⚙️ NyaaSi\nDual Audio / 🇬🇧 / 🇫🇷",
    dubSub: "dual",
    spoken: ["English", "French"],
  },
  {
    title: "[Group] A Show - 05 (1080p) [Dual Subs]\n👤 4 💾 700 MB ⚙️ NyaaSi",
    dubSub: "sub",
    spoken: [],
  },
];

for (const row of [...ROWS, ...WRITTEN]) {
  test(`what a source says of its sound: ${row.title.split("\n")[0].slice(0, 90)}`, () => {
    const stream = torrentio(row.title, row.filename);
    assert.equal(stream.dubSub, row.dubSub);
    assert.deepEqual(stream.soundLanguages, row.spoken);
  });
}

const read = (stream: Record<string, unknown>) => {
  const { dubSub, soundLanguages } = parseSound(stream as Parameters<typeof parseSound>[0]);
  return { dubSub, soundLanguages };
};

test("other addons' names, descriptions and file names are read too", () => {
  assert.deepEqual(
    read({ name: "Addon\n1080p", description: "Show.S01E05.1080p.ITA.ENG.WEB-DL.mkv" }),
    { dubSub: "dual", soundLanguages: ["Italian", "English"] },
  );
  assert.deepEqual(read({ name: "Show S01E05 1080p Dual Audio", description: "🇬🇧" }), {
    dubSub: "dual",
    soundLanguages: ["English"],
  });
  assert.deepEqual(
    read({
      name: "Addon",
      title: "Show S01 1080p",
      behaviorHints: { fileName: "Show.S01E05.1080p.GERMAN.WEB.mkv" },
    }),
    { dubSub: "dub", soundLanguages: ["German"] },
  );
});

test("words of dubbing and subtitles in other tongues and shapes", () => {
  const of = (title: string) => read({ name: "Addon", title });
  assert.deepEqual(of("Show S01E05 1080p Dublado"), {
    dubSub: "dub",
    soundLanguages: ["Portuguese"],
  });
  assert.deepEqual(of("Show 1x05 1080p Doblado"), { dubSub: "dub", soundLanguages: ["Spanish"] });
  assert.deepEqual(of("Show S01E05 1080p WEB-DL JPN MSubs"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  assert.deepEqual(of("[Erai-raws] Show - 05 [1080p][Multiple Subtitle][ENG][POR-BR][SPA-LA]"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  // Two languages are no list of three: only the word before their brackets says what they are.
  assert.deepEqual(of("[Erai-raws] Show - 05 [1080p][Multiple Subtitle] [ENG][POR-BR]"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  assert.deepEqual(of("Show - 05 [1080p] (Multi-Subs) (ENG, SPA)"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  // "ESub" names its own language, English: what comes before it is the sound.
  assert.deepEqual(of("Show S01E05 1080p Hindi ESub"), {
    dubSub: "dub",
    soundLanguages: ["Hindi"],
  });
  assert.deepEqual(of("Show S01E05 1080p WEB-DL Sub ENG SPA ITA"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  // "Dual" takes the words "Multi" takes after it, joined on too.
  assert.deepEqual(of("A.Show.S01E05.1080p.WEB.DualLanguages-GRP"), {
    dubSub: "dual",
    soundLanguages: [],
  });
});

test("a dub's own word names its language where no other is named", () => {
  const of = (title: string) => read({ name: "Addon", title });
  const dub = (...soundLanguages: string[]) => ({ dubSub: "dub", soundLanguages });
  assert.deepEqual(of("A Show - 05 [1080p] Doblado"), dub("Spanish"));
  assert.deepEqual(of("A Show - 05 [1080p] Lektor PL"), dub("Polish"));
  assert.deepEqual(of("A.Show.S01E05.1080p.WEB-DL.LEKTOR-GRP"), dub("Polish"));
  assert.deepEqual(of("[Doblado] A Show - 05 [1080p]"), dub("Spanish"));
  // The language beside it is the one: a Latino dub is not Spanish and Latino.
  assert.deepEqual(of("Show 1x05 1080p Doblado Latino"), dub("Spanish (Latin America)"));
  assert.deepEqual(of("Show 1x05 1080p Doblado Castellano"), dub("Spanish"));
  assert.deepEqual(of("A Show - 05 [1080p] Lektor ENG"), dub("English"));
  // A voice-over's letters say no language, and a show's own name is not read.
  assert.deepEqual(of("A Show - 05 [1080p] MVO"), dub());
  assert.deepEqual(of("El Doblado - 05 [1080p] Dubbed"), dub());
  // Only the whole word, as it counts for a dub.
  assert.deepEqual(of("A Show - 05 - Lektorium [1080p] Dubbed"), dub());
  assert.deepEqual(of("A Show - 05 - Redoblado [1080p] Dubbed"), dub());
  // And not after "No", as "No Dub" is no dub.
  for (const none of ["No Lektor", "No Doblado", "No-Lektor", "No.Doblado"]) {
    assert.deepEqual(of(`A Show - 05 [1080p] ${none}`), { dubSub: null, soundLanguages: [] }, none);
  }
  assert.deepEqual(of("A Show - 05 [1080p] No Lektor [Dubbed]"), dub());
  assert.deepEqual(of("A Show - 05 - Inferno Lektor [1080p]"), dub("Polish"), "no 'No'");
  // An add-on's list of audio can hold the word as well.
  assert.deepEqual(
    of("A Show - 05 [1080p]\n🎧 Audio: Lektor | 📄 Subtitles: English"),
    dub("Polish"),
  );
});

test("a dub's own word names its language beside Japanese, an anime's own sound", () => {
  const of = (title: string) => read({ name: "Addon", title });
  assert.deepEqual(of("A Show - 05 [JPN] Doblado [1080p]"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "Spanish"],
  });
  assert.deepEqual(of("A Show - 05 [1080p] Japanese + Lektor"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "Polish"],
  });
  // Beside any other language the word adds none.
  assert.deepEqual(of("A Show - 05 [JPN][ENG] Lektor [1080p]"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
});

test("beside a dub's own word, the add-on's flags only say which kind of its language", () => {
  const of = (line: string) =>
    read({
      name: "Torrentio\n1080p",
      title: `A Show S01E05 1080p Doblado\n👤 4 💾 700 MB\n${line}`,
    });
  const dub = (...soundLanguages: string[]) => ({ dubSub: "dub", soundLanguages });
  assert.deepEqual(of("Dubbed / 🇲🇽"), dub("Spanish (Latin America)"));
  assert.deepEqual(of("Dubbed / Multi Subs / 🇲🇽"), dub("Spanish (Latin America)"));
  // Two flags of its language come in the add-on's order.
  assert.deepEqual(of("Dubbed / 🇪🇸 / 🇲🇽"), dub("Spanish", "Spanish (Latin America)"));
  assert.deepEqual(of("Dubbed / 🇲🇽 / 🇪🇸"), dub("Spanish (Latin America)", "Spanish"));
  // A flag of another language is not the dub's.
  assert.deepEqual(of("Dubbed / 🇬🇧"), dub("Spanish"));
  assert.deepEqual(of("Dubbed / 🇧🇷"), dub("Spanish"));
  assert.deepEqual(of("Dubbed / 🇬🇧 / 🇲🇽"), dub("Spanish (Latin America)"));
  // Flags that are held back stay so.
  assert.deepEqual(of("Dubbed / Multi Subs / 🇬🇧 / 🇲🇽"), dub("Spanish"));
  // A real row, listed for Dune: Part Two.
  assert.deepEqual(
    read({
      name: "Torrentio\n720p",
      title:
        "Dune Part Two 2024 [720p.WEB-DL.XviD.AC3-azjatycki] [Lektor PL]\n👤 0 💾 3.72 GB ⚙️ BestTorrents\n🇬🇧 / 🇵🇱",
    }),
    dub("Polish"),
  );
});

test("a flag of no known language adds nothing", () => {
  assert.deepEqual(read({ name: "Addon", title: "Show S01E05 DUBBED 1080p\n🇦🇶 / 🇬🇧" }), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
});

const FORTUNA =
  "Магическая битва / Jujutsu Kaisen [S03] (2026) WEB-DL 1080p от FortunaTV | D | Force Media\n[FortunaTV] Jujutsu Kaisen S3 - 05 (WEB-DL 1920x1080 x264 AAC Rus + Jap).mkv\n👤 22 💾 1.4 GB ⚙️ Rutracker\n🇷🇺";

test("what ranks and filters a source is read as before", () => {
  assert.deepEqual(torrentio(FORTUNA).audioLanguages, ["Multi", "Russian", "Japanese", "English"]);
});

test("the mark of an anime source is what the source says", () => {
  const russian = torrentio(FORTUNA);
  assert.equal(sourceDubSub(russian, true), "dual");
  const plain = torrentio("Jujutsu Kaisen - 52 UHDRip 2160p x265\n👤 31 💾 1.36 GB ⚙️ NyaaSi");
  assert.equal(sourceDubSub(plain, true), null, "a size is no language");
});

// An anime opened from Cinemeta or TMDB has a tt… id and Kitsu ids for its streams: the pipeline
// reads its sources, and the page's views are told it is no anime.
test("a source that was read shows its mark and flags whatever its page is taken for", () => {
  const stats = "\n👤 12 💾 1.4 GB ⚙️ NyaaSi";
  const rows: Array<[title: string, mark: string | null, flags: string[]]> = [
    [`Chainsaw Man S01E05 1080p${stats}\nMulti Subs / 🇬🇧 / 🇮🇹 / 🇪🇸`, "sub", []],
    [`Chainsaw.Man.S01E05.1080p.WEB.H264-GRP${stats}`, null, []],
    [
      `Chainsaw Man S01E05 1080p Dual Audio${stats}\nDual Audio / 🇬🇧 / 🇯🇵`,
      "dual",
      ["English", "Japanese"],
    ],
  ];
  for (const [title, mark, flags] of rows) {
    const stream = torrentio(title);
    for (const isAnime of [false, true]) {
      assert.equal(sourceDubSub(stream, isAnime), mark, `${title.split("\n")[0]} ${isAnime}`);
    }
    assert.deepEqual(soundOf(stream), flags, title.split("\n")[0]);
  }
});

test("a film or a series is never read: no mark, and the flags of the languages it came with", () => {
  const film = parseStream({
    name: "Torrentio\n1080p",
    title: "A.Film.2020.1080p.BluRay.DUAL.ENG.JPN-GRP\n👤 12 💾 8.4 GB ⚙️ 1337x",
  } as Parameters<typeof parseStream>[0]);
  assert.equal(film.dubSub, undefined);
  assert.equal(sourceDubSub(film, false), null);
  assert.deepEqual(soundOf(film), film.audioLanguages);
  assert.ok(film.audioLanguages.includes("Japanese"));
});

test("a source that was never read falls back on its languages, by their whole names", () => {
  const of = (audioLanguages: string[]) => sourceDubSub({ audioLanguages }, true);
  assert.equal(of(["English", "Japanese"]), "dual");
  assert.equal(of(["English"]), "dub");
  assert.equal(of(["Japanese"]), "sub");
  assert.equal(of(["French"]), null, "French is not English for the letters in it");
  assert.equal(of(["Multi", "Russian", "Japanese"]), "sub");
  assert.equal(streamDubSub(["French"], true), null);
  assert.equal(streamDubSub(["eng", "jpn"], true), "dual");
});

const sound = (title: string, filename?: string) => {
  const { dubSub, soundLanguages } = parseSound({
    name: "Torrentio\n1080p",
    title,
    behaviorHints: filename ? { filename } : undefined,
  } as Parameters<typeof parseSound>[0]);
  return { dubSub, soundLanguages };
};
const STATS = "\n👤 4 💾 700 MB ⚙️ NyaaSi";

test("a bare episode number ends the show's name too", () => {
  assert.deepEqual(sound(`[Group] A Show 05 Dual Audio 1080p${STATS}`), {
    dubSub: "dual",
    soundLanguages: [],
  });
  assert.deepEqual(sound(`A Show Ep05 English Dub 1080p${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  assert.deepEqual(sound(`A Show #05 ITA JPN${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["Italian", "Japanese"],
  });
  assert.deepEqual(sound(`[Group] A Show - 5 ITA${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Italian"],
  });
  assert.deepEqual(sound(`[Group] A Show 4K ITA JPN${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["Italian", "Japanese"],
  });
  // A number inside the show's name is no episode: "5.1" and "x264" are not either.
  assert.deepEqual(sound(`[Group] Kaiju No 8 5.1 x264${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(sound(`[Group] A Show Part 1.5 Polish Edition - 05 [1080p]${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(sound(`[Group] A Show Seasons 1-3 Dual Audio${STATS}`), {
    dubSub: "dual",
    soundLanguages: [],
  });
});

test("torrentio's own words of sound count where the names say none", () => {
  assert.deepEqual(sound(`A Show Dual Audio${STATS}\nDual Audio / 🇬🇧 / 🇯🇵`), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  assert.deepEqual(sound(`A Show${STATS}\nDubbed / Multi Audio / 🇬🇧 / 🇯🇵`), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  assert.deepEqual(sound(`A Show${STATS}\nDubbed / 🇬🇧`), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  // Torrentio says "Dubbed" for a Japanese dub too: the name's own words win.
  assert.deepEqual(sound(`A Show S01 [JP-Dub] 1080p${STATS}\nDubbed / 🇬🇧`), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
});

test("a bracket of the show's name is no sound", () => {
  assert.deepEqual(
    sound(
      `[SubsPlease] Tokidoki Bosotto Russia-go de Dereru Tonari no Alya-san (Alya Sometimes Hides Her Feelings in Russian) - 05 (1080p)${STATS}`,
    ),
    { dubSub: "sub", soundLanguages: [] },
  );
  assert.deepEqual(sound(`A Show (Polish Edition) S01E05 1080p${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  // Brackets of sound before the episode still count.
  assert.deepEqual(sound(`[Group] A Show [Dual Audio] - 05 [1080p]${STATS}`), {
    dubSub: "dual",
    soundLanguages: [],
  });
  assert.deepEqual(sound(`[Group] A Show (ITA) - 05 [1080p]${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Italian"],
  });
  // A real row (mha#96): a sound inside the file, before the year.
  assert.deepEqual(
    sound(`My Hero Academia (ТВ-1) [TV] [13 из 13] [RUS(int)] [2016 HDTVRip] [720p]${STATS}`),
    { dubSub: "dub", soundLanguages: ["Russian"] },
  );
});

test("a line of a title or a file under a picture is read from its episode on", () => {
  const of = (description: string) => {
    const { dubSub, soundLanguages } = parseSound({
      name: "Addon",
      description,
    } as Parameters<typeof parseSound>[0]);
    return { dubSub, soundLanguages };
  };
  assert.deepEqual(of("🎬 The Polish Spy S01E05 1080p"), { dubSub: null, soundLanguages: [] });
  assert.deepEqual(of("📄 The.Polish.Spy.S01E05.1080p.WEB-DL.mkv"), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(of("📄 A.Show.S01E05.1080p.ITA.ENG.WEB-DL.mkv"), {
    dubSub: "dual",
    soundLanguages: ["Italian", "English"],
  });
});

test("dual subtitles are subtitles", () => {
  for (const words of ["Dual Subtitles", "Dual-Subbed", "CHS&ENG Dual-Subtitle"]) {
    assert.deepEqual(sound(`A Show S01E05 1080p ${words}${STATS}`), {
      dubSub: "sub",
      soundLanguages: [],
    });
  }
});

test("subtitles in many languages are subtitles", () => {
  const of = (words: string) => sound(`A Show S01E05 1080p ${words}${STATS}`);
  for (const words of [
    "[Multi-Language Subs]",
    "[Dual Language Subs]",
    "Multi-Lang.Subs",
    "Multi Languages-Subbed",
    "Multi-Language Subtitles",
    // Before the label of a list, and after a list, which ends at these words.
    "Multi-Language Subs: ENG, GER",
    "Subs: ENG, Dual Language Subs",
    // With their languages after them, or the one before them.
    "Multi-Language Subs (ENG, GER)",
    "[Dual Language Subs ENG+JPN]",
    "Multi-Languages.Subs.ENG.GER-GRP",
    "Subs: ENG Multi-Language Subs GER",
    "ENG Dual Language Subs",
  ]) {
    assert.deepEqual(of(words), { dubSub: "sub", soundLanguages: [] }, words);
  }
  // A language before "Multi" is the sound, as it is before "Multi-Subs".
  for (const words of ["English Multi-Language Subs (GER, FRE)", "English Multi-Language Subs"]) {
    assert.deepEqual(of(words), { dubSub: "dub", soundLanguages: ["English"] }, words);
  }
  // A dub beside them is the only sound.
  assert.deepEqual(of("[Multi-Language Subs][ENG Dub]"), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  // They are the sound with a word of sound, another word or a sign before the subtitles, and
  // where "Subs" is joined on, which is no word of subtitles.
  for (const words of [
    "Dual Audio Subs",
    "Multi Dub Subs",
    "Multi-Language ESubs",
    "Dual Language, Subs",
    "[Multi-Language] [Subs]",
    "[Multi-Language] [Subs ENG]",
    "Multi-LangSubs",
  ]) {
    assert.deepEqual(of(words), { dubSub: "dual", soundLanguages: [] }, words);
  }
  // Subtitles and a dub side by side are both tracks.
  for (const words of [
    "Dual Language Sub/Dub",
    "Dual-Language Sub & Dub",
    "Multi-Language Subbed & Dubbed",
    "Dual Sub/Dub",
  ]) {
    assert.deepEqual(of(words), { dubSub: "dual", soundLanguages: [] }, words);
  }
});

test("short codes that are words count only in capitals or beside another language", () => {
  assert.deepEqual(sound(`A Show S01E05 Por Favor 1080p${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(sound(`A Show S01E05 Fra Martino 1080p${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(sound(`A Show S01E05 1080p POR${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Portuguese"],
  });
  // FIN closes a season, MAN and HUN are groups: alone they are no language.
  assert.deepEqual(sound(`[Group] A Show - 12 FIN [1080p]${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(sound(`A Show S01E05 1080p WEB x264-MAN${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  assert.deepEqual(sound(`A Show S01E05 1080p HUN${STATS}`), { dubSub: null, soundLanguages: [] });
  assert.deepEqual(sound(`A Show S01E05 1080p HUN ENG${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["Hungarian", "English"],
  });
  assert.deepEqual(sound(`A Show S01E05 1080p HUN+ENG${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["Hungarian", "English"],
  });
  assert.deepEqual(sound(`A Show S01E05 1080p ENG HUN${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["English", "Hungarian"],
  });
  assert.deepEqual(sound(`A Show S01E05 1080p HUN DUB${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Hungarian"],
  });
});

test("a release that says it has no subtitles or no dub", () => {
  assert.deepEqual(sound(`[Group] A Show - 05 [JPN][NoSubs]${STATS}`), {
    dubSub: null,
    soundLanguages: ["Japanese"],
  });
  assert.deepEqual(sound(`[Group] A Show - 05 [JPN] [RAW]${STATS}`), {
    dubSub: null,
    soundLanguages: ["Japanese"],
  });
  assert.deepEqual(sound(`A Show - 05 No Dub JPN 1080p${STATS}`), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  // "No Subs" says nothing of the language after it: "ENG" is the sound.
  assert.deepEqual(sound(`A Show S01E05 1080p No Subs ENG${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
});

test("a group of subtitles marks its release from the file's line too", () => {
  const pack = (group: string) => `A Show S01 [1080p]\n${group} A Show - 05 (1080p).mkv${STATS}`;
  assert.deepEqual(sound(pack("[SubsPlease]")), { dubSub: "sub", soundLanguages: [] });
  assert.deepEqual(sound(pack("[Judas]")), { dubSub: null, soundLanguages: [] });
});

test("brackets of languages side by side are one list", () => {
  const apart = sound(`[Group] A Show - 05 [1080p][ESP][LAT][ENG]${STATS}`);
  assert.deepEqual(apart, sound(`[Group] A Show - 05 [1080p][ESP-LAT-ENG]${STATS}`));
  assert.deepEqual(apart, { dubSub: null, soundLanguages: [] });
  assert.deepEqual(sound(`[Group] A Show - 05 [1080p][ENG][POR-BR][SPA-LA]${STATS}`), {
    dubSub: null,
    soundLanguages: [],
  });
  // With a word of sound they are the sound.
  assert.deepEqual(sound(`[Group] A Show - 05 [ITA-ENG-SPA] Dual Audio${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["Italian", "English", "Spanish"],
  });
});

test("a subtitle word stops at its bracket", () => {
  assert.deepEqual(sound(`[Group] A Show - 05 [ENG-SUB] [JAP-DUB] [1080p]${STATS}`), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
});

test("french words of a dub", () => {
  for (const word of ["TRUEFRENCH", "VF"]) {
    assert.deepEqual(sound(`A Show S01E05 ${word} 1080p${STATS}`), {
      dubSub: "dub",
      soundLanguages: ["French"],
    });
  }
});

test("each name of a file's path is read on its own", () => {
  assert.deepEqual(
    sound(
      `DAN DA DAN Season 1 1080p${"\n"}DAN.DA.DAN.S01.1080p.NF.WEB-DL-ToonsHub/DAN DA DAN - S01E05.mkv${STATS}`,
    ),
    { dubSub: null, soundLanguages: [] },
  );
});

test("the trackers' letters of sound", () => {
  for (const letters of ["A", "L", "P1", "D P A"]) {
    assert.equal(
      sound(`A Show [S03] (2026) WEB-DL 1080p | ${letters} | Force Media${STATS}`).dubSub,
      "dub",
      letters,
    );
  }
});

test("a dub's flags count up to three", () => {
  assert.deepEqual(sound(`A Show S01E05 DUBBED 1080p${STATS}\n🇬🇧 / 🇪🇸 / 🇮🇹`).soundLanguages, [
    "English",
    "Spanish",
    "Italian",
  ]);
  assert.deepEqual(
    sound(`A Show S01E05 DUBBED 1080p${STATS}\n🇬🇧 / 🇪🇸 / 🇮🇹 / 🇫🇷`).soundLanguages,
    [],
  );
});

// Subtitles in many languages name none of them, so one flag beside them is not a subtitle's.
test("one flag beside a dub is its language when the subtitles are only said to be many", () => {
  const german = { dubSub: "dub", soundLanguages: ["German"] };
  const unnamed = { dubSub: "dub", soundLanguages: [] };
  const line = "\nDubbed / Multi Subs / 🇩🇪";
  assert.deepEqual(sound(`A Show - 05 [1080p]${STATS}${line}`), german);
  assert.deepEqual(sound(`A Show - 05 [1080p][Dubbed][Multi-Subs]${STATS}${line}`), german);
  for (const many of [
    "MSubs",
    "MultiSubs",
    "Multi.Subs",
    "Multi-Subs",
    "Multiple.Subtitle",
    "Multi-Language.Subs",
    "Multiple.Languages.Subtitle",
  ]) {
    assert.deepEqual(sound(`A.Show.S01E05.DUBBED.1080p.WEB.${many}-GRP${STATS}${line}`), german);
  }
  // A group's name that starts like a language is no language of the subtitles.
  assert.deepEqual(
    sound(`A.Show.S01E05.DUBBED.1080p.BluRay.Multi-Subs-FraMeSToR${STATS}${line}`),
    german,
  );
  // More flags than one can be the subtitles' own.
  assert.deepEqual(sound(`A Show - 05 [1080p]${STATS}${line} / 🇫🇷`), unnamed);
  // So can the flag be where another word of subtitles, a language after them or a group of
  // subtitles stands.
  assert.deepEqual(
    sound(
      `[Trix] A Show - 05 [Dubbed] [Multi Subs] (BD 720p AV1) - VOSTFR${STATS}\nDubbed / Multi Subs / 🇫🇷`,
    ),
    unnamed,
  );
  assert.deepEqual(sound(`A Show - 05 [Dubbed][Multi-Subs: GER][1080p]${STATS}${line}`), unnamed);
  assert.deepEqual(sound(`A Show - 05 [Dubbed][Multi-Subs - GER][1080p]${STATS}${line}`), unnamed);
  assert.deepEqual(
    sound(`A Show - 05 [Dubbed][Multi-Language Subs GER][1080p]${STATS}${line}`),
    unnamed,
  );
  assert.deepEqual(sound(`A Show - 05 [1080p] Dubbed Ger Sub${STATS}${line}`), unnamed);
  assert.deepEqual(sound(`A.Show.S01E05.DUBBED.1080p.WEB.RomSubs-GRP${STATS}${line}`), unnamed);
  // "ESub" names its language, English, and two of subtitles are not many.
  assert.deepEqual(sound(`A.Show.S01E05.DUBBED.1080p.WEB.ESub-GRP${STATS}${line}`), unnamed);
  assert.deepEqual(sound(`A Show - 05 [1080p][Dubbed][Dual-Subs]${STATS}${line}`), unnamed);
  assert.deepEqual(sound(`[PuyaSubs!] A Show - 05 [1080p][Dubbed]${STATS}${line}`), unnamed);
  // The group can be the file's, on a line of its own under the torrent's name.
  assert.deepEqual(
    sound(`A Show S01 [1080p][Dubbed]\n[PuyaSubs!] A Show - 05 [1080p].mkv${STATS}${line}`),
    unnamed,
  );
  // Saying that there are none is no word of subtitles, and takes no other one away.
  assert.deepEqual(sound(`A Show - 05 [1080p][Dubbed][No Subs]${STATS}${line}`), german);
  assert.deepEqual(sound(`[PuyaSubs!] A Show - 05 [1080p][Dubbed][RAW]${STATS}${line}`), unnamed);
  // A word of a dub after them is no language of the subtitles: "VFF" is the French sound.
  assert.deepEqual(sound(`Show MSubs VFF - 05 [1080p]${STATS}\nDubbed / Multi Subs / 🇫🇷`), {
    dubSub: "dub",
    soundLanguages: ["French"],
  });
  // Of two sounds, one flag does not say which. A real row, listed for My Hero Academia S1E1.
  assert.deepEqual(
    sound(
      `[ToonsHub] My Hero Academia S01E01 1080p NF WEB-DL DDP5.1 H.264 (Boku no Hero Academia Dual-Audio Multi-Subs)${STATS}\nDubbed / Multi Subs / Dual Audio / 🇬🇧`,
    ),
    { dubSub: "dual", soundLanguages: [] },
  );
});

test("more ends of a show's name: E05, a second version, numbers between dots", () => {
  for (const title of [
    "A Show E05 Dual Audio",
    "A Show 05v2 Dual Audio",
    "A.Show.05.Dual.Audio.WEB",
    "A.Show.05v2.Dual.Audio.1080p",
  ]) {
    assert.deepEqual(sound(`${title}${STATS}`), { dubSub: "dual", soundLanguages: [] }, title);
  }
});

test("two languages joined by a dash are two, a region is not", () => {
  assert.deepEqual(sound(`[Group] A Show - 05 [ENG-JP]${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  assert.deepEqual(sound(`[Group] A Show - 05 [ITA-JP] 1080p${STATS}`), {
    dubSub: "dual",
    soundLanguages: ["Italian", "Japanese"],
  });
  assert.deepEqual(sound(`[Group] A Show - 05 [POR-BR] 1080p${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Portuguese"],
  });
});

test("a locale tag is one language, and a Latin American one is Latino", () => {
  const cases: Array<[string, string | null, string[]]> = [
    ["[EN-GB][JA]", "dual", ["English", "Japanese"]],
    ["[Dual Audio][EN-US][JA-JP]", "dual", ["English", "Japanese"]],
    ["[FR-CA]", "dub", ["French"]],
    ["[ZH-TW]", "dub", ["Chinese"]],
    ["[ES-AR]", "dub", ["Spanish (Latin America)"]],
    ["[ES-MX]", "dub", ["Spanish (Latin America)"]],
    ["[SPA-LA]", "dub", ["Spanish (Latin America)"]],
    ["[ES-419]", "dub", ["Spanish (Latin America)"]],
    ["[ES-ES]", "dub", ["Spanish"]],
  ];
  for (const [tag, dubSub, soundLanguages] of cases) {
    assert.deepEqual(
      sound(`[Group] A Show - 05 ${tag} 1080p${STATS}`),
      { dubSub, soundLanguages },
      tag,
    );
  }
});

test("any line under a picture is read like a name when it has an episode", () => {
  const of = (description: string) => {
    const { dubSub, soundLanguages } = parseSound({
      name: "Addon",
      description,
    } as Parameters<typeof parseSound>[0]);
    return { dubSub, soundLanguages };
  };
  assert.deepEqual(of("🎞️ DAN DA DAN S01E05 1080p WEB"), { dubSub: null, soundLanguages: [] });
  assert.deepEqual(of("🔊 ITA ENG"), { dubSub: "dual", soundLanguages: ["Italian", "English"] });
  assert.deepEqual(of("🎬 A Show [Multi Audio] - 05"), { dubSub: "dual", soundLanguages: [] });
});

test("a picture's line that is no title is read whole, numbers and all", () => {
  const of = (description: string) => {
    const { dubSub, soundLanguages } = parseSound({
      name: "Addon",
      description,
    } as Parameters<typeof parseSound>[0]);
    return { dubSub, soundLanguages };
  };
  assert.deepEqual(of("🌐 English | Japanese 📦 1.2 GB 👥 34"), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  assert.deepEqual(of("🌐 Japanese + English • 4K"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  assert.deepEqual(of("🔊 Dual Audio 📺 1080p"), { dubSub: "dual", soundLanguages: [] });
  assert.deepEqual(of("🗣️ Dual Audio · 2 tracks"), { dubSub: "dual", soundLanguages: [] });
});

// Two sources of the PenguPlay add-on, typed out from the pictures in the PR's review. Windows
// draws a flag as its two letters, so the line of countries is tried both ways.
const SUBTITLES =
  "Arabic, English, French, German, Italian, Portuguese (Portuguese - Brazilian), Russian, Spanish (- Spanish[ESP]), Spanish (- Spanish[LAT])";
const pengu = (lists: string, countries: string, kind: string) =>
  read({
    name: "🚀 FHD",
    description: [
      "1080pHLS1080phls|^|.pad-Anikoto",
      "🎬 Black Clover - Episode 10 • S02E10",
      "🎞 1080p • HLS | 🔗 WEB",
      lists,
      countries,
      `💻 Web Link 🔍 Anikoto · ${kind}`,
    ].join("\n"),
  });

test("an add-on's list of subtitles is no sound", () => {
  for (const countries of [
    "📄 SA / GB / FR / DE / IT / PT / RU / ES / Unknown",
    "📄 🇸🇦 / 🇬🇧 / 🇫🇷 / 🇩🇪 / 🇮🇹 / 🇵🇹 / 🇷🇺 / 🇪🇸 / Unknown",
  ]) {
    assert.deepEqual(pengu(`| 📄 Subtitles: ${SUBTITLES}, Unknown`, countries, "Sub"), {
      dubSub: "sub",
      soundLanguages: [],
    });
  }
});

test("an add-on's list of audio is the sound, and the subtitles after it are not", () => {
  for (const countries of [
    "🗣 GB 📄 SA / GB / FR / DE / IT / PT / RU / ES",
    "🗣 🇬🇧 📄 🇸🇦 / 🇬🇧 / 🇫🇷 / 🇩🇪 / 🇮🇹 / 🇵🇹 / 🇷🇺 / 🇪🇸",
  ]) {
    assert.deepEqual(
      pengu(`🎧 Audio: English | 📄 Subtitles: ${SUBTITLES}, English`, countries, "Dub"),
      { dubSub: "dub", soundLanguages: ["English"] },
    );
  }
});

test("a labelled list is read wherever it stands, under a picture or not", () => {
  const of = (description: string) => read({ name: "Addon", description });
  const dub = { dubSub: "dub", soundLanguages: ["English"] };
  assert.deepEqual(of(`Audio: English | Subtitles: ${SUBTITLES}`), dub);
  assert.deepEqual(of(`🎧 Audio: English\n📄 Subtitles: ${SUBTITLES}`), dub);
  // The subtitles first: their list ends where the audio's begins.
  assert.deepEqual(of(`📄 Subtitles: ${SUBTITLES} | 🎧 Audio: English`), dub);
  assert.deepEqual(of("A.Show.S01E05.1080p.WEB-DL.mkv\nAudio: Italian"), {
    dubSub: "dub",
    soundLanguages: ["Italian"],
  });
  assert.deepEqual(of("Audio: Japanese, English | Subtitles: English, Spanish"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  assert.deepEqual(of("🎧 Audio: Japanese | 📄 Subtitles: English, Spanish"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  // Two lists of one source, written close.
  assert.deepEqual(of("Audio:Japanese\nAudio:English"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  // They stay two lines: the end of one and the start of the other are no "Japanese Dub".
  assert.deepEqual(of("🎬 A Show S01E05\n🔊 Audio:Japanese\n🔊 Audio:Dub"), {
    dubSub: "dub",
    soundLanguages: ["Japanese"],
  });
});

test("the label of a list of subtitles in its other spellings", () => {
  const of = (description: string) => read({ name: "Addon", description });
  for (const label of ["Subtitle", "Subs", "Sub", "SUBTITLES", "MultiSubs"]) {
    assert.deepEqual(of(`${label}: ${SUBTITLES}`), { dubSub: "sub", soundLanguages: [] }, label);
  }
  assert.deepEqual(of(`AUDIO: English | subs: ${SUBTITLES}`), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  // It can end a longer word.
  assert.deepEqual(of("Audio: Japanese | Softsubs: English, Arabic (Egypt), Spanish"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
});

test("a label takes the word before it that says how many", () => {
  const of = (description: string) => read({ name: "Addon", description });
  for (const label of [
    "Multi-Subs",
    "Multi Subs",
    "Multi.Subs",
    "MultiSubs",
    "Dual-Subs",
    "Dual Subtitles",
    "Multi-Language Subs",
    "Dual Language Subtitles",
  ]) {
    assert.deepEqual(
      of(`Audio: Japanese | ${label}: English, Spanish`),
      { dubSub: "sub", soundLanguages: ["Japanese"] },
      label,
    );
  }
  // Before a list of audio the word still counts.
  assert.deepEqual(of("📝 Subtitles: English | Dual Audio: Yes"), {
    dubSub: "dual",
    soundLanguages: [],
  });
  // And what follows is a list of audio.
  assert.deepEqual(of("MultiAudio: English, Japanese | Subs: Spanish"), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
});

test("a label can stand apart from its colon", () => {
  assert.deepEqual(
    read({ name: "Addon", description: `Audio : English | Subtitles : ${SUBTITLES}` }),
    { dubSub: "dub", soundLanguages: ["English"] },
  );
  // Labels that are lined up in a column.
  assert.deepEqual(
    read({ name: "Addon", description: "Audio    : Japanese\nSubtitles: English, French" }),
    { dubSub: "sub", soundLanguages: ["Japanese"] },
  );
});

test('a label can end with the "(s)" of one or more', () => {
  const of = (description: string) => read({ name: "Addon", description });
  assert.deepEqual(of("Audio: Japanese | Subtitle(s): English, Spanish"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  assert.deepEqual(of("🎧 Audio(s): English | 📄 Subtitle(s): Arabic, Spanish"), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  // A list of audio names the sound over the name's own brackets.
  assert.deepEqual(read({ name: "Addon", title: "[JPN] A Show - 05 [1080p] Audio(s): English" }), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
});

test("where a list of audio names the sound, no other word of the source does", () => {
  const of = (description: string) => read({ name: "Addon", description });
  // An episode's own name.
  assert.deepEqual(
    of("🎬 A Show • S01E05 French Kiss\n🎧 Audio: English | 📄 Subtitles: Spanish"),
    {
      dubSub: "dub",
      soundLanguages: ["English"],
    },
  );
  // A list that names no language leaves it to the names.
  assert.deepEqual(
    of("A.Show.S01E05.1080p.ITA.ENG.WEB-DL.mkv\n🔊 Audio: EAC3 5.1 | Subtitles: German"),
    { dubSub: "dual", soundLanguages: ["Italian", "English"] },
  );
  // A word of sound in a list of audio is part of that list.
  assert.deepEqual(
    of("[Group] A Show - 05 [JPN][1080p]\n🎧 Audio: English Dub | 📄 Subtitles: Spanish"),
    { dubSub: "dub", soundLanguages: ["English"] },
  );
});

test("a list of subtitles in a bracket ends with its bracket", () => {
  const of = (title: string) => read({ name: "Addon", title });
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Subs: Eng (SDH), Spa][Dual Audio]"), {
    dubSub: "dual",
    soundLanguages: [],
  });
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Subs: Eng (SDH), Spa][German Dub]"), {
    dubSub: "dub",
    soundLanguages: ["German"],
  });
  assert.deepEqual(of("A Show - 05 (Subs: Eng [SDH], Spa) Dual Audio [1080p]"), {
    dubSub: "dual",
    soundLanguages: [],
  });
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Audio: JPN, ENG][Subs: ENG, SPA]"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  // What stands further on is the sound, with no word of sound to say so.
  assert.deepEqual(of("[Group] A Show - 05 [Subs: ENG] [1080p] [JPN]"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Subs: ENG, SPA][BD][JPN+GER]"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "German"],
  });
  // The bracket itself stays whole: at a name's start it is no part of the name.
  assert.deepEqual(of("[Subs: ENG] A Show - 05 [1080p] Dubbed"), {
    dubSub: "dub",
    soundLanguages: [],
  });
});

test("a label of audio in a bracket of a name is one more bracket of sound", () => {
  const of = (title: string) => read({ name: "Addon", title });
  const dual = { dubSub: "dual", soundLanguages: ["Japanese", "English"] };
  // It can name no language, and it is not the whole of the sound: the other brackets count.
  assert.deepEqual(of("A Show - 05 [JPN] [Audio: AAC 2.0] [ENG]"), dual);
  assert.deepEqual(of("[Group] A Show - 05 [JPN][Audio: AAC][ENG Dub]"), dual);
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Audio: JPN][ENG Dub]"), dual);
  assert.deepEqual(of("[Group] A Show - 05 [1080p][ENG Dub][Audio: JPN]"), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  assert.deepEqual(of("A Show - 05 (Audio: JPN, Subs: ENG) [German Dub]"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "German"],
  });
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Audio: JPN][Multi-Subs: ENG, SPA, POR]"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  // Before the episode too, where only a bracket that speaks of sound is read.
  assert.deepEqual(of("[Audio: JPN, ENG] A Show - 05 [1080p]"), dual);
  assert.deepEqual(of("[Group] A Show (Audio: JPN, ENG) - 05 [1080p]"), dual);
  assert.deepEqual(of("[Group] A Show [Audio: Japanese 2.0, English 5.1] - 05 [1080p]"), dual);
  assert.deepEqual(of("[AUDIO : JPN] A Show - 05 [1080p]"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
});

test("a list of subtitles ends at a word of sound", () => {
  const of = (title: string) => read({ name: "Addon", title });
  const dual = { dubSub: "dual", soundLanguages: [] };
  assert.deepEqual(of("A Show - 05 Subs: Eng Dual Audio 1080p"), dual);
  assert.deepEqual(of("A Show - 05 [1080p] multisubs:eng fre por spa Dual Audio"), dual);
  assert.deepEqual(of("[Group] A Show - 05 [1080p] Subs: ENG [Dual Audio]"), dual);
  assert.deepEqual(of("[Group] A Show - 05 [1080p] Subtitles: ENG (Multi-Audio)"), dual);
  assert.deepEqual(of("A Show - 05 Subs: Eng Dual Dub 1080p"), dual);
  assert.deepEqual(of("A Show - 05 Subs: Eng Dual.Audio 1080p"), dual);
  // In the list's own bracket too.
  assert.deepEqual(of("[Group] A Show - 05 [1080p][Subs: Eng, Dual Audio]"), dual);
  // Every word that makes "Dual" or "Multi" the sound where no list stands does it here.
  // The word can go on: "Dual Audios".
  for (const several of [
    "Multi-Lang",
    "Multi-Language",
    "Multi Langs",
    "Dual Language",
    "Dual Audios",
    "MultiAudio",
    "DualDub",
  ]) {
    assert.deepEqual(of(`A Show - 05 [1080p] Subs: ENG ${several}`), dual, several);
  }
  // It starts a word of its own: "Individual Audio" is none.
  assert.deepEqual(of("A Show - 05 [1080p] Subs: Eng, Individual Audio Commentary"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  // A dub, with the language that stands before it or with none.
  assert.deepEqual(of("A Show - 05 [1080p] Sub: Spanish English Dub"), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  assert.deepEqual(of("A Show - 05 [1080p] Subs: Eng (SDH), Spa | Dubbed"), {
    dubSub: "dub",
    soundLanguages: [],
  });
  // "Multi" or "Dual" alone says how many the subtitles are, and "No Dub" names no sound.
  for (const subtitles of ["Subs: Multi", "Subtitles: Dual", "Subs: Eng, Spa No Dub"]) {
    assert.deepEqual(
      of(`A Show - 05 [1080p] ${subtitles}`),
      { dubSub: "sub", soundLanguages: [] },
      subtitles,
    );
  }
});

test("many languages right after the label are how many the subtitles are", () => {
  const of = (title: string) => read({ name: "Addon", title });
  for (const subtitles of [
    "Subs: Multi-Language",
    "Subtitles: Dual Language",
    "[Subs:MultiLang]",
    "Subs: (Multi-Language)",
    "Subs: Multi.Langs",
    "Multi-Subs: Multi-Language",
    "Subtitles: Multi-Language, English",
  ]) {
    assert.deepEqual(
      of(`A Show - 05 [1080p] ${subtitles}`),
      { dubSub: "sub", soundLanguages: [] },
      subtitles,
    );
  }
  // Under an add-on's list of audio, which still names the sound.
  assert.deepEqual(
    read({
      name: "Addon",
      description: "🎧 Audio: Japanese | 📄 Subtitles: Multi-Language, English",
    }),
    { dubSub: "sub", soundLanguages: ["Japanese"] },
  );
  // The list goes on after it, to the word that does say the sound.
  assert.deepEqual(of("A Show - 05 [1080p] Subs: Multi-Language Dual Audio"), {
    dubSub: "dual",
    soundLanguages: [],
  });
  assert.deepEqual(of("A Show - 05 [1080p] Subs: Multi-Language German Dub"), {
    dubSub: "dub",
    soundLanguages: ["German"],
  });
  // "Audio" or "Dub" after it is never how many the subtitles are.
  for (const sound of [
    "Subs: Multi Audio",
    "Subs: Dual Dub",
    "Subs: Multi-Language Audio",
    "Subs: Multi-Languages Audio",
    "Subs: Multi-Lang.Dub",
    "Subs: Dual-Language-Dubbed",
    // In a list of audio it is the sound.
    "Audio: Multi-Language | Subs: English",
  ]) {
    assert.deepEqual(
      of(`A Show - 05 [1080p] ${sound}`),
      { dubSub: "dual", soundLanguages: [] },
      sound,
    );
  }
  // "Multi-Language Audio:" is the label of a list of audio, as "Multi-Audio:" is.
  assert.deepEqual(of("A Show - 05 [1080p] Subs: Multi-Language Audio: English"), {
    dubSub: "dual",
    soundLanguages: ["English"],
  });
});

test("a list ends at the next picture, where an add-on starts another field", () => {
  const of = (description: string) => read({ name: "Addon", description });
  assert.deepEqual(of("📝 Subtitles: English · 🗣️ Languages: Japanese, English"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  assert.deepEqual(of("📝 Subtitles: English, Spanish · 🗣️ Languages: Japanese"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  // A list of audio that names no language before the picture leaves the sound to the names.
  assert.deepEqual(of("[Group] A Show - 05 [JPN][1080p]\n🔊 Audio: AAC 2.0 · 🌐 English"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  // One that does is the sound, and what a later picture labels is not.
  assert.deepEqual(of("🎧 Audio: Japanese 📄 English, Spanish"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  // A flag is no picture of a field.
  assert.deepEqual(of("📝 Subtitles: 🇬🇧 English, 🇪🇸 Spanish"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  // The first picture ends a list, whatever comes after it.
  assert.deepEqual(of("🎧 Audio: Japanese 🌐 English, Spanish 💾 1.2 GB"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
});

test("a sign ends a list only where it is drawn as a picture", () => {
  const of = (description: string) => read({ name: "Addon", description });
  // A star is one by itself, a gear with the selector after it, and a speaking head comes
  // without its selector too.
  for (const picture of ["\u2B50", "\u2699\uFE0F", "\u{1F5E3}"]) {
    assert.deepEqual(
      of(`🎧 Audio: Japanese ${picture} English, Spanish`),
      { dubSub: "sub", soundLanguages: ["Japanese"] },
      picture,
    );
  }
  // A sign of a name or an arrow is drawn as text, and the list goes on after it.
  const dual = { dubSub: "dual", soundLanguages: ["English", "Japanese"] };
  assert.deepEqual(of("🎧 Audio: English (Dolby®), Japanese | 📄 Subtitles: Spanish"), dual);
  assert.deepEqual(of("🎧 Audio: English (DTS-HD MA™), Japanese | 📄 Subtitles: Spanish"), dual);
  assert.deepEqual(of("🎧 Audio: English \u25B6 Japanese | 📄 Subtitles: Spanish"), dual);
  // With the selector the same arrow is a picture.
  assert.deepEqual(of("🎧 Audio: English \u25B6\uFE0F Japanese | 📄 Subtitles: Spanish"), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
});

test("a label inside a list is part of that list", () => {
  const of = (description: string) => read({ name: "Addon", description });
  assert.deepEqual(of("📄 Subtitles: English (Subs: Signs), Spanish (- Spanish[LAT])"), {
    dubSub: "sub",
    soundLanguages: [],
  });
  assert.deepEqual(of("🎧 Audio: English (Audio: Stereo) | 📄 Subtitles: Spanish"), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
});

test("a Mexican or Argentine flag on a dub is Latino", () => {
  for (const flag of ["🇲🇽", "🇦🇷"]) {
    assert.deepEqual(sound(`A Show S01E05 Dubbed 1080p${STATS}\n${flag}`), {
      dubSub: "dub",
      soundLanguages: ["Spanish (Latin America)"],
    });
  }
  assert.deepEqual(sound(`A Show S01E05 Dubbed 1080p${STATS}\n🇪🇸`), {
    dubSub: "dub",
    soundLanguages: ["Spanish"],
  });
});

test("flags only fill in a sound the words name no language for", () => {
  assert.deepEqual(sound(`A Show S01E05 GERMAN Dubbed 1080p${STATS}\n🇬🇧 / 🇩🇪`), {
    dubSub: "dub",
    soundLanguages: ["German"],
  });
});

test("a note or speech bubble with no label opens a list of subtitles", () => {
  const of = (description: string) => read({ name: "Addon", description });
  const sub = { dubSub: "sub", soundLanguages: ["Japanese"] };
  // AIOStreams' gdrive line and Easynews++'s, on one line or two, with the selector or not.
  assert.deepEqual(of("[Erai-raws] A Show - 05 [1080p]\n🌎 Japanese📝 English | Spanish"), sub);
  assert.deepEqual(of("🌎 Japanese 📝️ English | Spanish"), sub);
  assert.deepEqual(of("A Show S01E05 1080p\n🌐 jpn\n💬 eng,spa"), sub);
  assert.deepEqual(of("🌐 jpn 💬 eng,spa"), sub);
  // The list ends at the next picture, and an English sound before it is a dub.
  assert.deepEqual(of("🌐 eng 💬 eng,spa 💾 1.2 GB"), {
    dubSub: "dub",
    soundLanguages: ["English"],
  });
  // With a label after it, the label says which list it is.
  assert.deepEqual(of("📝 Audio: Japanese, English"), {
    dubSub: "dual",
    soundLanguages: ["Japanese", "English"],
  });
  // A word of sound still ends the list.
  assert.deepEqual(of("A Show - 05 [1080p] 💬 eng Dual Audio"), {
    dubSub: "dual",
    soundLanguages: [],
  });
  // A list of subtitles alone still says the release is subbed.
  assert.deepEqual(of("📝 English | Spanish"), { dubSub: "sub", soundLanguages: [] });
  // A speech bubble with no language in it is something else.
  assert.deepEqual(of("A Show - 05 [1080p] 💬 12"), { dubSub: null, soundLanguages: [] });
});

test("a list of audio ends at the next field of the line", () => {
  const of = (description: string) => read({ name: "Addon", description });
  assert.deepEqual(of("Audio: Japanese | Subtitle Languages: English, Spanish"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  for (const label of [
    "CC",
    "Captions",
    "Subtitles (2)",
    "Subtitle Tracks",
    "Untertitel",
    "Sous-titres",
  ]) {
    assert.deepEqual(
      of(`Audio: English | ${label}: English, Spanish`),
      { dubSub: "dub", soundLanguages: ["English"] },
      label,
    );
  }
  // Languages split by the same sign are still one list.
  assert.deepEqual(of("Audio: English | Japanese | Subs: Spanish"), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  // A colon inside the list is no field of its own.
  assert.deepEqual(of("Audio: English, Japanese (DTS: 5.1) | Subs: Spanish"), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
  // Neither is a field that names a sound or a language.
  const dual = { dubSub: "dual", soundLanguages: ["Japanese", "English"] };
  assert.deepEqual(of("Audio: AAC 2.0 | Languages: Japanese, English"), dual);
  assert.deepEqual(of("Audio: Japanese | Dub: English"), dual);
  // A field whose name only starts like a language still ends the list.
  assert.deepEqual(of("Audio: Japanese | Encoder: Spanish"), {
    dubSub: "sub",
    soundLanguages: ["Japanese"],
  });
  assert.deepEqual(of("Audio: English | Japanese: 5.1"), {
    dubSub: "dual",
    soundLanguages: ["English", "Japanese"],
  });
});

test("an English sub and dub is an English dub", () => {
  const english = { dubSub: "dub", soundLanguages: ["English"] };
  for (const words of [
    "English Sub & Dub",
    "Eng Sub+Dub",
    "English Sub/Dub",
    "English Subbed & Dubbed",
    "English Sub - Dub",
    "English Dub & Sub",
    "English Sub and Dub",
  ]) {
    assert.deepEqual(sound(`[Group] A Show - 05 ${words} [1080p]${STATS}`), english, words);
  }
  // Torrentio's row of a file that says it, the way its rows look.
  assert.deepEqual(
    sound(
      "Cowboy Bebop Episode 5 English Sub-Dub\n👤 4 💾 700 MB ⚙️ ThePirateBay\nDubbed / 🇬🇧",
      "Cowboy Bebop Episode 5 English Sub-Dub.mp4",
    ),
    english,
  );
  // Without the dub, the language is the subtitles'.
  const sub = { dubSub: "sub", soundLanguages: [] };
  assert.deepEqual(sound(`[Group] A Show - 05 English Sub [1080p]${STATS}`), sub);
  assert.deepEqual(sound(`[Group] A Show - 05 English Subbed [1080p]${STATS}`), sub);
  assert.deepEqual(sound(`[Group] A Show - 05 Eng Subs Dual Audio [1080p]${STATS}`), {
    dubSub: "dual",
    soundLanguages: [],
  });
  // A dub of another language after the subtitles is that language's dub.
  assert.deepEqual(sound(`[Group] A Show - 05 Eng Sub - Dub Ita [1080p]${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Italian"],
  });
  assert.deepEqual(
    sound(`[Group] A Show - 05 ENG SUB / DUBLADO [1080p]\n👤 4 💾 700 MB ⚙️ X\nDubbed / 🇧🇷`),
    { dubSub: "dub", soundLanguages: ["Portuguese"] },
  );
  assert.deepEqual(sound(`[Group] Naruto - 05 English Sub & Dub in Italian [1080p]${STATS}`), {
    dubSub: "dub",
    soundLanguages: ["Italian"],
  });
  // A word that only starts like a language is no other dub.
  assert.deepEqual(
    sound(`[Group] Naruto - 05 English Sub & Dub Itachi Arc [1080p]${STATS}`),
    english,
  );
  // A word that starts like one is no dub.
  assert.deepEqual(sound(`English Sub - Dublin Murders S01E05 1080p${STATS}`), sub);
});

test("addon sound fields cannot supply picker badges or flags", () => {
  const raw = { title: "Show S01E05", dubSub: "dual", soundLanguages: "English" };
  const stream = parseStream(raw as Parameters<typeof parseStream>[0]);
  assert.equal(stream.dubSub, undefined);
  assert.equal(stream.soundLanguages, undefined);
  assert.equal(sourceDubSub(stream, false), null);
  const malformed = { ...stream, dubSub: "invalid", soundLanguages: "English", audioLanguages: [] };
  assert.equal(sourceDubSub(malformed as unknown as typeof stream, false), null);
  assert.deepEqual(soundOf(malformed as unknown as typeof stream), []);
  const mixed = { ...stream, soundLanguages: [null, 1, "Japanese"] };
  assert.deepEqual(soundOf(mixed as unknown as typeof stream), ["Japanese"]);
});

test("explicit audio codes are separate from adjacent subtitle lists", () => {
  for (const [title, expected] of [
    ["Audio: JA / EN", ["Japanese", "English"]],
    ["Audio: EN / ES | Subs: JA / FR", ["English", "Spanish"]],
    ["Subs: ES Audio: JA / EN Subtitles: FR", ["Japanese", "English"]],
  ] as const) {
    const stream = torrentio(title);
    assert.deepEqual(stream.soundLanguages, expected);
    assert.equal(stream.dubSub, "dual");
  }
});
