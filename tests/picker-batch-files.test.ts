// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";
import { parseStream } from "../src/lib/streams/parser.ts";

// Torrentio makes each run of commas and spaces in a torrent's name one space
// (squash_separators in its stream_info.rs), so "TV, OVA" comes as "TV OVA".
const squashed = (name: string) => name.replace(/[, ]+/g, " ");
const torrentio = ([name, ...lines]: string[], filename?: string) =>
  parseStream({
    name: "Torrentio\n1080p",
    title: [squashed(name), ...lines, "👤 35 💾 1.41 GB ⚙️ NyaaSi"].join("\n"),
    behaviorHints: filename ? { filename } : undefined,
  } as Parameters<typeof parseStream>[0]);

// The torrent's name and the file under it, as Torrentio listed them on 2026-12-08 for
// Jujutsu Kaisen S3E05, Chainsaw Man S1E05, My Hero Academia S1E01 and Breaking Bad S3E07.
const FILES_FROM_A_BATCH: Array<[torrent: string, file: string]> = [
  [
    "[Judas] Jujutsu Kaisen (Season 03) [1080p][HEVC x265 10bit][Dual-Audio][Multi-Subs] (Batch)",
    "[Judas] JUJUTSU KAISEN - S03E05v2.mkv",
  ],
  [
    "[Purple] Jujutsu Kaisen (2020) - S03 - The Culling Game Part 1 (BD 1080p HEVC x265 Opus 2.0) [Dual-Audio] | Jujutsu Kaisen: Shimetsu Kaiyuu Zenpen | 呪術廻戦 死滅回游 前編",
    "[Purple] JUJUTSU KAISEN - S03E05 (BD 1080p HEVC Opus 2.0).mkv",
  ],
  [
    "[SubsPlease] Jujutsu Kaisen (48-59) (1080p) [Batch]",
    "[SubsPlease] Jujutsu Kaisen - 52v2 (1080p) [BD72D14B].mkv",
  ],
  [
    "[SonicMaster] Jujutsu Kaisen Season 3 (BD 1080p HEVC) [Multi-Audio] [Multi-Sub]",
    "[SonicMaster] JUJUTSU KAISEN - S03E05 (BD 1080p HEVC Multi-Language).mkv",
  ],
  [
    "[Feibanyama] Jujutsu Kaisen S03E01-E12 [2160p][HEVC x265 10bit][Opus][Multi-Subs]",
    "[Feibanyama] Jujutsu Kaisen S03E05 [IQIYI WebRip 2160p HEVC OPUS Multi-Subs].mkv",
  ],
  [
    "Jujutsu Kaisen - S03 - Complete - 2160p HDR Ai 2.0 DualDub + MultiSubs MKV -Mesc",
    "Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc/Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc.mkv",
  ],
  [
    "Магическая битва / Jujutsu Kaisen [03x01-08 из 12] (2026) WEBRip 1080p | AniPlague",
    "[AniPlague] Jujutsu Kaisen Shimetsu Kaiyuu Zenpen - 05.mkv",
  ],
  [
    "Магическая битва: Смертельная миграция / Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen / Sorcery Fight: The Culling Game / JJK 3rd Season (ТВ-3 часть 1) [TV] [12 из 12] [RUS(ext) JAP+Sub] [2026 WEB-DL] [1080p]",
    "[BudLightSubs] Jujutsu Kaisen S3 - 05 [1080p].mkv",
  ],
  ["Jujutsu Kaisen 2020 S01E48-E59", "Jujutsu Kaisen 2020 S01E52-[1080p][BDRIP][AV1.OPUS].mkv"],
  [
    "Jujutsu Kaisen (2020) [tmdbid-95479]",
    "Season 01/Jujutsu Kaisen - S01E52 - Pasión - [WEB-DL-1080p][Dolby Digital Plus 2.0][x264] - [spa, eng, jpn] - LasCositas.mkv",
  ],
  [
    "[Anime Time] Jujutsu Kaisen (Season 1 2 3 & Fixed S03E05 S03E06 + Movie) [BD] [Dual Audio][1080p][HEVC 10bit x265][OPUS][Eng Sub] [Batch]",
    "Season 3/Jujutsu Kaisen - S03E05 - Passion.mkv",
  ],
  [
    "[Anime Time] Jujutsu Kaisen (Episodes 3 4 5 (Fixed) 12) [BD] [Dual Audio][1080p][HEVC 10bit x265][OPUS][Eng Sub] [Batch]",
    "Jujutsu Kaisen - S03E05 - Passion.mkv",
  ],
  [
    "[Xspitfire911] Jujutsu Kaisen S01 >S03+FILM BDRIP 1080p X265 10b…",
    "Jujutsu Kaisen S03/[Xspitfire911] Jujutsu Kaisen S03E05 BDRIP 1080p X265 10bit VOSTFR.mkv",
  ],
  [
    "[SonicMaster] Jujutsu Kaisen (2026) S3 Vol. 2 [BD Remux 1080p AVC FLAC 2.0]",
    "[SonicMaster] Jujutsu Kaisen - S03E05 (BD Remux 1080p AVC FLAC).mkv",
  ],
  [
    "[NanakoRaws] Jujutsu Kaisen S3 01-12 (TV 1080p HEVC AAC)",
    "[NanakoRaws] Jujutsu Kaisen S3 - 05 (TBS TV 1080p HEVC AAC).mkv",
  ],
  [
    "05-1080P-.MKV.Chainsaw Man S01E01-05 WEB-DL 1080p DUAL 2.0",
    "Chainsaw Man S01E05 WEB-DL 1080p DUAL 2.0.mkv",
  ],
  [
    "[Almighty] Chainsaw Man Vol.2 [BD 1920x1080 x264 10bit FLAC][Multi Subs]",
    "[Almighty] Chainsaw Man - 05 [BD 1920x1080p x264 10bit FLAC].mkv",
  ],
  [
    "[Majasato]MyHeroAcademia_S1_Vol1[German+Japanese_Dual_Audio][EP_1-5][DVD]",
    "01_Izuku Midoriya-Origin.mkv",
  ],
  [
    "[AntBnecn] My Hero Academia S00E16-E19 (Memories OVA) [1080p WEB]",
    "[AntBnecn] My Hero Academia Memories - 01 [1080p WEB] [5E94E069].mkv",
  ],
  ["Breaking.Bad S01E01-S05E16", "Breaking.Bad-S03E07-One.Minute.mp4"],
  ["Breaking Bad", "Season 3/Breaking.Bad.S03E07.HDTV.XviD-LOL.avi"],
  [
    "[Modders Bay 4K] Chainsaw Man [UHD 2160P] 01 - 08",
    "[Modders Bay 4K] Chainsaw Man [UHD 2160P]  Episode 05.mp4",
  ],
  [
    "Breaking Bad Seasons 1 - 2 - 3 - 4 - 5 [NVEnc H265 1080p] [AAC 6Ch]",
    "Breaking Bad Season 3 [NVEnc H265 1080p] [AAC 6Ch]/[S03.E07] Breaking Bad - One Minute.mp4",
  ],
  [
    "Breaking Bad S03e01-13 [1080p Ita Eng Spa h265 10bit SubS][MirCrewRelease] byMe7alh",
    "Breaking.Bed.S03e07.Ita.Eng.Spa.1080p.h265.SubS-Me7alh.mkv",
  ],
  // Written for the test: the other ways a torrent names several episodes.
  ["A Show E01-E12 1080p WEB-DL", "A.Show.E05.1080p.mkv"],
  ["[Group] A Show - 12 episodes [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 26 [Complete] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show S03 Episode 1 thru 13 1080p", "A.Show.S03E05.1080p.mkv"],
  ["[Group] A Show - 01 ~ 12 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show Episodes 1 to 12 1080p", "A.Show.E05.1080p.mkv"],
  ["A Show S01E01 S01E02 S01E03 1080p", "A.Show.S01E02.1080p.mkv"],
  ["[Group] A Show - 2024 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Season 3 [1080p]", "[Group] A Show - 05 [1080p].ts"],
  ["[Group] A Show Season 3 [1080p]", "[Group] A Show - 05 [1080p].m2ts"],
  ["[Group] A Show Season 3 [1080p]", "[Group] A Show - 05 [1080p].mpg"],
  // One episode's code, or its number, where a range starts.
  ["A Show S03E01 thru E13 1080p", "A.Show.S03E05.1080p.mkv"],
  ["A Show S01 E01~E12 1080p", "A.Show.S01E05.1080p.mkv"],
  ["[Group] A Show 100 - 01 ~ 12 [1080p]", "[Group] A Show 100 - 05 [1080p].mkv"],
  ["A Show E01~E12 1080p", "A.Show.E05.1080p.mkv"],
  ["A Show E01 to E12 1080p", "A.Show.E05.1080p.mkv"],
  // A long show's episode has four digits after its word too.
  ["A Show Episode 1072 ~ 1075 1080p", "A.Show.E1073.1080p.mkv"],
  ["A Show S01E01E02E03 1080p", "A.Show.S01E02.1080p.mkv"],
  // A picture's size is no episode.
  ["A Show Season 1 720x480 DVDRip", "A.Show.S01E05.DVDRip.mkv"],
  // Ranges written with "through", an en dash or a plus.
  ["[Group] A Show - 01 through 12 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 – 12 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show – 01 – 12 [1080p]", "[Group] A Show – 05 [1080p].mkv"],
  ["A Show S01E01+E02+E03 1080p", "A.Show.S01E02.1080p.mkv"],
  ["[Group] A Show - 01 + 02 [1080p]", "[Group] A Show - 02 [1080p].mkv"],
  ["A Show S01E01 – E12 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E01-12 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E01 to E12 WEB-DL", "A.Show.S01E05.1080p.mkv"],
  ["A Show S03E01 through E13 1080p", "A.Show.S03E05.1080p.mkv"],
  ["A Show S01E01 ~ 12 WEB-DL", "A.Show.S01E05.1080p.mkv"],
  ["[Group] A Show - 01 + 02 + 03 [1080p]", "[Group] A Show - 02 [1080p].mkv"],
  ["[Group] A Show - 11 + 12 END [1080p]", "[Group] A Show - 12 END [1080p].mkv"],
  ["[Group] A Show - 01 - 12", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show 01 – 12 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show 1 - 12 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show Ep 01 - 12 [1080p]", "A Show Ep 05 [1080p].mkv"],
  ["A Show Season 1 Ep 1 - Ep 12", "A Show Ep 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 1080p", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 (1080p)", "[Group] A Show - 05 (1080p).mkv"],
  ["[Group] A Show (Ep 01 - 12) [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show E05 - 06 [1080p]", "A.Show.E05.1080p.mkv"],
  ["[Group] A Show - 2nd Season [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 END [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group][A Show][01-12][1080p]", "[Group][A Show][05][1080p].mkv"],
  ["[Group][A Show][2020][1080p]", "[Group][A Show][05][1080p].mkv"],
  // A word for several beside a number that is no episode's.
  ["[Group] A Show - 26 [Batch] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show OVAs [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA 1-3 [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show Season 1 + OVA [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Season 1 & OVA [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  [
    "My Hero Academia S1-S4 Japanese and English Dub Dual Audio with EXTRAS and OVA",
    "S1/[AniDL].My.Hero.Academia.Ep.01.[BD.480p].[Dual].[GHOST].[5FB39B72].mkv",
  ],
  [
    "[Sokudo] Boku no Hero Academia [S1-S7+Movie 1-4 1080p BD AV1 Dual Audio]+[OVA 1080p BD/WEB AV1] | My Hero Academia",
    "Season 01/[Sokudo] Boku no Hero Academia S01E01 [1080p BD][AV1][dual audio].mkv",
  ],
  // Listed on 2026-12-08 for My Hero Academia S1E1: both OVAs, with the tracker's kind tag.
  [
    "Моя геройская академия / Boku no Hero Academia / My Hero Academia [OVA] [2 из 2] [JAP+Sub] [2016 DVDRip]",
    "Boku no Hero Academia - OVA1.mkv",
  ],
  // A season, or a show's own number, with a range after it.
  ["Shingeki no Kyojin Season 3 - 01 ~ 12 [1080p]", "Shingeki no Kyojin S3 - 05 [1080p].mkv"],
  ["[Group] Kaiju No 8 - 01-12 (1080p)", "[Group] Kaiju No 8 - 09 (1080p).mkv"],
  ["[Group] A Show 2019-2024 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  // After a season's or a part's word, one bare digit that is higher is the last season or part.
  // The first two are real names, the files under them written for the test.
  ["The Wire Season 1 - 5 1080p BluRay", "The.Wire.S03E05.1080p.BluRay.mkv"],
  [
    "Coupling Season 1 - 4 Complete DVDRip - x264 - MKV by RiddlerA",
    "Coupling S02E05 DVDRip x264.mkv",
  ],
  ["[Group] A Show Season 1 - 3 [1080p]", "[Group] A Show S02E05 [1080p].mkv"],
  ["A Show Part 1 - 2 [BD 1080p]", "A Show Part 2 [BD 1080p].mkv"],
  ["A Show Vol. 1 - 6 [DVD]", "A Show - 05 [DVD].mkv"],
  // A second version of the whole torrent, or of a range's last episode.
  ["[Group] A Show Season 1 - 3 [v2] [1080p]", "[Group] A Show S02E05 [1080p].mkv"],
  ["[Group] A Show Movie 1 - 3 [1080p]", "[Group] A Show Movie 2 [1080p].mkv"],
  ["[Group] A Show 01 - 12v2 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  // Real "- NN - MM" batches from crazyrabbit0's Nyaa set: a second version on the last
  // episode before more words, a "+" right after it, a range written tight before a later
  // "ep11".
  [
    "[Valérie] Vanitas no Carte - 01 - 12v2 Fin VOSTFR [1080p].7z",
    "[Valérie] Vanitas no Carte - 05 VOSTFR [1080p].mkv",
  ],
  ["[Animax.mn] Attack On Titan - 01 - 25+OAD", "[Animax.mn] Attack On Titan - 05.mkv"],
  // A real name with underscores for spaces, from guessit's tests.
  [
    "[Hatsuyuki-Kaitou]_Fairy_Tail_2_-_16-20_[720p][10bit]",
    "[Hatsuyuki-Kaitou]_Fairy_Tail_2_-_17_[720p][10bit].mkv",
  ],
  [
    "Quan Zhi Fa Shi S6 - 1-12 - Full-Time Magister V2 (ep11 replaced)",
    "Quan Zhi Fa Shi S6 - 05.mkv",
  ],
  // The same range written with an en dash or a tilde, and a range between underscores.
  [
    "Quan Zhi Fa Shi S6 - 1–12 - Full-Time Magister V2 (ep11 replaced)",
    "Quan Zhi Fa Shi S6 - 05.mkv",
  ],
  [
    "Quan Zhi Fa Shi S6 - 1~12 - Full-Time Magister V2 (ep11 replaced)",
    "Quan Zhi Fa Shi S6 - 05.mkv",
  ],
  ["[Group]_A_Show_-_01_-_12_[720p]", "[Group]_A_Show_-_05_[720p].mkv"],
  // A dash's number glued to a word names no episode, so the torrent names none.
  ["[Group] A Show (Season 1) - 10-bit [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  // An OVA that comes with the season is no single episode.
  ["[Group] A Show Season 1 (with OVA) [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Season 1 [OVA included] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show TV, OVA [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show OVA, Movies [1080p]", "[Group] A Show - OVA [1080p].mkv"],
  ["[Group] A Show OVA, Films [1080p]", "[Group] A Show - OVA [1080p].mkv"],
  ["[Group] A Show OVA, Specials [1080p]", "[Group] A Show - OVA [1080p].mkv"],
  ["[Group] A Show OVA 1, 2 [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA 11, 12 [1080p]", "[Group] A Show - OVA 12 [1080p].mkv"],
  // OAV packs from crazyrabbit0's Nyaa set (the files under them written for the test): a word
  // for all of them after the OAV, a season joined before it, or two seasons by their codes.
  ["Dragon.Ball.Z.OAV.Integrale.VOSTFR.DVDRip.XviD.[ARF]", "Dragon.Ball.Z.OAV.01.VOSTFR.avi"],
  [
    "[Tsundere-Raws] Saiyuuki Gaiden (OAV) - Intégral VOSTFR [WEB 1080p x264 AAC]",
    "[Tsundere-Raws] Saiyuuki Gaiden OAV 2 VOSTFR [WEB 1080p].mkv",
  ],
  ["[DVD_ISO] Ranma ½ - OAV Series DVD Box Set (US, 2006)", "[DVD_ISO] Ranma ½ - OAV 05.mkv"],
  // The part of this name crazyrabbit0 cut out is left out.
  [
    "Baka to Test to Shoukanjuu S01 + Matsuri OAV VOSTFR [BD 1080p HEVC 10bits AAC]",
    "Baka to Test to Shoukanjuu - 05 VOSTFR [BD 1080p].mkv",
  ],
  [
    "Noragami OAV - VOSTFR FANSUB DVD 576p x264 AC3 -Fuceo (S1 + S2)",
    "Noragami OAV 1 - VOSTFR DVD 576p.mkv",
  ],
  ["[Group] A Show S01,S02,OAV [1080p]", "[Group] A Show S02E05 [1080p].mkv"],
  ["[Group] A Show OVA Complete [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA Batch [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA Box Set [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA BoxSet [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA Box.Set [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA Box_Set [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA Box-Set [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show (OVA) Collection [1080p]", "[Group] A Show - OVA 2 [1080p].mkv"],
  ["[Group] A Show OAV (Intégrale) VOSTFR", "[Group] A Show OAV 2 VOSTFR.mkv"],
  ["[Group] A Show OVA Completa [Sub Español]", "[Group] A Show OVA 2 [Sub Español].mkv"],
  ["[Group] A Show S01 & Matsuri OAV [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Season 1 (OVA) & Movie [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show OVA & Movie [1080p]", "[Group] A Show - OVA [1080p].mkv"],
  ["[Group] A Show OVA and Movie [1080p]", "[Group] A Show - OVA [1080p].mkv"],
  // A word after a range's end. The first four are French batches on Nyaa, the files under them
  // written for the test.
  [
    "[IssouCorp] Vanitas no Carte - 01 - 12 VOSTFR [1080p]",
    "[IssouCorp] Vanitas no Carte - 05 VOSTFR [1080p].mkv",
  ],
  [
    "[Valérie] Mieruko-chan - 01 - 12 FIN VOSTFR [1080p]",
    "[Valérie] Mieruko-chan - 05 VOSTFR [1080p].mkv",
  ],
  [
    "Violet Evergarden - 01 - 13 MULTI [VOSTFR+VF][720p]",
    "Violet Evergarden - 05 MULTI [VOSTFR+VF][720p].mkv",
  ],
  ["Mob Psycho 100 - 01 - 12 + OAV VOSTFR [720p]", "Mob Psycho 100 - 05 VOSTFR [720p].mkv"],
  ["[Group] A Show - 1 - 12 VOSTFR [1080p]", "[Group] A Show - 5 VOSTFR [1080p].mkv"],
  ["[Group] A Show - 13 - 24 VOSTFR [1080p]", "[Group] A Show - 15 VOSTFR [1080p].mkv"],
  ["[Group] A Show - 001 - 220 BDRip", "[Group] A Show - 005 BDRip.mkv"],
  ["A Show Ep 01 - 12 VOSTFR [1080p]", "A Show Ep 05 VOSTFR [1080p].mkv"],
  ["[Group] A Show – 01 – 12 VOSTFR [1080p]", "[Group] A Show – 05 VOSTFR [1080p].mkv"],
  ["[Group] A Show - 01 - 12 & OAV [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show Ep 9 - Ep 12 [1080p]", "A Show Ep 10 [1080p].mkv"],
  ["[Group] A Show - 7 - 12 [1080p]", "[Group] A Show - 9 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 VOSTFR Night Edition", "[Group] A Show - 05 VOSTFR.mkv"],
  ["[Group] A Show - 01 - 13 Daybreak Arc [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 Yearbook Edition", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 Seconde Saison VOSTFR", "[Group] A Show - 05 VOSTFR.mkv"],
  ["[Group] A Show - 01 - 12 Anniversary Box [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12 Oreshura Box [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  // One episode is named first, and a range or a word for several comes after it. The first
  // three are on Nyaa, the files under them written for the test.
  [
    "Hunter x Hunter (1999) OVA1 Japanese DVD Release (Episodes 63-70)",
    "Hunter x Hunter - 65 [DVD].mkv",
  ],
  ["Hellsing Ultimate OVA 2006-2012 BDREMUX", "Hellsing Ultimate OVA 05 BDREMUX.mkv"],
  ["[Sosuke] Kaleido Star OVA's [1080p]", "[Sosuke] Kaleido Star OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA’s [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA (01-06) [1080p]", "[Group] A Show OVA 05 [1080p].mkv"],
  ["[Group] A Show OVA [01–06] [1080p]", "[Group] A Show OVA 05 [1080p].mkv"],
  ["[Group] A Show OVA (1-6) [1080p]", "[Group] A Show OVA 5 [1080p].mkv"],
  ["[Group] A Show OVA (01 - 06) [1080p]", "[Group] A Show OVA 05 [1080p].mkv"],
  ["[Group] A Show - 01 (01-12) [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show Ep 01 [1080p] (01~12)", "A Show Ep 05 [1080p].mkv"],
  ["[Group][A Show][01][01-12][1080p]", "[Group][A Show][05][1080p].mkv"],
  ["[Group] A Show OVA Collection [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA Collections [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["A.Show.OVA.Collection.1080p.BluRay.x264", "A.Show.OVA.2.1080p.BluRay.x264.mkv"],
  ["[Group] A Show OVA_Collection [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA - Collection [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA – Collection [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA (1-12) [1080p]", "[Group] A Show OVA 5 [1080p].mkv"],
  ["[Group] A Show - 05 (Complete Season)", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 26 [Complete Series] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show OVA [1080p] + Movie", "[Group] A Show OVA [1080p].mkv"],
  ["[Group] A Show OVA (BD 1080p) & Specials", "[Group] A Show OVA (BD 1080p).mkv"],
  ["[Group] A Show OVA [BD][1080p] + Movie", "[Group] A Show OVA [BD][1080p].mkv"],
  // The French OAV, with more beside it.
  ["[Group] A Show Saison 1 + OAV VOSTFR [1080p]", "[Group] A Show - 05 VOSTFR [1080p].mkv"],
  ["[Group] A Show OAVs VOSTFR [1080p]", "[Group] A Show OAV 2 VOSTFR [1080p].mkv"],
  ["A Show [OAV] [2 sur 2] [VOSTFR]", "A Show - OAV1.mkv"],
  // The words a French name joins an OAV with, or says several of them in.
  ["[Group] A Show Saison 1 et OAV VOSTFR", "[Group] A Show - 05 VOSTFR.mkv"],
  ["[Group] A Show Saison 1 avec OAV VOSTFR", "[Group] A Show - 05 VOSTFR.mkv"],
  ["[Group] A Show Saison 1 + 2 OAV VOSTFR", "[Group] A Show - 05 VOSTFR.mkv"],
  ["[Group] A Show Saison 1 + 13 OAV VOSTFR", "[Group] A Show - 05 VOSTFR.mkv"],
  ["[Group] A Show OAV 1 et 2 VOSTFR", "[Group] A Show OAV 2 VOSTFR.mkv"],
  ["[Group] A Show OAV 1 à 3 VOSTFR", "[Group] A Show OAV 2 VOSTFR.mkv"],
  ["[Group] A Show - Les OAV VOSTFR [1080p]", "[Group] A Show OAV 2 VOSTFR [1080p].mkv"],
  ["[Group] A Show - Les 3 OAV VOSTFR [1080p]", "[Group] A Show OAV 2 VOSTFR [1080p].mkv"],
  ["[Group] A Show - Les 12 OAV VOSTFR [1080p]", "[Group] A Show OAV 2 VOSTFR [1080p].mkv"],
  ["[Group] A Show - Intégrale des OAV [1080p]", "[Group] A Show OAV 2 [1080p].mkv"],
  ["[Group] A Show OAV (2 épisodes) VOSTFR", "[Group] A Show OAV 2 VOSTFR.mkv"],
  ["[Group] A Show - 01 à 12 VOSTFR [1080p]", "[Group] A Show - 05 VOSTFR [1080p].mkv"],
  // The same words in Italian, Spanish, German and Portuguese.
  ["[Group] A Show Stagione 1 e OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["[Group] A Show Stagione e OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["A Show 1ª Temporada e OVA [Legendado]", "A Show - 05 [Legendado].mkv"],
  ["A Show 1ª e OVA [Legendado]", "A Show - 05 [Legendado].mkv"],
  ["A Show 1ª e 2ª Temporadas e OVA [Legendado]", "A Show - 05 [Legendado].mkv"],
  ["[Group] A Show Serie TV e OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["[Group] A Show Serie e OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["[Group] A Show - Tutte le Stagioni e OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["A Show Série e OVA [Legendado]", "A Show - 05 [Legendado].mkv"],
  ["[Group] A Show Stagione 1 con OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["[Group] A Show OAV e Film [SUB ITA]", "[Group] A Show OAV [SUB ITA].mkv"],
  ["[Group] A Show - Tutti gli OAV [SUB ITA]", "[Group] A Show OAV 2 [SUB ITA].mkv"],
  ["[Group] A Show OAV (3 episodi) [SUB ITA]", "[Group] A Show OAV 2 [SUB ITA].mkv"],
  ["[Group] A Show Temporada 1 y OVA [Sub Español]", "[Group] A Show - 05 [Sub Español].mkv"],
  ["[Group] A Show OVA 1 y 2 [Sub Español]", "[Group] A Show OVA 2 [Sub Español].mkv"],
  ["[Group] A Show OVA (3 episodios) [Sub Español]", "[Group] A Show OVA 2 [Sub Español].mkv"],
  ["[Group] A Show Staffel 1 und OVA [GerSub]", "[Group] A Show - 05 [GerSub].mkv"],
  ["[Group] A Show Staffel 1 mit OVA [GerSub]", "[Group] A Show - 05 [GerSub].mkv"],
  ["[Group] A Show OVA 1 und 2 [GerSub]", "[Group] A Show OVA 2 [GerSub].mkv"],
  ["[Group] A Show OVA (3 Folgen) [GerSub]", "[Group] A Show OVA 2 [GerSub].mkv"],
  ["[Group] A Show Temporada 1 com OVA [Legendado]", "[Group] A Show - 05 [Legendado].mkv"],
  ["[Group] A Show OVA (3 episódios) [Legendado]", "[Group] A Show OVA 2 [Legendado].mkv"],
  // In Italian and Portuguese a lone "e" between two numbers is "and", not an episode's letter.
  ["[Group] A Show OVA 1 e 2 [SUB ITA]", "[Group] A Show OVA 2 [SUB ITA].mkv"],
  ["[Group] A Show OAV 1 e 2 [Legendado]", "[Group] A Show OAV 2 [Legendado].mkv"],
  ["[Group] A Show Stagione 1 e 2 [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["[Group] A Show Temporadas 1 e 2 [Legendado]", "[Group] A Show - 05 [Legendado].mkv"],
  ["[Group] A Show Stagione 1 e 2 + OAV [SUB ITA]", "[Group] A Show - 05 [SUB ITA].mkv"],
  ["A Show 1ª e 2ª Temporada Completa 720p Dublado", "A.Show.S02E05.720p.Dublado.mkv"],
  ["[Group]_A_Show_Stagione_1_e_2_[ITA]", "[Group]_A_Show_-_05_[ITA].mkv"],
];

for (const [torrent, file] of FILES_FROM_A_BATCH) {
  test(`a file under a torrent of several episodes is from a batch: ${torrent}`, () => {
    assert.equal(torrentio([torrent, file], file.split("/").pop()).fromBatch, true);
  });
}

// Both listed for Jujutsu Kaisen S3E05: one episode with other files beside it.
const ONE_EPISODE_TORRENTS: Array<[torrent: string, file: string]> = [
  [
    "Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai U2.0 Multi MKV Ver2 -Mesc",
    "Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc.mkv",
  ],
  [
    "Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale 2.0 Multi MKV -Mesc",
    "Jujutsu Kaisen - S03E05 - Passion - 2160p HDR Ai Upscale -Mesc.mkv",
  ],
  // Written for the test: the other ways a torrent names one episode.
  ["[Group] A Show - 52 [1080p]", "[Group] A Show - 52 [1080p] [70834558].mkv"],
  ["[Group] A Show - 1090v2 (1080p)", "[Group] A Show - 1090v2 (1080p) [70834558].mkv"],
  ["A Show Episode 5 1080p WEB-DL", "a.show.e05.1080p.mkv"],
  ["A.Show.E05.1080p.WEB-DL", "a.show.e05.1080p.mkv"],
  ["Episode 05 [1080p]", "Episode 05 [1080p].mkv"],
  ["A Show 3x05 1080p WEB-DL", "a.show.3x05.1080p.mkv"],
  ["A Show S00E16 (OVA) [1080p WEB]", "A Show - OVA [1080p WEB].mkv"],
  ["A Show S03E05 (52) [1080p]", "A Show - 52 [1080p].mkv"],
  ["[Group] A Show 100 - 05 [1080p]", "[Group] A Show 100 - 05 [1080p] [70834558].mkv"],
  // Two numbers that rise beside one episode's own code are no range of episodes.
  ["A Show S01E05 1-800-Missing 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A.Show.S01E05.1080p.WEB-DL.DTS-HD.MA.5.1-7.1", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 (2010-2013) 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - Part 1-2 1080p", "A.Show.S01E05.1080p.mkv"],
  // A picture's size after a dash is no end of a range.
  ["Jujutsu Kaisen - S03E05 - 1080p WEB 2.0 x265", "Jujutsu Kaisen - S03E05.mkv"],
  [
    "Boku no Hero Academia - Memories - S01E01 - 1080p WEB x264 -NanDesuKa",
    "Boku no Hero Academia - Memories - S01E01 - 1080p WEB x264 -NanDesuKa.mkv",
  ],
  ["[Group] A Show - 05 - 720p [AAC]", "[Group] A Show - 05 [720p].mkv"],
  ["A Show E05 - 4K HDR", "A.Show.E05.4K.mkv"],
  ["A Show S01E05 - 1080i HDTV", "A.Show.S01E05.1080i.mkv"],
  // A season, or a number in the show's name, before the episode's dash is no range.
  ["Shingeki no Kyojin Season 3 - 05 [1080p]", "Shingeki no Kyojin S3 - 05 [1080p].mkv"],
  ["Shingeki no Kyojin Season 3 - 02 [1080p]", "Shingeki no Kyojin S3 - 02 [1080p].mkv"],
  ["[SubsPlease] Kaiju No 8 - 09 (1080p)", "[SubsPlease] Kaiju No 8 - 09 (1080p) [A1B2C3D4].mkv"],
  ["[Group] A Show 2019-2024 - 05 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Part 2 - 05 [1080p]", "[Group] A Show Part 2 - 05 [1080p].mkv"],
  ["[Group] A Show Vol 2 - 05 [1080p]", "[Group] A Show Vol 2 - 05 [1080p].mkv"],
  // The number of a season written "S1" belongs to its letter: it starts no range.
  ["[Group] A Show S1 - 05 [1080p]", "[Group] A Show S1 - 05 [1080p].mkv"],
  ["[Group] A Show S01 - 05 [1080p]", "[Group] A Show S01 - 05 [1080p].mkv"],
  // The first season or part in French, Spanish and Portuguese, Italian and German.
  ["[Group] A Show Saison 1 - 05 VOSTFR", "[Group] A Show Saison 1 - 05 VOSTFR.mkv"],
  ["[Group] A Show Temporada 1 - 05 [1080p]", "[Group] A Show Temporada 1 - 05 [1080p].mkv"],
  ["[Group] A Show Stagione 1 - 05 [SUB ITA]", "[Group] A Show Stagione 1 - 05 [SUB ITA].mkv"],
  ["[Group] A Show Staffel 1 - 05 [GerSub]", "[Group] A Show Staffel 1 - 05 [GerSub].mkv"],
  ["[Group] A Show Partie 1 - 05 VOSTFR", "[Group] A Show Partie 1 - 05 VOSTFR.mkv"],
  ["[Group] A Show Parte 1 - 05 [1080p]", "[Group] A Show Parte 1 - 05 [1080p].mkv"],
  ["[Group] A Show Teil 1 - 05 [GerSub]", "[Group] A Show Teil 1 - 05 [GerSub].mkv"],
  ["Mob Psycho 100 III - 05 [1080p]", "Mob Psycho 100 III - 05 [1080p].mkv"],
  ["Re Zero - 2nd Season - 30 [1080p]", "Re Zero - 2nd Season - 30 [1080p].mkv"],
  // A number after "S01E05 -" that is no episode: a title, a bit depth, sound, a picture.
  ["Doctor Who S08E05 - 12th Doctor 1080p", "Doctor.Who.S08E05.1080p.mkv"],
  ["A Show S01E05 - 10bit 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 24 Hours 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 3 Days Later - 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 1st Contact 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 2.0 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 5.1 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 1080 WEB", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 03 [1080p]", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - S01E05 1080p", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 - 7.1 1080p", "A.Show.S01E05.1080p.mkv"],
  ["[Group] A Show - 05 - 7.1 1080p", "[Group] A Show - 05 [1080p].mkv"],
  ["A Show E05-05 [1080p]", "A.Show.E05.1080p.mkv"],
  ["A Show E05-03 [1080p]", "A.Show.E05.1080p.mkv"],
  ["[SubsPlease] Kaiju No 8 - 12 (1080p)", "[SubsPlease] Kaiju No 8 - 12 (1080p) [A1B2C3D4].mkv"],
  ["[Group] A Show Part 2 - 10 [1080p]", "[Group] A Show Part 2 - 10 [1080p].mkv"],
  ["[Group] A Show Vol. 2 - 10 [1080p]", "[Group] A Show Vol. 2 - 10 [1080p].mkv"],
  ["[Group] A Show Vol. 1 - 05 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show OVA – 02 [1080p]", "[Group] A Show OVA 02 [1080p].mkv"],
  [
    "[Erai-raws] Shingeki no Kyojin - The Final Season Part 1 - 05 [1080p]",
    "[Erai-raws] Shingeki no Kyojin - The Final Season Part 1 - 05 [1080p].mkv",
  ],
  ["[Group] A Show Vol 1 - 05 [1080p]", "[Group] A Show Vol 1 - 05 [1080p].mkv"],
  ["[Group] A Show Cour 1 - 05 [1080p]", "[Group] A Show Cour 1 - 05 [1080p].mkv"],
  ["[Group] A Show Book 1 - 05 [1080p]", "[Group] A Show Book 1 - 05 [1080p].mkv"],
  ["[Group] A Show Movie 1 - 05 [1080p]", "[Group] A Show Movie 1 - 05 [1080p].mkv"],
  [
    "[SubsPlease] Kidou Senshi Gundam 00 - 05 (1080p)",
    "[SubsPlease] Kidou Senshi Gundam 00 - 05 (1080p).mkv",
  ],
  ["[Group] A Show - 12 END [1080p]", "[Group] A Show - 12 END [1080p].mkv"],
  ["A Show 2 Episode 5 [1080p]", "A Show 2 Episode 5 [1080p].mkv"],
  ["A Show S01E05-1080p WEB", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05-12th Doctor", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 to 10bit", "A.Show.S01E05.1080p.mkv"],
  ["A Show E05 - 12 Hours", "A.Show.E05.1080p.mkv"],
  ["A Show E05 to E12x", "A.Show.E05.1080p.mkv"],
  // After a full code, a number after a spaced dash is the episode counted from the first season.
  ["A Show S02E05 - 17 [1080p]", "A.Show.S02E05.1080p.mkv"],
  ["A Show S02E05 – 17", "A.Show.S02E05.1080p.mkv"],
  ["[Group] A Show 2 - 05 [1080p]", "[Group] A Show 2 - 05 [1080p].mkv"],
  ["[Group] A Show 05 - 05 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Season 3 - 12 [1080p]", "[Group] A Show S3 - 12 [1080p].mkv"],
  ["[Group] A Show Season 3 - 2 [1080p]", "[Group] A Show Season 3 - 2 [1080p].mkv"],
  ["[Group] A Show Season 2 - 2 [1080p]", "[Group] A Show Season 2 - 2 [1080p].mkv"],
  ["[Group] A Show Season 01 - 05 [1080p]", "[Group] A Show Season 01 - 05 [1080p].mkv"],
  ["[Group] A Show Season 1 - 3v2 [1080p]", "[Group] A Show Season 1 - 3v2 [1080p].mkv"],
  ["[Group] A Show Season 1 - 3V2 [1080p]", "[Group] A Show Season 1 - 3V2 [1080p].mkv"],
  ["[Group] A Show S3 – 12 [1080p]", "[Group] A Show S3 – 12 [1080p].mkv"],
  ["[Group] A Show 86 - 05 [1080p]", "[Group] A Show 86 - 05 [1080p].mkv"],
  // An OVA, an OAD, an episode numbered the same at both ends.
  ["[Group] A Show OVA [1080p]", "[Group] A Show OVA [1080p] [70834558].mkv"],
  ["[Group] A Show - OVA 2 [1080p]", "[Group] A Show - OVA 2 [1080p] [70834558].mkv"],
  ["[Group] A Show OAD [1080p]", "[Group] A Show OAD [1080p] [70834558].mkv"],
  [
    "[HorribleSubs] Shingeki no Kyojin OVA - 04 [1080p]",
    "[HorribleSubs] Shingeki no Kyojin OVA - 04 [1080p].mkv",
  ],
  [
    "[Erai-raws] Tensei Shitara Slime Datta Ken OAD - 01 [1080p]",
    "[Erai-raws] Tensei Shitara Slime Datta Ken OAD - 01 [1080p].mkv",
  ],
  // A sequel's number before the dash, written unlike the episode's.
  [
    "[SubsPlease] Bungou Stray Dogs 5 - 10 (1080p)",
    "[SubsPlease] Bungou Stray Dogs 5 - 10 (1080p) [A1B2C3D4].mkv",
  ],
  [
    "[SubsPlease] Kono Subarashii Sekai ni Shukufuku wo! 3 - 11 (1080p)",
    "[SubsPlease] Kono Subarashii Sekai ni Shukufuku wo! 3 - 11 (1080p).mkv",
  ],
  // The episode in brackets of its own, or between underscores.
  [
    "[Nekomoe kissaten][Sousou no Frieren][05][1080p][JPSC]",
    "[Nekomoe kissaten][Sousou no Frieren][05][1080p][JPSC].mp4",
  ],
  [
    "[Sakurato] Sousou no Frieren [05][AVC-8bit 1080p AAC][CHS]",
    "[Sakurato] Sousou no Frieren [05][AVC-8bit 1080p AAC][CHS].mp4",
  ],
  ["[Group] Sousou no Frieren [05v2][1080p]", "[Group] Sousou no Frieren [05v2][1080p].mkv"],
  ["[Hi10]_A_Show_-_05_(BD_1080p)", "[Hi10]_A_Show_-_05_(BD_1080p).mkv"],
  ["[Hi10]_A_Show_Season_1_-_12_(BD_1080p)", "[Hi10]_A_Show_Season_1_-_12_(BD_1080p).mkv"],
  ["[Judas] Vinland Saga S2 - 05", "[Judas] Vinland Saga S2 - 05.mkv"],
  ["A Show E05a [1080p]", "A.Show.E05a.1080p.mkv"],
  // Written with an en dash, a version, a dot and a space.
  ["[Group] A Show S3 – 05 [1080p]", "[Group] A Show S3 – 05 [1080p] [70834558].mkv"],
  ["[Group] A Show – 05 [1080p]", "[Group] A Show – 05 [1080p] [70834558].mkv"],
  ["[Group] A Show - 05V2 [1080p]", "[Group] A Show - 05V2 [1080p].mkv"],
  ["[Group] A Show [05V2][1080p]", "[Group] A Show [05V2][1080p].mkv"],
  ["A Show E05v2 1080p WEB-DL", "A.Show.E05v2.1080p.mkv"],
  ["A Show Ep05v2 [1080p]", "A Show Ep05v2 [1080p].mkv"],
  ["A Show Ep. 5 [1080p]", "A Show Ep. 5 [1080p].mkv"],
  ["A Show E12.5 [1080p]", "A Show E12.5 [1080p].mkv"],
  ["A Show E.05 [1080p]", "A Show E.05 [1080p].mkv"],
  ["A Show E. 05 [1080p]", "A Show E. 05 [1080p].mkv"],
  ["A Show T03 E07 720p", "A Show T03 E07 720p.mkv"],
  // One episode's code outweighs a word for several in its title.
  ["A Show S01E05 Mission Complete 1080p WEB-DL", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01E05 1080p [Complete Subs]", "A.Show.S01E05.1080p.mkv"],
  ["A Show S01 E05 Mission Complete 1080p", "A.Show.S01E05.1080p.mkv"],
  // After an episode's code, a number that is not higher than the episode is no range's end.
  ["A Show S05E12 + 10 Minute Preview 1080p", "A.Show.S05E12.1080p.mkv"],
  // The file's own name, written every way the dash's episode can end.
  ["[Group] A Show - 05.mkv", "[Group] A Show - 05 [1080p] [70834558].mkv"],
  ["[Group] A Show - 05(1080p)", "[Group] A Show - 05 [1080p] [70834558].mkv"],
  ["[Group] A Show - 05[1080p]", "[Group] A Show - 05 [1080p] [70834558].mkv"],
  ["[DigiMaza] A Show Ep.05 720p", "[Group] A Show - 05 [1080p] [70834558].mkv"],
  ["[Group]_A_Show_Ep_05_[720p]", "[Group] A Show - 05 [1080p] [70834558].mkv"],
  // One episode's number outweighs "Complete" or "Batch" elsewhere in its name.
  ["[Group] A Show - 05 [Complete Subs] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show Ep 05 [Batch Fix] [1080p]", "[Group] A Show Ep 05 [1080p].mkv"],
  // A title after the episode's dash that starts with a number: a count of time, a number
  // with letters on it, or one written unlike the episode's.
  ["[Group] A Show - 05 - 24 Hours [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 30 Seconds [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 10 Minutes Left [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 12 Days Later [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 10 Nights [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 52 Weeks [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 12 Months [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 10 Years After [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 24 hour ramen [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 12th Doctor [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 10bit [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 100 Girlfriends [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 100 Girlfriends [1080p]", "[Group] A Show - 01 [1080p].mkv"],
  ["[Group] A Show - 5 - 12 Angry Men [1080p]", "[Group] A Show - 5 [1080p].mkv"],
  ["[Group] A Show - 5 - 12 Endless Summer [1080p]", "[Group] A Show - 5 [1080p].mkv"],
  ["[Group] A Show - 05 - 1st Contact [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 12.5 Special [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 7 Deadly Sins [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  // Two rising numbers after the episode that are no range of episodes: a date, sound, a
  // picture's size, a phone number, numbers written unlike each other.
  ["[Group] A Show - 05 [2024-01-15] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [DTS-HD MA 5.1-7.1]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [AAC 2.0-5.1] [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [720-1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [08-10bit]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 (1-800-Missing) [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [x264-10bit] [8-1080]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [1080p] [05-05]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [1080p] [12-05]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 [1080p] [E-AC3-5]", "[Group] A Show - 05 [1080p].mkv"],
  // Two season codes on a name with no OVA say nothing about it.
  ["[Group] Show S2 - 05 (S1 recap) [1080p]", "[Group] Show S2 - 05 [1080p].mkv"],
  ["Show Name S2 Ep06 DVD-RIP x264-S4L", "Show Name S2 Ep06 DVD-RIP x264-S4L.mkv"],
  // A number after a dash that starts a word or a title makes no range.
  ["[Group] Go-toubun - 05 - 5-toubun no Hanayome [1080p]", "[Group] Go-toubun - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 18+ [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 12a3 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 05 - 12vs13 [1080p]", "[Group] A Show - 05 [1080p].mkv"],
  ["[Group] A Show - 01 - 12v Fin [1080p]", "[Group] A Show - 01 [1080p].mkv"],
  // An OVA with nothing added behind its brackets, or with a word that is no collection.
  ["[Group] A Show OVA [1080p] [Dual Audio]", "[Group] A Show OVA [1080p].mkv"],
  ["[Group] A Show OVA (BD 1080p) [FLAC]", "[Group] A Show OVA (BD 1080p).mkv"],
  ["[Group] A Show OVA Collector's Cut [1080p]", "[Group] A Show OVA [1080p].mkv"],
  ["[Group] A Show OVA - The Sun and the Moon [1080p]", "[Group] A Show OVA [1080p].mkv"],
  ["[Group] A Show OVA [BD 1080p, FLAC] [Dual Audio]", "[Group] A Show OVA [BD 1080p].mkv"],
  // The French OAV is an OVA.
  ["[Group] A Show OAV [1080p]", "[Group] A Show OAV [1080p].mkv"],
  ["Steins.Gate.0.OAV01.VOSTFR.1080p", "Steins.Gate.0.OAV01.VOSTFR.1080p.mkv"],
  ["[Group] A Show - OAV 2 VOSTFR [1080p]", "[Group] A Show - OAV 2 VOSTFR [1080p].mkv"],
  // A letter or a word beside an OVA that joins nothing to it.
  ["[Group] A Show OVA E-Sub [1080p]", "[Group] A Show OVA E-Sub [1080p].mkv"],
  ["[Group] A Show OVA Yuri Edition [1080p]", "[Group] A Show OVA Yuri Edition [1080p].mkv"],
  ["[Group] A Show Anime OVA [1080p]", "[Group] A Show Anime OVA [1080p].mkv"],
  ["[Group] A Show OAV Etoile VOSTFR", "[Group] A Show OAV Etoile VOSTFR.mkv"],
  ["[Group] A Show OAV (épisode 2) VOSTFR", "[Group] A Show OAV (épisode 2) VOSTFR.mkv"],
  ["[Group] A Show OVA (1 episodio) [Sub Español]", "[Group] A Show OVA [Sub Español].mkv"],
  ["Dirty Pair OAV", "Dirty Pair OAV.mkv"],
  // A number after an OVA that is no second one: a year, the sound.
  ["[Group] A Show OVA 2019 [1080p]", "[Group] A Show OVA 2019 [1080p].mkv"],
  ["[Group] A Show OVA 2 5.1 [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA 2 10-bit [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA 2 10bit [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["[Group] A Show OVA 2 60 fps [1080p]", "[Group] A Show OVA 2 [1080p].mkv"],
  ["A Show OVA 9 1080p WEB-DL", "A Show OVA 9 1080p WEB-DL.mkv"],
  ["A Show OVA 1 2.0 AAC [1080p]", "A Show OVA 1 [1080p].mkv"],
  ["A Show OVA 1 2K HDR", "A Show OVA 1 2K HDR.mkv"],
  ["[Group] Hellsing Ultimate OVA (2006) 05 [1080p]", "[Group] Hellsing Ultimate OVA 05.mkv"],
  // A season's code that joins nothing to the OVA, or is a code of something else.
  ["[Group] A Shows1 + Matsuri OAV [1080p]", "[Group] A Show Matsuri OAV [1080p].mkv"],
  ["[Group] A Show Matsuri OAV [S2 + extras] [1080p]", "[Group] A Show Matsuri OAV.mkv"],
  ["[Group] Show S2 OVA [BS11 1080p]", "[Group] Show S2 OVA [BS11 1080p].mkv"],
  ["[Group] Show S02 OVA (S2 BD) [1080p]", "[Group] Show S02 OVA [1080p].mkv"],
  // A TV word that is no kind beside it, a TV with the OVA's own number after it, or a word
  // that only starts like a kind.
  ["[Group] A Show HDTV OVA [720p]", "[Group] A Show HDTV OVA [720p].mkv"],
  ["[Group] Hunter x Hunter TV OVA 01 [1080p]", "[Group] Hunter x Hunter OVA 01 [1080p].mkv"],
  ["[Group] A Show OVA Moviestar Edition [1080p]", "[Group] A Show OVA [1080p].mkv"],
  // The Japanese "e" ("to") before an OVA joins nothing to it.
  [
    "[Group] Youkoso Jitsuryoku Shijou Shugi no Kyoushitsu e OVA [1080p]",
    "[Group] Youkoso Jitsuryoku Shijou Shugi no Kyoushitsu e OVA [1080p].mkv",
  ],
  // Nor does an "e" after a word that only ends like a season's.
  ["A Show Lastagione e OAV [ITA]", "A Show Lastagione e OAV [ITA].mkv"],
];

for (const [torrent, file] of ONE_EPISODE_TORRENTS) {
  test(`a file under a torrent of one episode is not from a batch: ${torrent}`, () => {
    assert.equal(torrentio([torrent, file], file).fromBatch, false);
  });
}

test("a title can start with a count of time in the languages the names are written in", () => {
  const words = [
    "Second Minute Hour Day Night Week Month Year Hrs Mins Secs Min Sec AM PM O'Clock O’Clock",
    // The romanised Japanese "hours".
    "Jikan",
    "secondes heures jours nuits semaines mois ans années",
    "segundos minutos horas días dias noches noites semanas meses años anos",
    "Sekunden Minuten Stunden Tage Nächte Wochen Monate Jahre",
    "secondi minuti ore giorni notti settimane mesi anni",
  ].flatMap((language) => language.split(" "));
  for (const word of words) {
    const file = "[Group] A Show - 05 [1080p].mkv";
    for (const title of [`24 ${word}`, `24 ${word.toUpperCase()} [1080p]`, `24 ${word}, Part 2`]) {
      assert.equal(
        torrentio([`[Group] A Show - 05 - ${title}`, file], file).fromBatch,
        false,
        title,
      );
    }
  }
});

// Listed for Jujutsu Kaisen S3E05 with no file line under the name.
for (const [name, filename] of [
  [
    "[SubsPlease] Jujutsu Kaisen - 52 (1080p) [70834558].mkv",
    "[SubsPlease] Jujutsu Kaisen - 52 (1080p) [70834558].mkv",
  ],
  [
    "[EMBER] Jujutsu Kaisen S03E05 [1080p] [Dual Audio HEVC WEBRip DDP] (Jujutsu Kaisen: Shimetsu Kaiyuu Zenpen | The Culling Game Part 1)",
    "[EMBER] Jujutsu Kaisen S3 - 05.mkv",
  ],
  ["Jujutsu Kaisen - 52 UHDRip", "video.mkv"],
]) {
  test(`a source with no file line under its name is not from a batch: ${name}`, () => {
    assert.equal(torrentio([name], filename).fromBatch, false);
  });
}

// Torrentio leaves the file line out when the file is within 5% of the torrent's size, or when
// the file's path holds the torrent's name. Only the second can hide more episodes.
const noFileLine = (name: string, filename: string, fields: Record<string, unknown> = {}) =>
  parseStream({
    name: "Torrentio\n1080p",
    title: `${name}\n👤 18 💾 192.14 MB ⚙️ TorrentGalaxy`,
    behaviorHints: { filename },
    ...fields,
  } as Parameters<typeof parseStream>[0]).fromBatch;
// Torrentio with a debrid key set in its own settings: a link, no info hash, no file index.
const DEBRID = { name: "[RD+] Torrentio\n1080p", url: "https://example.invalid/resolve/a.mkv" };

for (const [name, filename] of [
  ["Chainsaw Man S01", "Chainsaw Man S01E05.mkv"],
  ["Chainsaw Man S01", "Chainsaw Man S01E01.mkv"],
  ["Breaking Bad", "Breaking Bad 3x07 - One Minute.mp4"],
  ["A Show Season 1", "A Show, Season 1 - 05.mkv"],
] as const) {
  test(`with no file line, a file whose name holds the torrent's is from a batch: ${filename}`, () => {
    assert.equal(noFileLine(name, filename, { fileIdx: 4 }), true, "at a file index past 0");
    assert.equal(noFileLine(name, filename, { fileIdx: 0 }), true, "the first file");
    assert.equal(noFileLine(name, filename), true, "no file index");
    assert.equal(noFileLine(name, filename, DEBRID), true, "a debrid row");
  });
}

test("with no file line, a file whose name does not hold the torrent's is nearly all of it", () => {
  for (const fileIdx of [0, 2, undefined]) {
    assert.equal(
      noFileLine("A Show - Temporada 1 [HDTV 720p][Cap.105]", "A Show 1x05 [HDTV 720p].mkv", {
        fileIdx,
      }),
      false,
      `one episode after a small file, at ${fileIdx}`,
    );
  }
  assert.equal(noFileLine("Chainsaw Man S01", "chainsaw.man.s01e05.mkv", DEBRID), false);
});

test("with no file line, a torrent of one episode, or a film, is not from a batch", () => {
  assert.equal(
    noFileLine("[Group] A Show - S03E05 [1080p]", "[Group] A Show - S03E05 [1080p].mkv", {
      fileIdx: 1,
    }),
    false,
    "one episode",
  );
  assert.equal(
    noFileLine("Dune Part Two 2024 1080p WEB-DL", "Dune Part Two 2024 1080p WEB-DL.mkv", {
      fileIdx: 1,
    }),
    false,
    "a film after its sample",
  );
  assert.equal(
    noFileLine("Chainsaw Man S01", "Chainsaw Man S01 Extras.mkv", { fileIdx: 4 }),
    false,
    "a file that names no episode",
  );
  const cut = "[SubsPlease] Tensei Shitara Slime Datta Ken Season 3 Kanketsu He";
  assert.equal(cut.length, 64);
  assert.equal(
    noFileLine(cut, `${cut} - 05 (1080p) [A1B2C3D4].mkv`, { fileIdx: 0 }),
    false,
    "a name cut at 64 characters",
  );
});

test("with no file line, a name longer or shorter than a site cuts at is whole", () => {
  for (const [length, pack] of [
    [70, "Tensei Shitara Slime Datta Ken 3rd Season [BD 1080p HEVC] [Dual-Audio]"],
    [65, "Tensei Shitara Slime Datta Ken 3rd Season [BD 1080p] [Dual-Audio]"],
    [62, "Tensei Shitara Slime Datta Ken 3rd Season [1080p] [Dual-Audio]"],
  ] as const) {
    assert.equal(pack.length, length);
    assert.equal(noFileLine(pack, `${pack} - 05.mkv`), true, `${length} characters`);
  }
});

test("with no file line, a name cut before a space comes one character shorter", () => {
  const whole =
    "[Erai-raws] Otome Game no Hametsu Flag shika Nai Akuyaku Reijou ni Tensei shiteshimatta - 05 [1080p]";
  const cut = whole.slice(0, 64).trim();
  assert.equal(cut.length, 63);
  assert.equal(noFileLine(cut, `${whole}.mkv`, { fileIdx: 0 }), false);
  // The older reader takes it for no pack either, so the row shows no Batch.
  assert.equal(torrentio([cut]).seasonPack, false);
});

test("a file line is found however the lines are written", () => {
  const read = (fields: Record<string, string>) =>
    parseStream({
      name: "Other\n1080p",
      infoHash: "a".repeat(40),
      ...fields,
    } as Parameters<typeof parseStream>[0]).fromBatch;
  const [torrent, file] = [
    "[Group] A Show Season 3 [1080p]",
    "[Group] A Show - S03E05 [1080p].mkv",
  ];
  assert.equal(
    read({ title: `${torrent}\r\n${file}\r\n👤 35 💾 1.41 GB ⚙️ NyaaSi` }),
    true,
    "Windows line ends",
  );
  assert.equal(read({ title: `  ${torrent}  \n  ${file}  ` }), true, "spaces around");
  assert.equal(read({ title: `${torrent}\n\n${file}` }), true, "a blank line between");
  assert.equal(read({ title: "", description: `${torrent}\n${file}` }), true, "an empty title");
  assert.equal(read({ title: `${torrent}\n${file}.part` }), false, "no video file");
});

test("every kind of video file Torrentio lists is a file line", () => {
  for (const kind of ["ogm", "flv", "mpeg", "mts", "3gp", "3g2", "mpe", "mpv", "MKV"]) {
    const file = `[Group] A Show - 05 [DVD].${kind}`;
    assert.equal(torrentio(["[Group] A Show Season 1 [DVD]", file], file).fromBatch, true, kind);
  }
  for (const kind of ["srt", "ass", "nfo", "jpg", "txt"]) {
    const file = `[Group] A Show - 05 [DVD].${kind}`;
    assert.equal(torrentio(["[Group] A Show Season 1 [DVD]", file]).fromBatch, false, kind);
  }
});

test("a whole pack with no file named stays a pack and is not a file from a batch", () => {
  const pack = torrentio(["[Group] Jujutsu Kaisen S3 [1080p]"]);
  assert.equal(pack.seasonPack, true);
  assert.equal(pack.fromBatch, false);
});

test("a second line that is not a file name does not make a batch", () => {
  const stream = parseStream({
    name: "Torrentio\n1080p",
    title: "[Group] A Show Season 3 [1080p]\nDubbed / Dual Audio\n👤 35 💾 1.41 GB ⚙️ NyaaSi",
  } as Parameters<typeof parseStream>[0]);
  assert.equal(stream.fromBatch, false);
});

test("lines that an add-on labels with a picture are not read as torrent and file", () => {
  const stream = parseStream({
    name: "Other\n1080p",
    description: "🎬 A Show (2020)\n📄 A.Show.S03E05.1080p.WEB-DL.mkv\n💾 1.41 GB",
    infoHash: "a".repeat(40),
  } as Parameters<typeof parseStream>[0]);
  assert.equal(stream.fromBatch, false);
});

test("a picture on either line means the lines are not torrent and file", () => {
  const read = (description: string, filename?: string) =>
    parseStream({
      name: "Other\n1080p",
      description,
      infoHash: "a".repeat(40),
      behaviorHints: filename ? { filename } : undefined,
    } as Parameters<typeof parseStream>[0]).fromBatch;
  assert.equal(read("🎬 A Show S03\nA.Show.S03E05.1080p.WEB-DL.mkv\n💾 1.41 GB"), false, "first");
  assert.equal(read("A Show S03\n📄 A.Show.S03E05.1080p.WEB-DL.mkv\n💾 1.41 GB"), false, "second");
  assert.equal(read("A Show S03\nA.Show.S03E05.1080p.WEB-DL.mkv\n💾 1.41 GB"), true, "neither");
  // The line counts before a file name the add-on gives beside it.
  assert.equal(
    read("A Show S03\n📄 A.Show.S03E05.1080p.WEB-DL.mkv\n💾 1.41 GB", "A Show S03E05.mkv"),
    false,
    "second, with a file name",
  );
});

test("two such lines of a source that is not a torrent do not make a batch", () => {
  const stream = parseStream({
    name: "Other\n1080p",
    description: "A Show\nA.Show.S03E05.1080p.WEB-DL.mkv\n1.41 GB",
  } as Parameters<typeof parseStream>[0]);
  assert.equal(stream.fromBatch, false);
});

test("an add-on that writes the two lines in its description is read the same way", () => {
  const stream = parseStream({
    name: "Other\n1080p",
    description: "[Group] A Show Season 3 [1080p]\n[Group] A Show - S03E05 [1080p].mkv\n💾 1.41 GB",
    infoHash: "a".repeat(40),
  } as Parameters<typeof parseStream>[0]);
  assert.equal(stream.fromBatch, true);
});

test("a season's code beside an OVA brings it along only when joined to it or to another", () => {
  const fromBatch = (name: string) => torrentio([name, "[Group] A Show - OVA.mkv"]).fromBatch;
  assert.equal(fromBatch("[Group] A Show S01 OVA [1080p]"), false);
  assert.equal(fromBatch("[Group] A Show S2 OVA (S2) [1080p]"), false);
  assert.equal(fromBatch("[Group] A Show S01 & OVA [1080p]"), true);
  assert.equal(fromBatch("[Group] A Show OVA (S1 S2) [1080p]"), true);
});

test("an add-on that keeps the commas in a torrent's name is read by them too", () => {
  const read = (name: string, file: string) =>
    parseStream({
      name: "Other\n1080p",
      description: `${name}\n${file}\n💾 1.41 GB`,
      infoHash: "a".repeat(40),
    } as Parameters<typeof parseStream>[0]).fromBatch;
  assert.equal(read("[Group] A Show TV, OVA [1080p]", "[Group] A Show - 05 [1080p].mkv"), true);
  assert.equal(read("[Group] A Show OVA, Movies [1080p]", "[Group] A Show - OVA.mkv"), true);
  assert.equal(read("[Group] A Show OVA 1, 2 [1080p]", "[Group] A Show - OVA 2.mkv"), true);
  assert.equal(read("A Show 1ª  e OVA [Legendado]", "A Show - 05 [Legendado].mkv"), true);
  // A comma after a dash's number starts a title: one episode.
  assert.equal(
    read("[Group] A Show - 05 - 12, The Return [1080p]", "[Group] A Show - 05 [1080p].mkv"),
    false,
  );
  // Torrentio sends that name without its comma, as it sends "- 01 - 12 VOSTFR".
  assert.equal(
    torrentio(["[Group] A Show - 05 - 12, The Return [1080p]", "[Group] A Show - 05.mkv"])
      .fromBatch,
    true,
  );
});

test("a file from a batch is not turned into a whole pack", () => {
  const [torrent, file] = FILES_FROM_A_BATCH[0];
  assert.equal(torrentio([torrent, file], file).seasonPack, false);
});

// With no file under a torrent's name, parse-torrent-title and episode-span read its episode
// and parseSeasonPack whether it is a pack; with a file, this reader decides. Where the older
// readers find one episode or a pack, this one must agree but for the names listed, each a
// known misread of theirs. A fix on either side shows up here.
test("the two readers of a torrent's name part only on names one of them is known to misread", () => {
  // The episode readers take a range's first number, a picture's size, the first of
  // several codes, or a note's "ep11" as the one episode.
  const readAsOneEpisode = [
    "[Group] A Show (Ep 01 - 12) [1080p]",
    "[Anime Time] Jujutsu Kaisen (Season 1 2 3 & Fixed S03E05 S03E06 + Movie) [BD] [Dual Audio][1080p][HEVC 10bit x265][OPUS][Eng Sub] [Batch]",
    "[Almighty] Chainsaw Man Vol.2 [BD 1920x1080 x264 10bit FLAC][Multi Subs]",
    "[Majasato]MyHeroAcademia_S1_Vol1[German+Japanese_Dual_Audio][EP_1-5][DVD]",
    "[AntBnecn] My Hero Academia S00E16-E19 (Memories OVA) [1080p WEB]",
    "Breaking.Bad S01E01-S05E16",
    "A Show S03 Episode 1 thru 13 1080p",
    "A Show S01E01 S01E02 S01E03 1080p",
    "A Show S03E01 thru E13 1080p",
    "A Show S01 E01~E12 1080p",
    "A Show Season 1 720x480 DVDRip",
    "A Show S01E01+E02+E03 1080p",
    "A Show S01E01 – E12 1080p",
    "A Show S01E01 to E12 WEB-DL",
    "A Show S03E01 through E13 1080p",
    "A Show Ep 01 - 12 [1080p]",
    "A Show Season 1 Ep 1 - Ep 12",
    "A Show S01E01 ~ 12 WEB-DL",
    "A Show Ep 01 - 12 VOSTFR [1080p]",
    "A Show Ep 9 - Ep 12 [1080p]",
    "A Show Ep 01 [1080p] (01~12)",
    "A Show Episode 1072 ~ 1075 1080p",
    "Quan Zhi Fa Shi S6 - 1-12 - Full-Time Magister V2 (ep11 replaced)",
    "Quan Zhi Fa Shi S6 - 1–12 - Full-Time Magister V2 (ep11 replaced)",
    "Quan Zhi Fa Shi S6 - 1~12 - Full-Time Magister V2 (ep11 replaced)",
  ];
  // parseSeasonPack reads any two rising numbers around a dash as a range.
  const readAsPack = [
    "[Erai-raws] Shingeki no Kyojin - The Final Season Part 1 - 05 [1080p]",
    "[Group] A Show Vol 1 - 05 [1080p]",
    "[Group] A Show Cour 1 - 05 [1080p]",
    "[Group] A Show Book 1 - 05 [1080p]",
    "[Group] A Show Movie 1 - 05 [1080p]",
    "[SubsPlease] Kidou Senshi Gundam 00 - 05 (1080p)",
    "[SubsPlease] Bungou Stray Dogs 5 - 10 (1080p)",
    "[SubsPlease] Kono Subarashii Sekai ni Shukufuku wo! 3 - 11 (1080p)",
    "[Group] A Show Part 2 - 05 [1080p]",
    "[Group] A Show Vol 2 - 05 [1080p]",
    "[Group] A Show Temporada 1 - 05 [1080p]",
    "[Group] A Show Stagione 1 - 05 [SUB ITA]",
    "[Group] A Show Staffel 1 - 05 [GerSub]",
    "[Group] A Show Partie 1 - 05 VOSTFR",
    "[Group] A Show Parte 1 - 05 [1080p]",
    "[Group] A Show Teil 1 - 05 [GerSub]",
    "[Group] A Show 2 - 05 [1080p]",
    "[Group] A Show Part 2 - 10 [1080p]",
    "[Group] A Show Vol. 1 - 05 [1080p]",
    "[Group] A Show Vol. 2 - 10 [1080p]",
    "[SubsPlease] Kaiju No 8 - 12 (1080p)",
    "[Group] A Show - 05 - 7.1 1080p",
    "[Group] A Show - 05 - 24 Hours [1080p]",
    "[Group] A Show - 05 - 30 Seconds [1080p]",
    "[Group] A Show - 05 - 10 Minutes Left [1080p]",
    "[Group] A Show - 05 - 12 Days Later [1080p]",
    "[Group] A Show - 05 - 10 Nights [1080p]",
    "[Group] A Show - 05 - 52 Weeks [1080p]",
    "[Group] A Show - 05 - 12 Months [1080p]",
    "[Group] A Show - 05 - 10 Years After [1080p]",
    "[Group] A Show - 05 - 24 hour ramen [1080p]",
    "[Group] A Show - 05 - 100 Girlfriends [1080p]",
    "[Group] A Show - 01 - 100 Girlfriends [1080p]",
    "[Group] A Show - 5 - 12 Angry Men [1080p]",
    "[Group] A Show - 5 - 12 Endless Summer [1080p]",
    "[Group] A Show - 05 - 12.5 Special [1080p]",
    "[Group] A Show - 05 - 7 Deadly Sins [1080p]",
    "[Group] A Show - 05 [DTS-HD MA 5.1-7.1]",
    "[Group] A Show - 05 [AAC 2.0-5.1] [1080p]",
    "[Group] A Show - 05 (1-800-Missing) [1080p]",
    "[Group] A Show - 05 - 18+ [1080p]",
    // It also reads a season's code with no episode, or two of them, as whole seasons.
    "[Group] A Show Matsuri OAV [S2 + extras] [1080p]",
    "[Group] Show S2 OVA [BS11 1080p]",
    "[Group] Show S02 OVA (S2 BD) [1080p]",
    "[Group] Show S2 - 05 (S1 recap) [1080p]",
  ];
  const parted: string[] = [];
  for (const [torrent] of [...FILES_FROM_A_BATCH, ...ONE_EPISODE_TORRENTS]) {
    const alone = torrentio([torrent]);
    const oneEpisode =
      !alone.seasonPack && alone.episode != null && alone.episodeEnd === alone.episode;
    const fromBatch = torrentio([torrent, "A.Show.S01E05.mkv"]).fromBatch;
    if ((oneEpisode && fromBatch) || (alone.seasonPack && !fromBatch)) parted.push(torrent);
  }
  assert.deepEqual(parted.sort(), [...readAsOneEpisode, ...readAsPack].sort());
});

test("both filename hints identify an episode inside a season torrent", () => {
  for (const key of ["filename", "fileName"]) {
    const stream = parseStream({
      title: "Chainsaw Man S01",
      infoHash: "a".repeat(40),
      behaviorHints: { [key]: "Chainsaw Man S01E05.mkv" },
    } as Parameters<typeof parseStream>[0]);
    assert.equal(stream.fromBatch, true, key);
  }
});
