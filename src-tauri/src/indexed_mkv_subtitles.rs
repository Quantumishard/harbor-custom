//! Sparse, indexed S_TEXT/UTF8 extraction from HTTP Matroska media.
//! A large debrid MKV may take minutes to scan with FFmpeg even though its
//! CueTrackPositions name exact subtitle blocks. Fetch only those blocks.
//! Unsupported/incomplete indexes return None: never save a truncated SRT.
//! URLs, response bodies and headers are never logged or persisted.
use std::collections::HashMap;
use std::time::Duration;

use futures_util::{stream, StreamExt, TryStreamExt};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, RANGE, USER_AGENT};
use reqwest::{Client, StatusCode};

const MAX_HEAD: usize = 2 * 1024 * 1024;
const MAX_CUES: usize = 2 * 1024 * 1024;
const MAX_BLOCK: usize = 32 * 1024;
const MAX_OUTPUT: usize = 4 * 1024 * 1024;
const CONCURRENT_READS: usize = 6;

#[derive(Clone, Copy, Debug)]
struct Element {
    id: u64,
    begin: usize,
    end: usize,
    size: usize,
}

#[derive(Clone, Copy, Debug)]
struct Cue {
    byte_pos: u64,
    start_ms: u64,
    duration_ms: u64,
}

#[derive(Clone, Debug)]
pub(crate) struct SubtitleCue {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

fn vint(b: &[u8], offset: usize, is_id: bool) -> Option<(u64, usize)> {
    let first = *b.get(offset)?;
    let width = (1..=8).find(|w| first & (0x80 >> (w - 1)) != 0)?;
    let mut value = if is_id {
        u64::from(first)
    } else {
        u64::from(first & ((1u16 << (8 - width)) - 1) as u8)
    };
    for index in 1..width {
        value = value
            .checked_mul(256)?
            .checked_add(u64::from(*b.get(offset.checked_add(index)?)?))?;
    }
    Some((value, width))
}

fn children(data: &[u8], from: usize, to: usize) -> Vec<Element> {
    let mut result = Vec::new();
    let mut offset = from;
    while offset < to && result.len() < 200_000 {
        let Some((id, id_width)) = vint(data, offset, true) else {
            break;
        };
        let Some((size, size_width)) = vint(data, offset + id_width, false) else {
            break;
        };
        let Some(begin) = offset.checked_add(id_width + size_width) else {
            break;
        };
        let Some(end) = usize::try_from(size)
            .ok()
            .and_then(|n| begin.checked_add(n))
        else {
            break;
        };
        if end > to || end > data.len() {
            break;
        }
        result.push(Element {
            id,
            begin,
            end,
            size: end - begin,
        });
        offset = end;
    }
    result
}

fn field<'a>(items: &'a [Element], id: u64) -> Option<&'a Element> {
    items.iter().find(|e| e.id == id)
}

fn number(data: &[u8], e: &Element) -> Option<u64> {
    if e.size > 8 {
        return None;
    }
    let mut value = 0u64;
    for &byte in data.get(e.begin..e.end)? {
        value = value.checked_mul(256)?.checked_add(u64::from(byte))?;
    }
    Some(value)
}

fn segment_data_offset(data: &[u8]) -> Option<usize> {
    let id = [0x18, 0x53, 0x80, 0x67];
    for offset in 0..data.len().min(4096).saturating_sub(4) {
        if data.get(offset..offset + 4) == Some(&id) {
            let (_, n) = vint(data, offset + 4, false)?;
            return offset.checked_add(4 + n);
        }
    }
    None
}

fn find_cues_offset(head: &[u8], seg: usize) -> Option<u64> {
    let top = children(head, seg, head.len());
    let seek_head = field(&top, 0x114d9b74)?;
    for item in children(head, seek_head.begin, seek_head.end) {
        if item.id != 0x4dbb {
            continue;
        }
        let parts = children(head, item.begin, item.end);
        let id = field(&parts, 0x53ab)?;
        let pos = field(&parts, 0x53ac)?;
        if number(head, id)? == 0x1c53bb6b {
            return u64::try_from(seg).ok()?.checked_add(number(head, pos)?);
        }
    }
    None
}

