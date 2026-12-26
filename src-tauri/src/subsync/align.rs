//! Auto sync entry points: line a downloaded subtitle up with the subtitles built into the video,
//! or with the speech in its audio.
use std::collections::HashMap;
use std::time::{Duration, Instant};

use futures_util::{stream, StreamExt};

use super::timing_align::{self, Reference, Segment};
use super::{analysis_control, torrent_sync, url_guard, vad, vad_silero};
use crate::indexed_mkv_subtitles::{timings, TrackTiming};

const SUBTITLE_SHIFT_SEC: f32 = 120.0;
const SPEECH_SHIFT_SEC: f32 = 60.0;
const INDEX_DEADLINE: Duration = Duration::from_secs(20);
const MIN_TRACK_LINES: usize = 40;
const MAX_TRACKS: usize = 8;
/// Used when the file does not say how long a line stays up.
const GUESSED_LINE_SEC: f32 = 3.0;

const SAMPLE_SEC: f32 = 30.0;
const ROUNDS: usize = 3;
const SAMPLES_PER_ROUND: usize = 6;
const MIN_SAMPLES: usize = 4;
const PARALLEL_READS: usize = 3;
const FRAME_SEC: f32 = vad_silero::WIN as f32 / vad::SR as f32;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlignOut {
    /// "matched", "different" (nothing fits), or "unavailable" (nothing to compare with).
    pub status: &'static str,
    pub segments: Vec<Segment>,
    pub score: f32,
    pub lead: f32,
    pub track_language: Option<String>,
    pub heard_sec: f32,
    /// How much of the film lies between the first and last thing compared, 0 to 1.
    pub span: f32,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentFile {
    info_hash: String,
    file_idx: usize,
}

impl AlignOut {
    fn empty(status: &'static str) -> Self {
        Self {
            status,
            segments: Vec::new(),
            score: 0.0,
            lead: 0.0,
            track_language: None,
            heard_sec: 0.0,
            span: 0.0,
        }
    }
}

fn valid_cues(cues: &[[f32; 2]]) -> Vec<(f32, f32)> {
    let mut out: Vec<(f32, f32)> = cues
        .iter()
        .map(|c| (c[0], c[1]))
        .filter(|(a, b)| a.is_finite() && b.is_finite() && *a >= 0.0 && b > a)
        .collect();
    out.sort_by(|a, b| a.0.total_cmp(&b.0));
    out
}

/// Image subtitles index "show" and "clear" events alike, so either half may be the lines.
fn intervals(track: &TrackTiming) -> Vec<Vec<(f32, f32)>> {
    let entries = &track.entries;
    let next = |i: usize| entries.get(i + 1).map_or(f32::MAX, |e| e.0);
    let known = entries.iter().filter(|e| e.1.is_some()).count();
    if track.image && known * 2 < entries.len() {
        return (0..2)
            .map(|first| {
                (first..entries.len())
                    .step_by(2)
                    .map(|i| (entries[i].0, next(i).min(entries[i].0 + 8.0)))
                    .collect()
            })
            .collect();
    }
    vec![(0..entries.len())
        .map(|i| {
            let (start, shown) = entries[i];
            let end = shown.map_or_else(
                || (start + GUESSED_LINE_SEC).min(next(i)),
                |s| start + s.min(30.0),
            );
            (start, end)
        })
        .collect()]
}

pub(crate) fn align_tracks(
    tracks: &[TrackTiming],
    cues: &[(f32, f32)],
    duration_sec: f32,
) -> AlignOut {
    let mut usable: Vec<&TrackTiming> = tracks
        .iter()
        .filter(|t| {
            let span = t.entries.last().map_or(0.0, |e| e.0) - t.entries.first().map_or(0.0, |e| e.0);
            t.entries.len() >= MIN_TRACK_LINES && span >= duration_sec * 0.4
        })
        .collect();
    if usable.is_empty() {
        return AlignOut::empty("unavailable");
    }
    // Text tracks first, then the most complete ones.
    usable.sort_by_key(|t| (t.image, std::cmp::Reverse(t.entries.len())));
    let mut best = AlignOut::empty("different");
    for track in usable.into_iter().take(MAX_TRACKS) {
        for lines in intervals(track) {
            let reference = Reference::new(&lines, &[(0.0, duration_sec)], duration_sec);
            let Some(found) =
                timing_align::align_to_subtitle(&reference, cues, SUBTITLE_SHIFT_SEC)
            else {
                continue;
            };
            if found.ncc <= best.score {
                continue;
            }
            let reliable = found.is_reliable();
            if best.status == "matched" && !reliable {
                continue;
            }
            best = AlignOut {
                status: if reliable { "matched" } else { "different" },
                segments: if reliable { found.segments } else { Vec::new() },
                score: found.ncc,
                lead: found.starts,
                track_language: track.language.clone(),
                heard_sec: 0.0,
                span: 1.0,
            };
        }
        if best.status == "matched" && best.score >= 0.7 {
            break;
        }
    }
    best
}

#[tauri::command]
pub async fn subsync_align_builtin(
    app: tauri::AppHandle,
    source: String,
    headers: Option<HashMap<String, String>>,
    cues: Vec<[f32; 2]>,
    duration_sec: f32,
    session_id: Option<String>,
) -> Result<AlignOut, String> {
    let (source, headers) = resolve(&app, source, headers).await?;
    let cues = valid_cues(&cues);
    if !duration_sec.is_finite() || !(60.0..=86_400.0).contains(&duration_sec) || cues.is_empty() {
        return Ok(AlignOut::empty("unavailable"));
    }
    let read = tokio::time::timeout(INDEX_DEADLINE, timings(&source, Some(&headers)));
    let Ok(Some(tracks)) = analysis_control::run(session_id.as_deref(), read).await? else {
        return Ok(AlignOut::empty("unavailable"));
    };
    tokio::task::spawn_blocking(move || align_tracks(&tracks, &cues, duration_sec))
        .await
        .map_err(|_| "subsync-align-failed".to_string())
}

/// Samples spread over the readable parts, ordered so that every round covers all of them.
fn sample_starts(ranges: &[(f32, f32)]) -> Vec<Vec<f32>> {
    let step = SAMPLE_SEC * 1.1;
    let slots: Vec<f32> = ranges
        .iter()
        .flat_map(|&(from, to)| {
            let count = ((to - from - SAMPLE_SEC) / step).floor();
            let count = if count < 0.0 { 0 } else { count as usize + 1 };
            let slack = (to - from - SAMPLE_SEC) - step * (count.max(1) - 1) as f32;
            (0..count).map(move |i| from + slack / 2.0 + step * i as f32)
        })
        .collect();
    let most = ROUNDS * SAMPLES_PER_ROUND;
    let count = slots.len().min(most);
    let pick = |i: usize| match count {
        0 | 1 => slots[i],
        _ => slots[i * (slots.len() - 1) / (count - 1)],
    };
    (0..ROUNDS)
        .map(|round| (round..count).step_by(ROUNDS).map(pick).collect())
        .collect()
}

/// Links made by Harbor's own proxy are checked and read at their real address.
async fn resolve(
    app: &tauri::AppHandle,
    url: String,
    headers: Option<HashMap<String, String>>,
) -> Result<(String, HashMap<String, String>), String> {
    use tauri::Manager;
    let proxy = app
        .try_state::<crate::stream_proxy::ProxyState>()
        .map(|state| state.inner().clone());
    let found = match proxy {
        Some(proxy) => proxy.upstream(&url).await,
        None => None,
    };
    let (url, headers) = found.unwrap_or((url, headers.unwrap_or_default()));
    url_guard::validate_media_url(&url, true)?;
    Ok((url, headers))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn subsync_align_speech(
    app: tauri::AppHandle,
    url: String,
    headers: Option<HashMap<String, String>>,
    cues: Vec<[f32; 2]>,
    duration_sec: f32,
    map_spec: Option<String>,
    budget_sec: Option<f32>,
    torrent: Option<TorrentFile>,
    session_id: Option<String>,
) -> Result<AlignOut, String> {
    if !crate::transcode::ffmpeg_present() {
        return Err("ffmpeg-unavailable".into());
    }
    let (url, headers) = resolve(&app, url, headers).await?;
    let cues = valid_cues(&cues);
    if !duration_sec.is_finite() || !(120.0..=86_400.0).contains(&duration_sec) || cues.len() < 20 {
        return Ok(AlignOut::empty("unavailable"));
    }
    // Reading a torrent anywhere else would pull pieces ahead of the ones playback needs.
    let ranges = match &torrent {
        Some(t) => torrent_sync::downloaded_ranges(&t.info_hash, t.file_idx, duration_sec)
            .unwrap_or_default(),
        None => vec![(duration_sec * 0.03, duration_sec * 0.94)],
    };
    let map = url_guard::safe_map_spec(map_spec.as_deref());
    let deadline =
        Instant::now() + Duration::from_secs_f32(budget_sec.unwrap_or(60.0).clamp(10.0, 180.0));
    let work = async {
        let mut heard: Vec<(f32, Vec<f32>)> = Vec::new();
        let mut result = AlignOut::empty("unavailable");
        for round in sample_starts(&ranges) {
            let mut reads = stream::iter(round)
                .map(|start| {
                    let (url, headers, map) = (&url, &headers, &map);
                    async move {
                        let pcm = vad::decode_pcm(url, headers, start, SAMPLE_SEC, map).await?;
                        let speech = tokio::task::spawn_blocking(move || vad_silero::probs(&pcm))
                            .await
                            .map_err(|_| "speech-detector-failed".to_string())?;
                        Ok::<_, String>((start, speech))
                    }
                })
                .buffer_unordered(PARALLEL_READS);
            let mut out_of_time = false;
            loop {
                let left = deadline.saturating_duration_since(Instant::now());
                match tokio::time::timeout(left, reads.next()).await {
                    Ok(Some(Ok(sample))) if !sample.1.is_empty() => heard.push(sample),
                    Ok(Some(_)) => {}
                    Ok(None) => break,
                    Err(_) => {
                        out_of_time = true;
                        break;
                    }
                }
            }
            let heard_sec: f32 = heard.iter().map(|h| h.1.len() as f32 * FRAME_SEC).sum();
            if heard.len() >= MIN_SAMPLES {
                let reference = Reference::from_speech(&heard, FRAME_SEC, duration_sec);
                if let Some(peak) = timing_align::global_peak(&reference, &cues, SPEECH_SHIFT_SEC) {
                    let reliable = peak.is_reliable(heard_sec);
                    let first = heard.iter().map(|h| h.0).fold(f32::MAX, f32::min);
                    let last = heard.iter().map(|h| h.0).fold(0.0, f32::max) + SAMPLE_SEC;
                    result = AlignOut {
                        status: if reliable { "matched" } else { "different" },
                        segments: if reliable {
                            vec![Segment {
                                from_sec: 0.0,
                                to_sec: f32::MAX,
                                offset_sec: peak.offset_sec,
                                ratio: peak.ratio,
                            }]
                        } else {
                            Vec::new()
                        },
                        score: peak.ncc,
                        lead: peak.margin,
                        track_language: None,
                        heard_sec,
                        span: (last - first) / duration_sec,
                    };
                    if reliable {
                        break;
                    }
                }
            }
            if out_of_time {
                break;
            }
        }
        result
    };
    analysis_control::run(session_id.as_deref(), work).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Dialogue-like timing: irregular lines and pauses, repeatable.
    fn film(seed: u64, minutes: f32) -> Vec<(f32, f32)> {
        let mut state = seed;
        let mut next = move || {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (state >> 40) as f32 / (1u64 << 24) as f32
        };
        let (mut at, mut out) = (20.0, Vec::new());
        while at < minutes * 60.0 - 30.0 {
            let len = 1.0 + next() * 3.5;
            out.push((at, at + len));
            let pause = next();
            at += len + if pause > 0.85 { 6.0 + next() * 25.0 } else { 0.1 + pause * 3.0 };
        }
        out
    }

    fn track(lines: &[(f32, f32)], with_length: bool, image: bool) -> TrackTiming {
        TrackTiming {
            language: Some("jpn".into()),
            image,
            entries: lines
                .iter()
                .map(|&(a, b)| (a, with_length.then_some(b - a)))
                .collect(),
        }
    }

    #[test]
    fn a_late_subtitle_lines_up_with_a_built_in_one() {
        let lines = film(7, 45.0);
        let late: Vec<_> = lines.iter().map(|&(a, b)| (a + 3.4, b + 3.4)).collect();
        for with_length in [true, false] {
            let out = align_tracks(&[track(&lines, with_length, false)], &late, 2700.0);
            assert_eq!(out.status, "matched");
            assert_eq!(out.segments.len(), 1);
            assert!((out.segments[0].offset_sec + 3.4).abs() < 0.15, "{:?}", out.segments);
        }
    }

    #[test]
    fn a_cut_gets_its_own_correction() {
        let lines = film(11, 60.0);
        // The downloaded subtitle was made for a version with 20 s more in the middle.
        let other: Vec<_> = lines
            .iter()
            .map(|&(a, b)| if a > 1800.0 { (a + 20.0, b + 20.0) } else { (a, b) })
            .collect();
        let out = align_tracks(&[track(&lines, true, false)], &other, 3600.0);
        assert_eq!(out.status, "matched");
        assert_eq!(out.segments.len(), 2, "{:?}", out.segments);
        assert!(out.segments[0].offset_sec.abs() < 0.15);
        assert!((out.segments[1].offset_sec + 20.0).abs() < 0.15);
    }

    #[test]
    fn image_subtitles_with_show_and_clear_events_are_usable() {
        let lines = film(13, 45.0);
        let mut image = track(&[], false, true);
        image.entries = lines.iter().flat_map(|&(a, b)| [(a, None), (b, None)]).collect();
        let late: Vec<_> = lines.iter().map(|&(a, b)| (a + 5.0, b + 5.0)).collect();
        let out = align_tracks(&[image], &late, 2700.0);
        assert_eq!(out.status, "matched");
        assert!((out.segments[0].offset_sec + 5.0).abs() < 0.15);
    }

    #[test]
    fn a_subtitle_for_another_film_is_refused() {
        for seed in 20..30 {
            let out = align_tracks(
                &[track(&film(seed, 90.0), true, false)],
                &film(seed + 100, 90.0),
                5400.0,
            );
            assert_eq!(out.status, "different", "seed {seed}");
            assert!(out.segments.is_empty());
        }
    }

    #[test]
    fn signs_only_tracks_are_not_a_reference() {
        let lines = film(5, 45.0);
        let out = align_tracks(&[track(&lines[..20], true, false)], &lines, 2700.0);
        assert_eq!(out.status, "unavailable");
    }

    fn speech(lines: &[(f32, f32)], rounds: &[Vec<f32>]) -> Vec<(f32, Vec<f32>)> {
        rounds
            .iter()
            .flatten()
            .map(|&start| {
                let frames = (SAMPLE_SEC / FRAME_SEC) as usize;
                let probs = (0..frames)
                    .map(|i| {
                        let at = start + i as f32 * FRAME_SEC;
                        let on = lines.iter().any(|l| at >= l.0 + 0.1 && at < l.1 - 0.3);
                        if on { 0.9 } else { 0.05 }
                    })
                    .collect();
                (start, probs)
            })
            .collect()
    }

    #[test]
    fn a_few_minutes_of_speech_place_a_whole_film() {
        let lines = film(17, 120.0);
        let rounds = sample_starts(&[(216.0, 6768.0)]);
        let heard = speech(&lines, &rounds);
        let heard_sec = heard.len() as f32 * SAMPLE_SEC;
        let reference = Reference::from_speech(&heard, FRAME_SEC, 7200.0);
        let late: Vec<_> = lines.iter().map(|&(a, b)| (a + 7.5, b + 7.5)).collect();
        let peak = timing_align::global_peak(&reference, &late, SPEECH_SHIFT_SEC).unwrap();
        assert!(peak.is_reliable(heard_sec), "{peak:?}");
        assert!((peak.offset_sec + 7.5).abs() < 0.3, "{peak:?}");
        let other = timing_align::global_peak(&reference, &film(99, 120.0), SPEECH_SHIFT_SEC);
        assert!(!other.unwrap().is_reliable(heard_sec), "{other:?}");
    }

    #[test]
    fn samples_cover_the_readable_parts_without_overlap() {
        let rounds = sample_starts(&[(100.0, 7000.0)]);
        assert_eq!(rounds.iter().map(Vec::len).collect::<Vec<_>>(), [6, 6, 6]);
        assert!(rounds[0][0] < 400.0 && *rounds[0].last().unwrap() > 5000.0);
        let split = sample_starts(&[(0.0, 130.0), (900.0, 1000.0), (2000.0, 2010.0)]);
        let mut all: Vec<f32> = split.concat();
        all.sort_by(f32::total_cmp);
        assert!(all.windows(2).all(|w| w[1] - w[0] >= SAMPLE_SEC));
        assert!(all.iter().all(|&s| s <= 100.0 || (900.0..=970.0).contains(&s)));
        assert!(sample_starts(&[]).concat().is_empty());
    }

    /// HARBOR_TEST_MKV=<file> HARBOR_TEST_TRUTH=<json [[start,end],…]>
    #[tokio::test]
    #[ignore]
    async fn reads_every_line_of_a_real_file() {
        let truth: Vec<(f32, f32)> =
            serde_json::from_slice(&std::fs::read(std::env::var("HARBOR_TEST_TRUTH").unwrap()).unwrap())
                .unwrap();
        let tracks = timings(&std::env::var("HARBOR_TEST_MKV").unwrap(), None).await.unwrap();
        for track in &tracks {
            println!("{:?} image={} lines={}", track.language, track.image, track.entries.len());
            println!("{:?}", &track.entries[..3.min(track.entries.len())]);
        }
        assert_eq!(tracks[0].entries.len(), truth.len());
        for (read, real) in tracks[0].entries.iter().zip(&truth) {
            assert!((read.0 - real.0).abs() < 0.02);
            assert!((read.1.unwrap() - (real.1 - real.0)).abs() < 0.02);
        }
    }
}