fn selected_utf8_track(head: &[u8], seg: usize, index: u32) -> Option<(u64, u64)> {
    let top = children(head, seg, head.len());
    let tracks = field(&top, 0x1654ae6b)?;
    let info = field(&top, 0x1549a966)?;
    let scale = {
        let fields = children(head, info.begin, info.end);
        field(&fields, 0x2ad7b1)
            .and_then(|e| number(head, e))
            .unwrap_or(1_000_000)
    };
    if scale == 0 || scale > 100_000_000 {
        return None;
    }
    let mut ordinal = 0u32;
    for entry in children(head, tracks.begin, tracks.end) {
        if entry.id != 0xae {
            continue;
        }
        let fields = children(head, entry.begin, entry.end);
        let kind = field(&fields, 0x83).and_then(|e| number(head, e));
        if kind != Some(17) {
            continue;
        }
        if ordinal == index {
            let track = number(head, field(&fields, 0xd7)?)?;
            let codec = field(&fields, 0x86)?;
            let value = std::str::from_utf8(head.get(codec.begin..codec.end)?).ok()?;
            return (value == "S_TEXT/UTF8" && (1..=127).contains(&track))
                .then_some((track, scale));
        }
        ordinal += 1;
    }
    None
}

fn cue_positions(blob: &[u8], seg: usize, track: u64, scale: u64) -> Option<Vec<Cue>> {
    let (id, id_width) = vint(blob, 0, true)?;
    if id != 0x1c53bb6b {
        return None;
    }
    let (len, len_width) = vint(blob, id_width, false)?;
    let start = id_width + len_width;
    let end = start.checked_add(usize::try_from(len).ok()?)?;
    if end != blob.len() {
        return None;
    }
    let mut found = Vec::new();
    for point in children(blob, start, end) {
        if point.id != 0xbb {
            continue;
        }
        let parts = children(blob, point.begin, point.end);
        let time = number(blob, field(&parts, 0xb3)?)?;
        for position in &parts {
            if position.id != 0xb7 {
                continue;
            }
            let fields = children(blob, position.begin, position.end);
            if number(blob, field(&fields, 0xf7)?)? != track {
                continue;
            }
            let cluster = number(blob, field(&fields, 0xf1)?)?;
            let relative = number(blob, field(&fields, 0xf0)?)?;
            let duration = number(blob, field(&fields, 0xb2)?)?;
            let begin = u64::try_from(seg)
                .ok()?
                .checked_add(cluster)?
                .checked_add(relative)?;
            let start_ms = time.checked_mul(scale)? / 1_000_000;
            let duration_ms = duration.checked_mul(scale)? / 1_000_000;
            if duration_ms == 0 || duration_ms > 120_000 {
                return None;
            }
            found.push(Cue {
                byte_pos: begin,
                start_ms,
                duration_ms,
            });
        }
        if found.len() > 10_000 {
            return None;
        }
    }
    if !(1..=10_000).contains(&found.len()) {
        return None;
    }
    Some(found)
}

fn read_block(bytes: &[u8], expected_track: u64) -> Option<String> {
    let mut group = None;
    for shift in 0..bytes.len().min(20) {
        let id = *bytes.get(shift)?;
        if id != 0xa0 && id != 0xa3 {
            continue;
        }
        let Some((size, width)) = vint(bytes, shift + 1, false) else {
            continue;
        };
        let begin = shift + 1 + width;
        let Some(end) = usize::try_from(size)
            .ok()
            .and_then(|s| begin.checked_add(s))
        else {
            continue;
        };
        if end > bytes.len() {
            continue;
        }
        let payload = if id == 0xa3 {
            bytes.get(begin..end)?
        } else {
            let nested = children(bytes, begin, end);
            let Some(block) = field(&nested, 0xa1) else {
                continue;
            };
            bytes.get(block.begin..block.end)?
        };
        let Some((track, twidth)) = vint(payload, 0, false) else {
            continue;
        };
        if track != expected_track || twidth + 3 >= payload.len() {
            continue;
        }
        // Text subtitle blocks are never laced. Reject any laced or
        // non-UTF8 block rather than silently skipping dialogue.
        if payload[twidth + 2] & 0x06 != 0 {
            continue;
        }
        let text = std::str::from_utf8(&payload[twidth + 3..])
            .ok()?
            .trim_matches('\0');
        if text.is_empty() {
            continue;
        }
        group = Some(text.to_string());
        break;
    }
    group
}

fn format_timestamp(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let minutes = (ms / 60_000) % 60;
    let seconds = (ms / 1000) % 60;
    format!("{hours:02}:{minutes:02}:{seconds:02},{:03}", ms % 1000)
}

pub(crate) fn to_srt(cues: &[SubtitleCue], subtract_ms: u64) -> String {
    let mut text = String::new();
    for (i, cue) in cues.iter().enumerate() {
        let from = cue.start_ms.saturating_sub(subtract_ms);
        let to = cue.end_ms.saturating_sub(subtract_ms);
        if from >= to {
            continue;
        }
        text.push_str(&format!(
            "{}\n{} --> {}\n{}\n\n",
            i + 1,
            format_timestamp(from),
            format_timestamp(to),
            cue.text
        ));
    }
    text
}

async fn range(client: &Client, url: &str, start: u64, len: usize) -> Option<Vec<u8>> {
    if len == 0 || len > MAX_HEAD {
        return None;
    }
    let end = start
        .checked_add(u64::try_from(len).ok()?)?
        .checked_sub(1)?;
    let response = client
        .get(url)
        .header(RANGE, format!("bytes={start}-{end}"))
        .send()
        .await
        .ok()?;
    if response.status() != StatusCode::PARTIAL_CONTENT {
        return None;
    }
    let h = response.headers().get("content-range")?.to_str().ok()?;
    if !h.starts_with(&format!("bytes {start}-{end}/")) {
        return None;
    }
    if let Some(n) = response.content_length() {
        if n != u64::try_from(len).ok()? {
            return None;
        }
    }
    let mut response = response;
    let mut out = Vec::with_capacity(len);
    while let Some(chunk) = response.chunk().await.ok()? {
        if out.len().checked_add(chunk.len())? > len {
            return None;
        }
        out.extend_from_slice(&chunk);
    }
    (out.len() == len).then_some(out)
}

async fn block_at(client: &Client, url: &str, cue: Cue, track: u64) -> Option<SubtitleCue> {
    let data = range(client, url, cue.byte_pos, 2048).await?;
    let mut text = read_block(&data, track);
    // A few long captions, especially with formatting, exceed a single
    // small range. Retry boundedly; never fetch large video clusters.
    if text.is_none() {
        let larger = range(client, url, cue.byte_pos, MAX_BLOCK).await?;
        text = read_block(&larger, track);
    }
    let text = text?;
    let end_ms = cue.start_ms.checked_add(cue.duration_ms)?;
    Some(SubtitleCue {
        start_ms: cue.start_ms,
        end_ms,
        text,
    })
}

fn http_client(headers: Option<&HashMap<String, String>>, allow_local: bool) -> Option<Client> {
    let mut request_headers = HeaderMap::new();
    request_headers.insert(
        USER_AGENT,
        HeaderValue::from_static("VLC/3.0.20 LibVLC/3.0.20"),
    );
    if let Some(headers) = headers {
        for (key, value) in headers {
            if value.chars().any(char::is_control) {
                continue;
            }
            let k = key.to_ascii_lowercase();
            if !["user-agent", "referer", "authorization", "cookie", "origin"].contains(&k.as_str())
            {
                continue;
            }
            let (Ok(name), Ok(value)) = (
                HeaderName::from_bytes(k.as_bytes()),
                HeaderValue::from_str(value),
            ) else {
                continue;
            };
            request_headers.insert(name, value);
        }
    }
    Client::builder()
        .timeout(Duration::from_secs(12))
        .default_headers(request_headers)
        .redirect(reqwest::redirect::Policy::custom(move |attempt| {
            if attempt.previous().len() >= 5
                || crate::subsync::url_guard::validate_media_url(
                    attempt.url().as_str(),
                    allow_local,
                )
                .is_err()
            {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .ok()
}

/// When each line of a built-in subtitle track is on screen, whatever its format or language.
#[derive(Clone, Debug)]
pub(crate) struct TrackTiming {
    pub language: Option<String>,
    pub image: bool,
    /// Start in seconds, and how long it stays when the file says so.
    pub entries: Vec<(f32, Option<f32>)>,
}

enum Media {
    Http(Client, String),
    File(std::path::PathBuf),
}

const MAX_INDEX: u64 = 24 * 1024 * 1024;

impl Media {
    fn open(source: &str, headers: Option<&HashMap<String, String>>) -> Option<Self> {
        crate::subsync::url_guard::validate_media_url(source, true).ok()?;
        if source.starts_with("http://") || source.starts_with("https://") {
            // A public address may not redirect to this machine or the local network.
            let local = crate::subsync::url_guard::validate_media_url(source, false).is_err()
                || source.contains("://127.0.0.1");
            return Some(Self::Http(http_client(headers, local)?, source.to_string()));
        }
        let path = match reqwest::Url::parse(source) {
            Ok(url) if url.scheme() == "file" => url.to_file_path().ok()?,
            _ => std::path::PathBuf::from(source),
        };
        Some(Self::File(path))
    }

    /// Up to `len` bytes; fewer only at the end of the file.
    async fn read(&self, start: u64, len: u64) -> Option<Vec<u8>> {
        if len == 0 || len > MAX_INDEX {
            return None;
        }
        match self {
            Self::File(path) => {
                use tokio::io::{AsyncReadExt, AsyncSeekExt};
                let mut file = tokio::fs::File::open(path).await.ok()?;
                file.seek(std::io::SeekFrom::Start(start)).await.ok()?;
                let mut out = Vec::new();
                file.take(len).read_to_end(&mut out).await.ok()?;
                (!out.is_empty()).then_some(out)
            }
            Self::Http(client, url) => {
                let mut out: Vec<u8> = Vec::new();
                // Some proxies answer a range with a shorter one, so carry on from where it stopped.
                for _ in 0..32 {
                    let from = start + out.len() as u64;
                    let end = start + len - 1;
                    let mut response = client
                        .get(url)
                        .header(RANGE, format!("bytes={from}-{end}"))
                        .send()
                        .await
                        .ok()?;
                    if response.status() == StatusCode::RANGE_NOT_SATISFIABLE && !out.is_empty() {
                        break;
                    }
                    let range = response.headers().get("content-range")?.to_str().ok()?;
                    if response.status() != StatusCode::PARTIAL_CONTENT
                        || !range.starts_with(&format!("bytes {from}-"))
                    {
                        return None;
                    }
                    let total = range.rsplit('/').next().and_then(|n| n.parse::<u64>().ok());
                    let before = out.len();
                    while let Some(chunk) = response.chunk().await.ok()? {
                        out.extend_from_slice(&chunk);
                        if out.len() as u64 >= len {
                            out.truncate(len as usize);
                            return Some(out);
                        }
                    }
                    if out.len() == before || total.is_some_and(|t| start + out.len() as u64 >= t) {
                        break;
                    }
                }
                (!out.is_empty()).then_some(out)
            }
        }
    }

    async fn element(&self, at: u64, id: u64) -> Option<Vec<u8>> {
        let preface = self.read(at, 16).await?;
        let (found, width) = vint(&preface, 0, true)?;
        let (size, size_width) = vint(&preface, width, false)?;
        if found != id {
            return None;
        }
        let total = size.checked_add((width + size_width) as u64)?;
        let data = self.read(at, total).await?;
        (data.len() as u64 == total).then_some(data)
    }
}

/// Positions of the top-level elements the file's own directory lists.
fn seek_positions(data: &[u8], from: usize, to: usize, seg: usize) -> Vec<(u64, u64)> {
    children(data, from, to)
        .iter()
        .filter(|e| e.id == 0x4dbb)
        .filter_map(|e| {
            let parts = children(data, e.begin, e.end);
            let id = number(data, field(&parts, 0x53ab)?)?;
            let at = number(data, field(&parts, 0x53ac)?)?;
            Some((id, (seg as u64).checked_add(at)?))
        })
        .collect()
}

struct TrackEntry {
    number: u64,
    info: TrackTiming,
}

fn subtitle_tracks(data: &[u8], from: usize, to: usize) -> Vec<TrackEntry> {
    let mut found = Vec::new();
    for entry in children(data, from, to).iter().filter(|e| e.id == 0xae) {
        let fields = children(data, entry.begin, entry.end);
        let text = |id: u64| {
            field(&fields, id)
                .and_then(|e| std::str::from_utf8(data.get(e.begin..e.end)?).ok())
                .map(|t| t.trim_end_matches('\0').to_string())
        };
        if field(&fields, 0x83).and_then(|e| number(data, e)) != Some(17) {
            continue;
        }
        let number = field(&fields, 0xd7).and_then(|e| number(data, e)).unwrap_or(0);
        found.push(TrackEntry {
            number,
            info: TrackTiming {
                language: text(0x22b59d).or_else(|| text(0x22b59c)),
                image: text(0x86).is_some_and(|c| !c.starts_with("S_TEXT") && !c.contains("ASS")),
                entries: Vec::new(),
            },
        });
    }
    found
}

fn collect_timings(cues: &[u8], tracks: &mut [TrackEntry], scale: u64) {
    let Some((_, id_width)) = vint(cues, 0, true) else {
        return;
    };
    let Some((_, size_width)) = vint(cues, id_width, false) else {
        return;
    };
    let seconds = |ticks: u64| (ticks as f64 * scale as f64 / 1e9) as f32;
    for point in children(cues, id_width + size_width, cues.len()) {
        if point.id != 0xbb {
            continue;
        }
        let parts = children(cues, point.begin, point.end);
        let Some(time) = field(&parts, 0xb3).and_then(|e| number(cues, e)) else {
            continue;
        };
        for position in parts.iter().filter(|e| e.id == 0xb7) {
            let fields = children(cues, position.begin, position.end);
            let track = field(&fields, 0xf7).and_then(|e| number(cues, e));
            if let Some(entry) = tracks.iter_mut().find(|t| Some(t.number) == track) {
                let shown = field(&fields, 0xb2)
                    .and_then(|e| number(cues, e))
                    .filter(|&d| d > 0)
                    .map(seconds);
                entry.info.entries.push((seconds(time), shown));
            }
        }
    }
}

/// Reads the timing of every built-in subtitle from the file's index, without touching the video.
pub(crate) async fn timings(
    source: &str,
    headers: Option<&HashMap<String, String>>,
) -> Option<Vec<TrackTiming>> {
    let media = Media::open(source, headers)?;
    let head = media.read(0, MAX_HEAD as u64).await?;
    let seg = segment_data_offset(&head)?;
    let top = children(&head, seg, head.len());
    let mut places = field(&top, 0x114d9b74)
        .map(|e| seek_positions(&head, e.begin, e.end, seg))
        .unwrap_or_default();
    // Files edited after muxing keep the full directory in a second place.
    if let Some(&(_, at)) = places.iter().find(|p| p.0 == 0x114d9b74) {
        if let Some(more) = media.element(at, 0x114d9b74).await {
            places.extend(seek_positions(&more, 5, more.len(), seg));
        }
    }
    let place = |id: u64| places.iter().find(|p| p.0 == id).map(|p| p.1);
    let load = |id: u64| {
        let (media, head) = (&media, &head);
        let inline = field(&top, id).map(|e| (e.begin, e.end));
        let at = place(id);
        async move {
            match (inline, at) {
                (Some((a, b)), _) => Some(head[a..b].to_vec()),
                (None, Some(at)) => {
                    let data = media.element(at, id).await?;
                    let (_, w) = vint(&data, 0, true)?;
                    let (_, n) = vint(&data, w, false)?;
                    Some(data[w + n..].to_vec())
                }
                _ => None,
            }
        }
    };
    let track_data = load(0x1654ae6b).await?;
    let mut tracks = subtitle_tracks(&track_data, 0, track_data.len());
    if tracks.is_empty() {
        return Some(Vec::new());
    }
    let info = load(0x1549a966).await?;
    let scale = field(&children(&info, 0, info.len()), 0x2ad7b1)
        .and_then(|e| number(&info, e))
        .filter(|s| (1..=100_000_000).contains(s))
        .unwrap_or(1_000_000);
    let cues = media.element(place(0x1c53bb6b)?, 0x1c53bb6b).await?;
    collect_timings(&cues, &mut tracks, scale);
    Some(
        tracks
            .into_iter()
            .map(|mut t| {
                t.info.entries.sort_by(|a, b| a.0.total_cmp(&b.0));
                t.info.entries.dedup_by(|a, b| a.0 == b.0);
                t.info
            })
            .collect(),
    )
}

/// Returns Some only when EVERY indexed subtitle cue was recovered.
/// An optional window range can narrow reads to Auto sync's sampled scenes.
pub(crate) async fn extract(
    source: &str,
    selected_ordinal: u32,
    headers: Option<&HashMap<String, String>>,
    windows: Option<&[(f64, f64)]>,
) -> Option<Vec<SubtitleCue>> {
    if !source.starts_with("https://")
        || selected_ordinal > 31
        || crate::subsync::url_guard::validate_media_url(source, false).is_err()
    {
        return None;
    }
    let client = http_client(headers, false)?;
    let first = range(&client, source, 0, MAX_HEAD).await?;
    let seg = segment_data_offset(&first)?;
    let (track, scale) = selected_utf8_track(&first, seg, selected_ordinal)?;
    let cues_at = find_cues_offset(&first, seg)?;
    let preface = range(&client, source, cues_at, 24).await?;
    let (id, width) = vint(&preface, 0, true)?;
    if id != 0x1c53bb6b {
        return None;
    }
    let (size, size_width) = vint(&preface, width, false)?;
    let total = usize::try_from(size)
        .ok()?
        .checked_add(width + size_width)?;
    if total > MAX_CUES || total < 12 {
        return None;
    }
    let cues = range(&client, source, cues_at, total).await?;
    let all_positions = cue_positions(&cues, seg, track, scale)?;
    let selected: Vec<_> = all_positions
        .into_iter()
        .filter(|cue| {
            windows.is_none_or(|windows| {
                windows.iter().any(|&(start, length)| {
                    (cue.start_ms as f64) >= start * 1000.0
                        && (cue.start_ms as f64) < (start + length) * 1000.0
                })
            })
        })
        .collect();
    if selected.is_empty() {
        return None;
    }
    let mut result: Vec<SubtitleCue> = stream::iter(selected)
        .map(|cue| {
            let client = &client;
            async move { block_at(client, source, cue, track).await.ok_or(()) }
        })
        .buffer_unordered(CONCURRENT_READS)
        .try_collect()
        .await
        .ok()?;
    result.sort_by_key(|cue| cue.start_ms);
    if result.iter().map(|c| c.text.len()).sum::<usize>() > MAX_OUTPUT {
        return None;
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_matroska_vints_and_rejects_partial_elements() {
        assert_eq!(vint(&[0x87], 0, false), Some((7, 1)));
        assert_eq!(
            vint(&[0x1f, 0x43, 0xb6, 0x75], 0, true),
            Some((0x1f43b675, 4))
        );
        assert_eq!(vint(&[0x40, 0x10], 0, false), Some((16, 2)));
        assert_eq!(vint(&[0], 0, false), None);
        assert!(children(&[0xa0, 0x86, 0xa1], 0, 3).is_empty());
    }

    #[test]
    fn decodes_matroska_block_group_with_cluster_header_offset() {
        // A CueRelativePosition is relative to the cluster payload, so
        // the next block may begin after the cluster element header.
        let mut bytes = vec![0; 7];
        // BlockGroup A0 (size 12) -> Block A1 (size 10):
        // track 7, relative timestamp 0, flags 0, UTF8 "Hello!".
        bytes.extend_from_slice(&[
            0xa0, 0x8c, 0xa1, 0x8a, 0x87, 0, 0, 0, b'H', b'e', b'l', b'l', b'o', b'!',
        ]);
        assert_eq!(read_block(&bytes, 7).as_deref(), Some("Hello!"));
        assert!(read_block(&bytes, 8).is_none());
    }

    #[test]
    fn srt_uses_cue_duration_and_can_rebase_for_reference_windows() {
        let cues = vec![SubtitleCue {
            start_ms: 301250,
            end_ms: 303750,
            text: "Line of dialogue".into(),
        }];
        assert!(to_srt(&cues, 0).contains("00:05:01,250 --> 00:05:03,750"));
        assert!(to_srt(&cues, 300000).contains("00:00:01,250 --> 00:00:03,750"));
    }

    #[test]
    fn cue_collection_rejects_an_incomplete_index() {
        assert!(cue_positions(&[0x1c, 0x53, 0xbb, 0x6b, 0x80], 52, 7, 1_000_000).is_none());
    }
}
