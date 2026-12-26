//! "Add audio" for the player: attach another release's audio track (a dub, a separately saved
//! track) to the film that is playing, after checking it belongs to this film and re-timing it onto
//! this film's clock, and save any audio track of the film to the Downloads folder.
//!
//! The film is always read from the player itself, never from a URL the page sends, so a request
//! can only ever work on what is on screen. The analysis lives in [`crate::audio_align`]; this
//! module runs FFmpeg around it. Pipes are read with the standard library on blocking threads (see
//! `process_output.rs` for why Tokio's adapter is avoided on Windows), and every child is killed
//! when its job is cancelled.

use crate::audio_align::{
    self, FeatureExtractor, Features, Follows, PcmTap, Piece, RefClip, Segment, TapRecorder,
    Verdict, VerifyStats,
};
use crate::cast_transcode::{http_input_args, is_http};
use crate::mpv::MpvState;
use libmpv2::mpv_node::MpvNode;
use libmpv2::Mpv;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const PROGRESS_EVENT: &str = "external-audio://progress";
/// A streamed film contributes this many evenly spaced clips instead of being downloaded whole.
const NETWORK_CLIPS: usize = 16;
const NETWORK_CLIP_SEC: f64 = 30.0;
const CACHE_DIR: &str = "harbor-synced-audio";
const CACHE_KEEP: usize = 6;
const CACHE_MAX_AGE: Duration = Duration::from_secs(14 * 24 * 60 * 60);
/// Bumped whenever the analysis or the render changes, so an older synced track is redone.
const CACHE_VERSION: u8 = 5;
pub const FILM_CHANGED: &str = "The film changed while the audio was syncing, so it was not added.";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioStreamInfo {
    pub ordinal: u32,
    pub codec: String,
    pub channels: u32,
    pub sample_rate: u32,
    pub language: Option<String>,
    pub title: Option<String>,
    pub default: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioFileInfo {
    pub duration_sec: f64,
    pub streams: Vec<AudioStreamInfo>,
    /// Language inferred from the file name when the streams carry no tag.
    pub guessed_language: Option<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SyncRequest {
    pub job_id: String,
    /// The audio file chosen on this computer.
    pub path: String,
    /// Which of its audio streams to use.
    #[serde(default)]
    pub ordinal: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub job_id: String,
    /// `match`, `partial` or `mismatch`.
    pub verdict: String,
    /// The film the audio was timed against; it is attached only while that film still plays.
    pub source: String,
    /// The re-timed track, absent when the audio does not belong to this film.
    pub output_path: Option<String>,
    /// For audio that does not belong to this film: the chosen stream on its own and unchanged, for
    /// "Add it anyway". Adding the original file would add every audio stream in it and play the
    /// first, not the one chosen.
    #[serde(default)]
    pub unsynced_path: Option<String>,
    pub offset_sec: f64,
    pub speed: f64,
    pub segments: usize,
    pub matched: usize,
    pub windows: usize,
    pub confidence: f32,
    pub verify_windows: usize,
    pub verify_median_ms: f64,
    pub verify_p95_ms: f64,
    /// A second render moved the track by the error the first one still measured.
    pub corrected: bool,
    pub cached: bool,
    /// A streamed film is only sampled, and a scene cut between two samples could not be pinned
    /// down, or a stretch the dub maps differently never got a segment of its own: the timing is
    /// verified away from it, but around it the audio may be off.
    #[serde(default)]
    pub cuts_unverified: bool,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachRequest {
    pub path: String,
    pub title: String,
    #[serde(default)]
    pub language: Option<String>,
    /// [`SyncResult::source`] for a synced track, or the film playing when an unsynced one was chosen.
    pub source: String,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub job_id: String,
    /// mpv's id of the audio track to save.
    pub track_id: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    job_id: &'a str,
    stage: &'a str,
    progress: f32,
}

const PROGRESS_STEP: f64 = 0.005;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);

/// The decoders report on every pipe read, thousands of times a second. Progress reaches the page
/// when the stage changes, when the job ends, and otherwise at most ten times a second once it
/// has moved by half a percent.
struct ProgressGate(Mutex<Option<(String, f64, Instant)>>);

impl ProgressGate {
    fn new() -> Self {
        ProgressGate(Mutex::new(None))
    }

    fn pass(&self, stage: &str, progress: f64, now: Instant) -> bool {
        let Ok(mut last) = self.0.lock() else {
            return true;
        };
        let send = match last.as_ref() {
            None => true,
            Some((last_stage, last_progress, at)) => {
                last_stage != stage
                    || (progress >= 1.0 && *last_progress < 1.0)
                    || ((progress - last_progress).abs() >= PROGRESS_STEP
                        && now.duration_since(*at) >= PROGRESS_INTERVAL)
            }
        };
        if send {
            *last = Some((stage.to_string(), progress, now));
        }
        send
    }
}

// ---------------------------------------------------------------------------------------------
// The film on screen

/// One audio track as mpv lists it.
#[derive(Clone, Debug, PartialEq)]
struct PlayerAudioTrack {
    id: i64,
    external: bool,
    external_filename: Option<String>,
    lang: Option<String>,
    title: Option<String>,
    selected: bool,
    default: bool,
}

/// What the player is playing, read from mpv.
#[derive(Clone, Debug)]
struct Playing {
    source: String,
    headers: HashMap<String, String>,
    duration_sec: f64,
    title: String,
    tracks: Vec<PlayerAudioTrack>,
}

fn audio_tracks_from(list: &Value) -> Vec<PlayerAudioTrack> {
    let text = |v: &Value, key: &str| {
        v.get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    let flag = |v: &Value, key: &str| v.get(key).and_then(Value::as_bool).unwrap_or(false);
    list.as_array()
        .map(|items| {
            items
                .iter()
                .filter(|t| t.get("type").and_then(Value::as_str) == Some("audio"))
                .filter_map(|t| {
                    Some(PlayerAudioTrack {
                        id: t.get("id").and_then(Value::as_i64)?,
                        external: flag(t, "external"),
                        external_filename: text(t, "external-filename"),
                        lang: text(t, "lang"),
                        title: text(t, "title"),
                        selected: flag(t, "selected"),
                        default: flag(t, "default"),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Position of an embedded track among the film's own audio streams: FFmpeg's `0:a:N`.
fn embedded_ordinal(tracks: &[PlayerAudioTrack], id: i64) -> Option<u32> {
    tracks
        .iter()
        .filter(|t| !t.external)
        .position(|t| t.id == id)
        .map(|i| i as u32)
}

/// The film's own track the new audio is compared against: the selected one when it is embedded,
/// else the default, else the first. Music and effects are shared by every dub, so any works.
fn reference_ordinal(tracks: &[PlayerAudioTrack]) -> Option<u32> {
    let embedded: Vec<&PlayerAudioTrack> = tracks.iter().filter(|t| !t.external).collect();
    if embedded.is_empty() {
        return None;
    }
    let pick = embedded
        .iter()
        .position(|t| t.selected)
        .or_else(|| embedded.iter().position(|t| t.default))
        .unwrap_or(0);
    Some(pick as u32)
}

/// An added track's own file and its position among that file's audio streams.
fn external_source(tracks: &[PlayerAudioTrack], id: i64) -> Option<(String, u32)> {
    let track = tracks.iter().find(|t| t.id == id && t.external)?;
    let file = track.external_filename.clone()?;
    let ordinal = tracks
        .iter()
        .filter(|t| t.external && t.external_filename.as_deref() == Some(file.as_str()))
        .position(|t| t.id == id)?;
    Some((file, ordinal as u32))
}

fn read_playing(mpv: &Mpv) -> Result<Playing, String> {
    let source = mpv
        .get_property::<String>("path")
        .ok()
        .filter(|p| !p.trim().is_empty())
        .ok_or("Start the film before adding audio.")?;
    let mut headers = HashMap::new();
    if let Ok(ua) = mpv.get_property::<String>("user-agent") {
        if !ua.trim().is_empty() {
            headers.insert("User-Agent".to_string(), ua);
        }
    }
    if let Ok(node) = mpv.get_property::<MpvNode>("http-header-fields") {
        if let Some(items) = node.array() {
            for item in items {
                if let Some((name, value)) = item.str().and_then(|field| field.split_once(':')) {
                    headers.insert(name.trim().to_string(), value.trim().to_string());
                }
            }
        }
    }
    let duration_sec = mpv.get_property::<f64>("duration").unwrap_or(0.0);
    let title = mpv
        .get_property::<String>("media-title")
        .unwrap_or_default();
    let tracks = mpv
        .get_property::<MpvNode>("track-list")
        .map(|node| audio_tracks_from(&crate::mpv::mpv_node_to_json(node)))
        .unwrap_or_default();
    Ok(Playing {
        source,
        headers,
        duration_sec,
        title,
        tracks,
    })
}

async fn playing(state: &MpvState) -> Result<(Arc<Mpv>, Playing), String> {
    let mpv = state
        .player()
        .await
        .map_err(|_| "Start the film before adding audio.".to_string())?;
    let playing = read_playing(&mpv)?;
    Ok((mpv, playing))
}

// ---------------------------------------------------------------------------------------------
// Jobs and processes

fn jobs() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static JOBS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

struct JobGuard(String);

impl JobGuard {
    fn start(id: &str) -> (Self, Arc<AtomicBool>) {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = jobs().lock() {
            if let Some(previous) = map.insert(id.to_string(), flag.clone()) {
                previous.store(true, Ordering::SeqCst);
            }
        }
        (JobGuard(id.to_string()), flag)
    }
}

impl Drop for JobGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = jobs().lock() {
            map.remove(&self.0);
        }
    }
}

/// Deletes a working file when the job ends, however it ends.
struct TempFile(PathBuf);

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Accepts plain paths and `file://` URLs; anything else must be HTTP(S).
fn local_path(url: &str) -> Option<PathBuf> {
    if is_http(url) {
        return None;
    }
    if url
        .get(..7)
        .is_some_and(|s| s.eq_ignore_ascii_case("file://"))
    {
        return url::Url::parse(url).ok()?.to_file_path().ok();
    }
    if url.contains("://") {
        return None;
    }
    Some(PathBuf::from(url))
}

fn ffmpeg_path() -> Result<PathBuf, String> {
    crate::transcode::locate_ffmpeg().ok_or_else(|| "FFmpeg was not found".to_string())
}

fn ffprobe_path() -> Result<PathBuf, String> {
    crate::transcode::locate_ffprobe().ok_or_else(|| "FFmpeg was not found".to_string())
}

/// No console window, and below-normal priority like the subtitle-sync FFmpeg runs: up to five
/// decoders work while the film keeps playing.
fn hide_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000 | 0x0000_4000);
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

/// HTTP-only input options. FFmpeg refuses to open a local file when they are present.
fn push_input(cmd: &mut Command, url: &str, headers: &HashMap<String, String>) {
    cmd.args(http_input_args(url, headers, true));
    if is_http(url) {
        // A connection that stays open but sends nothing would otherwise block the read forever.
        cmd.arg("-rw_timeout").arg("20000000");
    }
    cmd.arg("-i").arg(match local_path(url) {
        Some(path) => path.into_os_string(),
        None => url.into(),
    });
}

/// Kills the child when dropped unless it already exited.
struct Running(Mutex<Child>);

impl Running {
    fn child(&self) -> std::sync::MutexGuard<'_, Child> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Runs `work` (which reads the child's pipes) while a watchdog kills the child once the job
    /// is cancelled. A stalled input gives neither output nor progress lines, so the readers
    /// themselves never get to look at the flag; killing the child closes the pipes they wait on.
    fn watch_cancel<T>(&self, cancel: &AtomicBool, work: impl FnOnce() -> T) -> T {
        let done = AtomicBool::new(false);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                while !done.load(Ordering::SeqCst) {
                    if cancel.load(Ordering::SeqCst) {
                        let _ = self.child().kill();
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(150));
                }
            });
            let out = work();
            done.store(true, Ordering::SeqCst);
            out
        })
    }

    /// Collects stderr on its own thread so a chatty child never blocks on a full pipe.
    fn stderr_reader(&self) -> std::thread::JoinHandle<String> {
        let stderr = self.child().stderr.take();
        std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut pipe) = stderr {
                let _ = pipe.read_to_string(&mut text);
            }
            text
        })
    }

    /// Reads FFmpeg's `-progress pipe:1` lines, reporting the output time in seconds.
    fn follow_progress(&self, cancel: &AtomicBool, on_seconds: &dyn Fn(f64)) {
        let stdout = self.child().stdout.take();
        let Some(stdout) = stdout else { return };
        self.watch_cancel(cancel, || {
            for line in BufReader::new(stdout).lines() {
                if cancel.load(Ordering::SeqCst) {
                    return;
                }
                let Ok(line) = line else { break };
                if let Some(us) = line.strip_prefix("out_time_us=") {
                    if let Ok(us) = us.trim().parse::<f64>() {
                        on_seconds(us / 1e6);
                    }
                }
            }
        });
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let mut child = self.child();
        if matches!(child.try_wait(), Ok(None)) {
            let _ = child.kill();
        }
        let _ = child.wait();
    }
}

fn spawn(mut cmd: Command) -> Result<Running, String> {
    hide_window(&mut cmd);
    crate::proc_guard::configure_std_command(&mut cmd);
    let child = cmd
        .spawn()
        .map_err(|e| format!("FFmpeg could not start: {e}"))?;
    crate::proc_guard::adopt_std(&child);
    Ok(Running(Mutex::new(child)))
}

/// The last line FFmpeg wrote, which names what went wrong.
fn last_line(stderr: &str) -> String {
    stderr
        .lines()
        .rev()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("")
        .to_string()
}

// ---------------------------------------------------------------------------------------------
// Probing

#[derive(Deserialize)]
struct ProbeOut {
    #[serde(default)]
    streams: Vec<ProbeStream>,
    #[serde(default)]
    format: Option<ProbeFormat>,
}

#[derive(Deserialize)]
struct ProbeStream {
    #[serde(default)]
    codec_name: Option<String>,
    #[serde(default)]
    channels: Option<u32>,
    #[serde(default)]
    sample_rate: Option<String>,
    #[serde(default)]
    tags: HashMap<String, String>,
    #[serde(default)]
    disposition: HashMap<String, i64>,
}

#[derive(Deserialize)]
struct ProbeFormat {
    #[serde(default)]
    duration: Option<String>,
}

fn probe_file(path: &Path) -> Result<AudioFileInfo, String> {
    let mut cmd = Command::new(ffprobe_path()?);
    cmd.arg("-v")
        .arg("error")
        .arg("-select_streams")
        .arg("a")
        .arg("-show_entries")
        .arg("format=duration:stream=codec_name,channels,sample_rate:stream_tags:stream_disposition=default")
        .arg("-of")
        .arg("json")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let running = spawn(cmd)?;
    let mut text = String::new();
    let stdout = running.child().stdout.take();
    if let Some(mut out) = stdout {
        out.read_to_string(&mut text)
            .map_err(|_| "This file could not be read".to_string())?;
    }
    let parsed: ProbeOut =
        serde_json::from_str(&text).map_err(|_| "This file could not be read".to_string())?;
    let streams = parsed
        .streams
        .into_iter()
        .enumerate()
        .map(|(i, s)| {
            let tag = |name: &str| {
                s.tags
                    .iter()
                    .find(|(k, _)| k.eq_ignore_ascii_case(name))
                    .map(|(_, v)| v.trim().to_string())
                    .filter(|v| !v.is_empty() && v != "und")
            };
            AudioStreamInfo {
                ordinal: i as u32,
                codec: s.codec_name.unwrap_or_default(),
                channels: s.channels.unwrap_or(2),
                sample_rate: s.sample_rate.and_then(|r| r.parse().ok()).unwrap_or(48000),
                language: tag("language"),
                title: tag("title"),
                default: s.disposition.get("default").copied().unwrap_or(0) == 1,
            }
        })
        .collect::<Vec<_>>();
    if streams.is_empty() {
        return Err("This file has no audio".into());
    }
    let duration_sec = parsed
        .format
        .and_then(|f| f.duration)
        .and_then(|d| d.parse::<f64>().ok())
        .unwrap_or(0.0);
    Ok(AudioFileInfo {
        duration_sec,
        streams,
        guessed_language: guess_language(path),
    })
}

/// Dubs downloaded from regional sites rarely carry a language tag; their names usually do.
///
/// Language names and three-letter codes count anywhere in the name. A two-letter code is also an
/// everyday word ("It", "La Casa de Papel", "Es"), so it counts only as the last word, where release
/// names put it ("Film.2020.ar.mka", "Film [AR].ac3").
fn guess_language(path: &Path) -> Option<String> {
    let name = path.file_stem()?.to_string_lossy().to_lowercase();
    const LANGUAGES: &[(&[&str], &str, &str)] = &[
        (&["ara", "arb", "arabic"], "ar", "ara"),
        (&["eng", "english"], "en", "eng"),
        (&["fre", "fra", "french", "vf", "vff"], "fr", "fre"),
        (&["spa", "spanish", "latino", "castellano"], "es", "spa"),
        (&["ger", "deu", "german", "deutsch"], "de", "ger"),
        (&["ita", "italian"], "it", "ita"),
        (&["por", "portuguese", "dublado"], "pt", "por"),
        (&["rus", "russian"], "ru", "rus"),
        (&["tur", "turkish"], "tr", "tur"),
        (&["hin", "hindi"], "hi", "hin"),
        (&["jpn", "japanese"], "ja", "jpn"),
        (&["kor", "korean"], "ko", "kor"),
    ];
    let tokens: Vec<&str> = name
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();
    let last = tokens.last().copied();
    let named = LANGUAGES
        .iter()
        .find(|(words, short, _)| tokens.iter().any(|t| words.contains(t)) || last == Some(*short));
    if let Some((_, _, code)) = named {
        return Some(code.to_string());
    }
    // A name written in Arabic script is an Arabic dub, unless it uses the letters only Persian
    // and Urdu add to that script ("دوبله فارسی" is a Persian dub).
    let arabic_script = name.chars().any(|c| ('\u{0600}'..='\u{06FF}').contains(&c));
    let persian_or_urdu = name.chars().any(|c| {
        matches!(
            c,
            'پ' | 'چ' | 'ژ' | 'گ' | 'ک' | 'ی' | 'ٹ' | 'ڈ' | 'ڑ' | 'ں' | 'ہ' | 'ے'
        )
    });
    (arabic_script && !persian_or_urdu).then(|| "ara".to_string())
}

fn chosen_file(path: &str) -> Result<PathBuf, String> {
    let path = local_path(path).ok_or("Choose a file on this computer")?;
    if !path.is_file() {
        return Err("File not found".into());
    }
    Ok(path)
}

#[tauri::command]
pub async fn external_audio_probe(path: String) -> Result<AudioFileInfo, String> {
    let path = chosen_file(&path)?;
    tauri::async_runtime::spawn_blocking(move || probe_file(&path))
        .await
        .map_err(|e| format!("probe task: {e}"))?
}

// ---------------------------------------------------------------------------------------------
// Decoding

/// FFmpeg filter that turns one audio stream into the analysis PCM. `first_pts=0` pads a track
/// that starts after the film does (a delayed audio track in a Matroska file), so second zero of
/// the analysis is second zero of the player's clock rather than the track's first sample.
fn analysis_filter() -> String {
    format!("aresample={}:async=1:first_pts=0", audio_align::PCM_RATE)
}

/// Decodes one audio stream to mono analysis PCM and feeds it to the feature extractor as it
/// streams, handing the same PCM to `taps` when the waveform check wants stretches of it.
fn decode_features(
    url: &str,
    headers: &HashMap<String, String>,
    ordinal: u32,
    window: Option<(f64, f64)>,
    mut taps: Option<&mut TapRecorder>,
    cancel: &AtomicBool,
    on_seconds: &mut dyn FnMut(f64),
) -> Result<Features, String> {
    let mut cmd = Command::new(ffmpeg_path()?);
    cmd.arg("-hide_banner")
        .arg("-v")
        .arg("error")
        .arg("-nostdin");
    // From the very start no `-ss`, which would keep the encoder delay (see `read_window`).
    if let Some((start, _)) = window.filter(|w| w.0 > 0.0) {
        cmd.arg("-ss").arg(format!("{start:.3}"));
    }
    push_input(&mut cmd, url, headers);
    if let Some((_, len)) = window {
        cmd.arg("-t").arg(format!("{len:.3}"));
    }
    cmd.arg("-map")
        .arg(format!("0:a:{ordinal}"))
        .args(["-vn", "-sn", "-dn", "-af"])
        .arg(analysis_filter())
        .args(["-ac", "1", "-f", "f32le", "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let running = spawn(cmd)?;
    let err_reader = running.stderr_reader();
    let mut out = running
        .child()
        .stdout
        .take()
        .ok_or("Could not read this audio track")?;
    let mut extractor = FeatureExtractor::new();
    let total = running.watch_cancel(cancel, || -> Result<usize, String> {
        let mut buf = vec![0u8; 1 << 16];
        let mut carry: Vec<u8> = Vec::with_capacity(1 << 16);
        let mut samples: Vec<f32> = Vec::with_capacity(1 << 14);
        let mut total = 0usize;
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err("cancelled".into());
            }
            let n = out
                .read(&mut buf)
                .map_err(|_| "Could not read this audio track".to_string())?;
            if n == 0 {
                break;
            }
            carry.extend_from_slice(&buf[..n]);
            let whole = carry.len() / 4 * 4;
            samples.clear();
            samples.extend(
                carry[..whole]
                    .chunks_exact(4)
                    .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])),
            );
            carry.drain(..whole);
            extractor.push(&samples);
            if let Some(taps) = taps.as_deref_mut() {
                taps.push(&samples);
            }
            total += samples.len();
            on_seconds(total as f64 / audio_align::PCM_RATE as f64);
        }
        Ok(total)
    });
    drop(out);
    if cancel.load(Ordering::SeqCst) {
        return Err("cancelled".into());
    }
    let total = total?;
    let _ = running.child().wait();
    let stderr = err_reader.join().unwrap_or_default();
    if total < audio_align::PCM_RATE as usize * 2 {
        let detail = last_line(&stderr);
        return Err(if detail.is_empty() {
            "Could not read this audio track".to_string()
        } else {
            format!("Could not read this audio track: {detail}")
        });
    }
    Ok(extractor.finish())
}

/// The film's audio to compare against.
struct Reference {
    url: String,
    headers: HashMap<String, String>,
    ordinal: u32,
    duration_sec: f64,
}

/// Taps for the waveform check from one decoded stretch of the film that began at `start`.
fn recorder_for(start: f64, len: f64) -> (Vec<f64>, TapRecorder) {
    let starts = audio_align::fine_tap_starts(start, len);
    let ranges: Vec<(f64, f64)> = starts
        .iter()
        .map(|&s| (s - start, audio_align::FINE_TAP_SEC))
        .collect();
    (starts, TapRecorder::new(&ranges))
}

fn collect_taps(starts: Vec<f64>, recorder: TapRecorder) -> Vec<PcmTap> {
    starts
        .into_iter()
        .zip(recorder.finish())
        .filter_map(|(start_sec, pcm)| {
            Some(PcmTap {
                start_sec,
                pcm: pcm?,
            })
        })
        .collect()
}

/// One stretch of a streamed film, with the waveform taps inside it.
fn decode_clip(
    reference: &Reference,
    start: f64,
    len: f64,
    cancel: &AtomicBool,
) -> Result<(RefClip, Vec<PcmTap>), String> {
    // Whole milliseconds, as `-ss` is given, so the taps start where FFmpeg does.
    let start = (start.max(0.0) * 1000.0).round() / 1000.0;
    let (starts, mut recorder) = recorder_for(start, len);
    let features = decode_features(
        &reference.url,
        &reference.headers,
        reference.ordinal,
        Some((start, len)),
        Some(&mut recorder),
        cancel,
        &mut |_| {},
    )?;
    Ok((
        RefClip {
            start_sec: start,
            features,
        },
        collect_taps(starts, recorder),
    ))
}

/// A local film is decoded whole; a streamed one contributes evenly spaced clips so the analysis
/// does not download the entire film. Either way the same decode keeps the raw stretches the
/// waveform check compares a render with.
fn reference_clips(
    reference: &Reference,
    cancel: &AtomicBool,
    progress: &(dyn Fn(f64) + Sync),
) -> Result<(Vec<RefClip>, Vec<PcmTap>), String> {
    let duration = reference.duration_sec.max(1.0);
    if !is_http(&reference.url) {
        let (starts, mut recorder) = recorder_for(0.0, duration);
        let features = decode_features(
            &reference.url,
            &reference.headers,
            reference.ordinal,
            None,
            Some(&mut recorder),
            cancel,
            &mut |sec| progress((sec / duration).min(1.0)),
        )?;
        return Ok((
            vec![RefClip {
                start_sec: 0.0,
                features,
            }],
            collect_taps(starts, recorder),
        ));
    }
    let starts = network_clip_starts(duration);
    let done = AtomicUsize::new(0);
    let results: Vec<Result<(RefClip, Vec<PcmTap>), String>> = std::thread::scope(|scope| {
        let handles: Vec<_> = starts
            .chunks(starts.len().div_ceil(4).max(1))
            .map(|chunk| {
                let done = &done;
                let total = starts.len();
                scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|&start| {
                            let clip = decode_clip(reference, start, NETWORK_CLIP_SEC, cancel)?;
                            let finished = done.fetch_add(1, Ordering::SeqCst) + 1;
                            progress(finished as f64 / total as f64);
                            Ok(clip)
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    });
    if cancel.load(Ordering::SeqCst) {
        return Err("cancelled".into());
    }
    let (clips, taps): (Vec<RefClip>, Vec<Vec<PcmTap>>) =
        results.into_iter().filter_map(Result::ok).unzip();
    if clips.len() < 3 {
        return Err("Could not read enough of this film's audio".into());
    }
    Ok((clips, taps.into_iter().flatten().collect()))
}

/// Whole milliseconds: FFmpeg is handed `-ss` with three decimals, and a clip must start exactly
/// where its taps say it does.
fn network_clip_starts(duration: f64) -> Vec<f64> {
    (0..NETWORK_CLIPS)
        .map(|i| {
            (duration * (0.04 + 0.92 * i as f64 / (NETWORK_CLIPS - 1) as f64) * 1000.0).round()
                / 1000.0
        })
        .filter(|s| s + NETWORK_CLIP_SEC <= duration)
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Scene cuts in a streamed film

/// Film decoded in place of a clip whose match no segment kept: five tracking windows, with room
/// for FFmpeg's rounding.
const WIDE_CLIP_SEC: f64 = 62.0;
/// Each widened clip costs another minute of the stream.
const MAX_WIDENED: usize = 4;

/// The clips holding `strays`, each with the stretch to decode in its place: [`WIDE_CLIP_SEC`]
/// around it, clear of its neighbours and the film's ends.
fn widened_spans(clips: &[RefClip], strays: &[f64], duration: f64) -> Vec<(usize, f64, f64)> {
    let end_of = |c: &RefClip| c.start_sec + c.features.duration_sec();
    let mut out: Vec<(usize, f64, f64)> = Vec::new();
    for &t in strays {
        let Some(i) = clips
            .iter()
            .position(|c| (c.start_sec..end_of(c)).contains(&t))
        else {
            continue;
        };
        let clip = &clips[i];
        if out.iter().any(|w| w.0 == i) || end_of(clip) - clip.start_sec >= WIDE_CLIP_SEC {
            continue;
        }
        let floor = clips
            .iter()
            .map(end_of)
            .filter(|&e| e <= clip.start_sec)
            .fold(0.0, f64::max);
        let ceil = clips
            .iter()
            .map(|c| c.start_sec)
            .filter(|&s| s >= end_of(clip))
            .fold(duration, f64::min);
        let mid = (clip.start_sec + end_of(clip)) / 2.0;
        out.push((
            i,
            (mid - WIDE_CLIP_SEC / 2.0).max(floor),
            (mid + WIDE_CLIP_SEC / 2.0).min(ceil),
        ));
        if out.len() == MAX_WIDENED {
            break;
        }
    }
    out
}

/// A streamed film's clip holds one tracking window, too few for a segment of its own, so a
/// stretch the dub maps differently (the part before an inserted advert, say) is outvoted by the
/// rest of the film and gets the wrong audio. Decoding more film in place of each such clip lets
/// it stand on its own. Returns how many clips grew.
fn widen_stray_clips(
    reference: &Reference,
    clips: &mut [RefClip],
    taps: &mut Vec<PcmTap>,
    strays: &[f64],
    cancel: &AtomicBool,
) -> Result<usize, String> {
    let mut widened = 0;
    for (i, lo, hi) in widened_spans(clips, strays, reference.duration_sec) {
        let old = clips[i].start_sec..clips[i].start_sec + clips[i].features.duration_sec();
        match decode_clip(reference, lo, hi - lo, cancel) {
            Ok((clip, wider)) => {
                taps.retain(|t| !old.contains(&t.start_sec));
                taps.extend(wider);
                clips[i] = clip;
                widened += 1;
            }
            Err(e) if e == "cancelled" => return Err(e),
            Err(_) => {}
        }
    }
    Ok(widened)
}

/// Length of each probe decoded to find a cut between two clips of a streamed film.
const PROBE_SEC: f64 = 12.0;
/// Once the cut is known to lie within this much film, the stretch is decoded whole and the
/// analysis places the cut as exactly as in a local film. Streaming pulls the video along with the
/// audio, so a long stretch is narrowed down with short probes first.
const PINNED_SEC: f64 = 48.0;
/// A stretch the probes could not narrow (a quiet scene, a scene neither side has) is still decoded
/// whole up to this long.
const MAX_DIRECT_SEC: f64 = 96.0;
const MAX_PROBES: usize = 8;
/// Each probed cut costs up to a minute and a half of the stream; the rest stay approximate.
const MAX_PROBED_CUTS: usize = 4;

/// The stretch with no reference clip next to a cut placed at `t`. The analysis can only score
/// the film where it was decoded, so a cut that really lies in such a stretch lands on the edge
/// of a clip.
fn uncovered_around(clips: &[RefClip], t: f64) -> Option<(f64, f64)> {
    let mut spans: Vec<(f64, f64)> = clips
        .iter()
        .map(|c| (c.start_sec, c.start_sec + c.features.duration_sec()))
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    spans
        .windows(2)
        .map(|w| (w[0].1, w[1].0))
        .find(|&(lo, hi)| hi - lo > 3.0 && (lo - 3.0..=hi + 3.0).contains(&t))
}

/// The cuts to probe, each as the segment before it and the stretch with no clip around it, and
/// whether cuts past [`MAX_PROBED_CUTS`] were left where the analysis put them.
fn cuts_to_probe(clips: &[RefClip], segments: &[Segment]) -> (Vec<(usize, f64, f64)>, bool) {
    let mut out = Vec::new();
    for (i, segment) in segments
        .iter()
        .enumerate()
        .take(segments.len().saturating_sub(1))
    {
        let Some((lo, hi)) = uncovered_around(clips, segment.end_sec) else {
            continue;
        };
        if out.len() == MAX_PROBED_CUTS {
            return (out, true);
        }
        out.push((i, lo, hi));
    }
    (out, false)
}

/// Stretches of a streamed film decoded to place its cuts.
#[derive(Default)]
struct CutProbes {
    clips: Vec<RefClip>,
    taps: Vec<PcmTap>,
    /// A cut whose stretch could not be narrowed down: a quiet scene, or the stream failed.
    unpinned: bool,
}

/// Halves the stretch between the two clips around each cut, probing its middle, until the cut
/// lies within [`PINNED_SEC`], then decodes that stretch whole. About a minute of film per cut
/// instead of the whole gap between clips, which is several minutes on a long film.
fn probe_cuts(
    reference: &Reference,
    clips: &[RefClip],
    ext: &Features,
    segments: &[Segment],
    cancel: &AtomicBool,
    progress: &dyn Fn(f64),
) -> Result<CutProbes, String> {
    let (todo, capped) = cuts_to_probe(clips, segments);
    let mut found = CutProbes {
        unpinned: capped,
        ..CutProbes::default()
    };
    let cuts = todo.len().max(1);
    for (i, &(index, mut lo, mut hi)) in todo.iter().enumerate() {
        let (first, second) = (&segments[index], &segments[index + 1]);
        // The dub lacks part of the film here: neither mapping holds inside that part.
        let lacking = second.start_sec - first.end_sec > 0.5;
        let mut probes = 0;
        while hi - lo > PINNED_SEC && probes < MAX_PROBES {
            if cancel.load(Ordering::SeqCst) {
                return Err("cancelled".into());
            }
            let start = (lo + hi) / 2.0 - PROBE_SEC / 2.0;
            let Ok((clip, taps)) = decode_clip(reference, start, PROBE_SEC, cancel) else {
                break;
            };
            probes += 1;
            let side = audio_align::follows(&clip, ext, first, second);
            let start = clip.start_sec;
            found.clips.push(clip);
            found.taps.extend(taps);
            match side {
                Follows::First => lo = start + PROBE_SEC,
                Follows::Second => hi = start,
                Follows::Across => (lo, hi) = (start, start + PROBE_SEC),
                Follows::Neither if lacking => hi = start,
                // Quiet, or a scene neither side has: which half holds the cut is unknown.
                Follows::Neither => break,
            }
            progress((i as f64 + probes as f64 / MAX_PROBES as f64) / cuts as f64);
        }
        if hi - lo > MAX_DIRECT_SEC {
            found.unpinned = true;
            continue;
        }
        let start = (lo - 3.0).max(0.0);
        let end = (hi + 3.0).min(reference.duration_sec);
        match decode_clip(reference, start, end - start, cancel) {
            Ok((clip, taps)) => {
                // Probes inside this stretch would only repeat it.
                let span = clip.start_sec..=clip.start_sec + clip.features.duration_sec();
                let (inside, kept): (Vec<RefClip>, Vec<RefClip>) =
                    std::mem::take(&mut found.clips).into_iter().partition(|c| {
                        span.contains(&c.start_sec)
                            && span.contains(&(c.start_sec + c.features.duration_sec()))
                    });
                found.clips = kept;
                found.taps.retain(|t| {
                    !inside.iter().any(|c| {
                        (c.start_sec..c.start_sec + c.features.duration_sec())
                            .contains(&t.start_sec)
                    })
                });
                found.clips.push(clip);
                found.taps.extend(taps);
            }
            Err(e) if e == "cancelled" => return Err(e),
            Err(_) => found.unpinned = true,
        }
    }
    Ok(found)
}

// ---------------------------------------------------------------------------------------------
// Syncing

fn cache_dir() -> PathBuf {
    std::env::temp_dir().join(CACHE_DIR)
}

fn prune_cache(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, std::time::SystemTime)> = entries
        .flatten()
        .filter_map(|e| Some((e.path(), e.metadata().ok()?.modified().ok()?)))
        .filter(|(p, _)| p.extension().is_some_and(|x| x == "mka"))
        .collect();
    files.sort_by(|a, b| b.1.cmp(&a.1));
    let now = std::time::SystemTime::now();
    for (i, (path, modified)) in files.iter().enumerate() {
        let old = now
            .duration_since(*modified)
            .map(|age| age > CACHE_MAX_AGE)
            .unwrap_or(false);
        if i >= CACHE_KEEP || old {
            let _ = std::fs::remove_file(path);
            let _ = std::fs::remove_file(path.with_extension("json"));
        }
    }
}

fn cache_key(reference: &Reference, external: &Path, ordinal: u32) -> String {
    use sha2::{Digest, Sha256};
    let meta = std::fs::metadata(external).ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let modified = meta
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut h = Sha256::new();
    h.update(reference.url.as_bytes());
    h.update(reference.ordinal.to_le_bytes());
    h.update(external.to_string_lossy().as_bytes());
    h.update(ordinal.to_le_bytes());
    h.update(size.to_le_bytes());
    h.update(modified.to_le_bytes());
    h.update([CACHE_VERSION]);
    h.finalize()
        .iter()
        .take(12)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn layout_for(channels: u32) -> (&'static str, &'static str) {
    match channels {
        0 | 1 => ("mono", "192k"),
        2 => ("stereo", "448k"),
        _ => ("5.1", "640k"),
    }
}

/// Copies the chosen stream on its own into Matroska. Seeking in it is exact, which raw `.ac3`,
/// `.dts` or `.thd` files cannot promise, and the render then never demuxes a dub's video.
fn stage(external: &Path, ordinal: u32, out: &Path, cancel: &AtomicBool) -> Result<(), String> {
    let partial = out.with_extension("partial.mka");
    let attempt = |codec: &str| -> Result<bool, String> {
        let mut cmd = Command::new(ffmpeg_path()?);
        cmd.args(["-hide_banner", "-v", "error", "-nostdin", "-y", "-i"])
            .arg(external)
            .arg("-map")
            .arg(format!("0:a:{ordinal}"))
            .args([
                "-vn",
                "-sn",
                "-dn",
                "-map_metadata",
                "-1",
                "-c:a",
                codec,
                "-f",
                "matroska",
            ])
            .arg(&partial)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        let running = spawn(cmd)?;
        let err_reader = running.stderr_reader();
        // Polled rather than waited on: a blocking wait would hold the child while a cancel
        // needs it to kill FFmpeg.
        let success = loop {
            if cancel.load(Ordering::SeqCst) {
                drop(running);
                let _ = err_reader.join();
                let _ = std::fs::remove_file(&partial);
                return Err("cancelled".into());
            }
            match running.child().try_wait() {
                Ok(Some(status)) => break status.success(),
                Ok(None) => std::thread::sleep(Duration::from_millis(100)),
                Err(_) => break false,
            }
        };
        let _ = err_reader.join();
        Ok(success)
    };
    // A codec Matroska cannot carry as-is is stored losslessly instead.
    let staged = attempt("copy")? || attempt("flac")?;
    if !staged {
        let _ = std::fs::remove_file(&partial);
        return Err("Could not read this audio track".into());
    }
    std::fs::rename(&partial, out).map_err(|_| "Could not prepare this audio track".to_string())
}

/// `-ss` and `-t` reading `t` seconds of an input from `ss`. A read from the very start passes no
/// `-ss`: with one, even `-ss 0`, FFmpeg keeps a track's encoder delay (the 1024 samples an AAC
/// file is primed with), and a render that counts samples from the first one decoded would play
/// that piece 21 ms early.
fn read_window(ss: f64, t: f64) -> Vec<String> {
    let mut args = Vec::with_capacity(4);
    if ss > 0.0 {
        args.extend(["-ss".to_string(), format!("{ss:.6}")]);
    }
    args.extend(["-t".to_string(), format!("{t:.6}")]);
    args
}

/// Renders the re-timed track with AC-3: hundreds of times faster than real time, decoded by every
/// player and receiver Harbor supports, and transparent at these bit rates. Returns the seek points
/// it used, for a re-timed render of the same pieces to reuse.
fn render(
    staged: &Path,
    pieces: &[Piece],
    seeks: Option<&[f64]>,
    channels: u32,
    out: &Path,
    cancel: &AtomicBool,
    progress: &dyn Fn(f64),
) -> Result<Vec<f64>, String> {
    let (layout, bitrate) = layout_for(channels);
    let graph = audio_align::render_graph(pieces, 0, layout, 48000, false, seeks)
        .ok_or("Nothing in this audio matches the film")?;
    let partial = out.with_extension("partial.mka");
    let mut cmd = Command::new(ffmpeg_path()?);
    cmd.args(["-hide_banner", "-v", "error", "-nostdin", "-y"]);
    for &(ss, t) in &graph.inputs {
        cmd.args(read_window(ss, t)).arg("-i").arg(staged);
    }
    cmd.arg("-filter_complex")
        .arg(&graph.filter)
        .args([
            "-map",
            "[out]",
            "-c:a",
            "ac3",
            "-b:a",
            bitrate,
            "-metadata:s:a:0",
            "title=Synced",
        ])
        .args(["-progress", "pipe:1", "-nostats"])
        .arg(&partial)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let running = spawn(cmd)?;
    let err_reader = running.stderr_reader();
    running.follow_progress(cancel, &|sec| {
        progress((sec / graph.duration.max(1.0)).clamp(0.0, 1.0))
    });
    if cancel.load(Ordering::SeqCst) {
        drop(running);
        let _ = std::fs::remove_file(&partial);
        return Err("cancelled".into());
    }
    let status = running
        .child()
        .wait()
        .map_err(|_| "Could not write the synced audio".to_string())?;
    let stderr = err_reader.join().unwrap_or_default();
    if !status.success() {
        let _ = std::fs::remove_file(&partial);
        return Err(format!(
            "Could not write the synced audio: {}",
            last_line(&stderr)
        ));
    }
    std::fs::rename(&partial, out).map_err(|_| "Could not write the synced audio".to_string())?;
    Ok(graph.inputs.iter().map(|input| input.0).collect())
}

/// What every render of one sync shares.
struct RenderJob<'a> {
    staged: &'a Path,
    channels: u32,
    clips: &'a [RefClip],
    taps: &'a [PcmTap],
    duration: f64,
    cancel: &'a AtomicBool,
}

/// How far one render still is from the film, on the envelopes and on the waveform.
struct Measured {
    coarse: VerifyStats,
    fine: VerifyStats,
    seeks: Vec<f64>,
}

impl Measured {
    /// Enough waveform matches to trust them over the envelopes.
    fn precise(&self) -> bool {
        self.fine.windows >= audio_align::FINE_MIN_WINDOWS
    }

    fn reported(&self) -> &VerifyStats {
        if self.precise() {
            &self.fine
        } else {
            &self.coarse
        }
    }

    /// Whether this render is closer to the film than `other`, judged on the most precise
    /// measurement both have.
    fn beats(&self, other: &Measured) -> bool {
        if self.precise() && other.precise() {
            self.fine.score() < other.fine.score()
        } else {
            self.coarse.score() < other.coarse.score()
        }
    }
}

impl RenderJob<'_> {
    /// Renders `pieces` and measures how far the result still is from the film.
    fn render_and_verify(
        &self,
        pieces: &[Piece],
        seeks: Option<&[f64]>,
        out: &Path,
        progress: &dyn Fn(f64),
    ) -> Result<Measured, String> {
        let seeks = render(
            self.staged,
            pieces,
            seeks,
            self.channels,
            out,
            self.cancel,
            &|p| progress(p * 0.6),
        )?;
        let mut recorder = TapRecorder::new(&audio_align::rendered_tap_ranges(self.taps));
        let rendered = decode_features(
            &out.to_string_lossy(),
            &HashMap::new(),
            0,
            None,
            Some(&mut recorder),
            self.cancel,
            &mut |sec| progress(0.6 + (sec / self.duration.max(1.0)).min(1.0) * 0.4),
        )?;
        Ok(Measured {
            coarse: audio_align::verify(self.clips, self.duration, &rendered),
            fine: audio_align::verify_fine(self.taps, &recorder.finish()),
            seeks,
        })
    }
}

fn log_measured(label: &str, m: &Measured) {
    eprintln!(
        "[harbor::external-audio] {label} envelope windows={} median={:.2}ms p95={:.2}ms; waveform windows={} median={:.3}ms p95={:.3}ms",
        m.coarse.windows, m.coarse.median_ms, m.coarse.p95_ms, m.fine.windows, m.fine.median_ms, m.fine.p95_ms
    );
}

fn sync_with_progress(
    emit: &(dyn Fn(&str, f64) + Sync),
    reference: &Reference,
    job_id: &str,
    external: &Path,
    ordinal: u32,
    cancel: &AtomicBool,
) -> Result<SyncResult, String> {
    let dir = cache_dir();
    let _ = std::fs::create_dir_all(&dir);
    prune_cache(&dir);
    let key = cache_key(reference, external, ordinal);
    let out = dir.join(format!("{key}.mka"));
    let meta = dir.join(format!("{key}.json"));
    if out.is_file() {
        if let Some(mut cached) = std::fs::read(&meta)
            .ok()
            .and_then(|b| serde_json::from_slice::<SyncResult>(&b).ok())
        {
            cached.job_id = job_id.to_string();
            cached.source = reference.url.clone();
            cached.output_path = Some(out.to_string_lossy().into_owned());
            cached.cached = true;
            emit("done", 1.0);
            return Ok(cached);
        }
    }
    let info = probe_file(external)?;
    let stream = info
        .streams
        .get(ordinal as usize)
        .cloned()
        .ok_or("That audio track is not in the file")?;

    emit("prepare", 0.0);
    let staged_path = dir.join(format!("{key}.source.mka"));
    let staged = TempFile(staged_path.clone());
    stage(external, ordinal, &staged_path, cancel)?;

    emit("decode", 0.04);
    let ext_progress = Mutex::new(0f64);
    let ref_progress = Mutex::new(0f64);
    let report = |which: &Mutex<f64>, value: f64| {
        if let Ok(mut v) = which.lock() {
            *v = value;
        }
        let a = ext_progress.lock().map(|v| *v).unwrap_or(0.0);
        let b = ref_progress.lock().map(|v| *v).unwrap_or(0.0);
        emit("decode", 0.04 + (a * 0.3 + b * 0.7) * 0.5);
    };
    let ext_duration = info.duration_sec.max(1.0);
    let (ext, clips) = std::thread::scope(|scope| {
        let ext = scope.spawn(|| {
            decode_features(
                &staged.0.to_string_lossy(),
                &HashMap::new(),
                0,
                None,
                None,
                cancel,
                &mut |sec| report(&ext_progress, (sec / ext_duration).min(1.0)),
            )
        });
        let clips = reference_clips(reference, cancel, &|p| report(&ref_progress, p));
        (
            ext.join()
                .unwrap_or_else(|_| Err("Could not read this audio track".into())),
            clips,
        )
    });
    let ext = ext?;
    let (mut clips, mut taps) = clips?;

    emit("analyze", 0.54);
    let mut alignment = audio_align::analyze(&clips, reference.duration_sec, &ext, &mut |p| {
        emit("analyze", 0.54 + p as f64 * 0.05)
    });
    let streamed = is_http(&reference.url);
    if streamed && alignment.verdict != Verdict::Mismatch {
        let strays = alignment.stray_anchors();
        if !strays.is_empty()
            && widen_stray_clips(reference, &mut clips, &mut taps, &strays, cancel)? > 0
        {
            let before = alignment.segments.len();
            alignment = audio_align::reanalyze(
                &clips,
                reference.duration_sec,
                &ext,
                &alignment,
                &mut |p| emit("analyze", 0.59 + p as f64 * 0.03),
            );
            eprintln!(
                "[harbor::external-audio] {} stray matches widened: {before} segments -> {}",
                strays.len(),
                alignment.segments.len()
            );
        }
    }
    let mut cuts_unverified = false;
    if streamed && alignment.verdict != Verdict::Mismatch && alignment.segments.len() > 1 {
        let probed = probe_cuts(reference, &clips, &ext, &alignment.segments, cancel, &|p| {
            emit("analyze", 0.62 + p * 0.04)
        })?;
        cuts_unverified = probed.unpinned;
        if !probed.clips.is_empty() {
            let cuts = |segments: &[Segment]| {
                segments
                    .iter()
                    .skip(1)
                    .map(|s| format!("{:.2}s", s.start_sec))
                    .collect::<Vec<_>>()
                    .join(", ")
            };
            let before = cuts(&alignment.segments);
            clips.extend(probed.clips);
            taps.extend(probed.taps);
            clips.sort_by(|a, b| a.start_sec.total_cmp(&b.start_sec));
            alignment = audio_align::reanalyze(
                &clips,
                reference.duration_sec,
                &ext,
                &alignment,
                &mut |p| emit("analyze", 0.66 + p as f64 * 0.02),
            );
            eprintln!(
                "[harbor::external-audio] cuts between clips at [{before}] probed to [{}]{}",
                cuts(&alignment.segments),
                if cuts_unverified {
                    ", some unpinned"
                } else {
                    ""
                }
            );
        }
    }
    // A stretch the dub maps differently that still has no segment (its widening failed, or it
    // was past the clips widened) plays the wrong audio. A local film is decoded whole, so there
    // a stray match is one the analysis weighed and set aside.
    if streamed && alignment.verdict != Verdict::Mismatch {
        let strays = alignment.stray_anchors();
        if !strays.is_empty() {
            cuts_unverified = true;
            eprintln!(
                "[harbor::external-audio] stray matches left without a segment at {:?}",
                strays
                    .iter()
                    .map(|t| format!("{t:.2}s"))
                    .collect::<Vec<_>>()
            );
        }
    }
    let headline = alignment.headline_offset(reference.duration_sec);
    let speed = alignment
        .segments
        .iter()
        .max_by_key(|s| s.anchors)
        .map(|s| s.speed)
        .unwrap_or(alignment.ratio);
    let mut result = SyncResult {
        job_id: job_id.to_string(),
        verdict: match alignment.verdict {
            Verdict::Match => "match",
            Verdict::Partial => "partial",
            Verdict::Mismatch => "mismatch",
        }
        .into(),
        source: reference.url.clone(),
        output_path: None,
        unsynced_path: None,
        offset_sec: headline,
        speed,
        segments: alignment.segments.len(),
        matched: alignment.matched,
        windows: alignment.windows,
        confidence: (alignment.matched as f32 / alignment.windows.max(1) as f32).clamp(0.0, 1.0),
        verify_windows: 0,
        verify_median_ms: 0.0,
        verify_p95_ms: 0.0,
        corrected: false,
        cached: false,
        cuts_unverified,
    };
    eprintln!(
        "[harbor::external-audio] verdict={} windows={} matched={} segments={} offset={:.3}s speed={:.6}",
        result.verdict, result.windows, result.matched, result.segments, headline, speed
    );
    if alignment.verdict == Verdict::Mismatch {
        // A file with one audio stream is added as it is; only a choice among several needs its
        // stream kept apart.
        if info.streams.len() > 1 {
            let unsynced = dir.join(format!("{key}.unsynced.mka"));
            if std::fs::rename(&staged.0, &unsynced).is_ok() {
                result.unsynced_path = Some(unsynced.to_string_lossy().into_owned());
                if let Ok(mut kept) = kept_streams().lock() {
                    kept.insert(job_id.to_string(), unsynced);
                }
            }
        }
        emit("done", 1.0);
        return Ok(result);
    }

    // Raw streams (.thd, some .dts) carry no container duration; the decoded length is exact.
    let ext_length = if info.duration_sec > 0.0 {
        info.duration_sec
    } else {
        ext.duration_sec()
    };
    let pieces = audio_align::pieces(&alignment, reference.duration_sec, ext_length);
    let job = RenderJob {
        staged: &staged.0,
        channels: stream.channels,
        clips: &clips,
        taps: &taps,
        duration: reference.duration_sec,
        cancel,
    };
    emit("render", 0.68);
    let mut measured = job.render_and_verify(&pieces, None, &out, &|p| {
        emit(if p < 0.6 { "render" } else { "verify" }, 0.68 + p * 0.16)
    })?;
    log_measured("verify", &measured);

    // Closed loop: whatever error the first render still shows is measured on the result itself,
    // so a second render that moves each piece by it lands on the film's clock.
    if let Some(corrected) =
        audio_align::correct_pieces(&pieces, &measured.fine.samples, &measured.coarse.samples)
    {
        let retry_path = dir.join(format!("{key}.retry.mka"));
        let retry = TempFile(retry_path.clone());
        emit("refine", 0.84);
        let second =
            job.render_and_verify(&corrected, Some(&measured.seeks), &retry_path, &|p| {
                emit("refine", 0.84 + p * 0.15)
            })?;
        log_measured("refined", &second);
        if second.beats(&measured) && std::fs::rename(&retry.0, &out).is_ok() {
            measured = second;
            result.corrected = true;
        }
    }

    let stats = measured.reported();
    result.verify_windows = stats.windows;
    result.verify_median_ms = stats.median_ms;
    result.verify_p95_ms = stats.p95_ms;
    result.output_path = Some(out.to_string_lossy().into_owned());
    if let Ok(bytes) = serde_json::to_vec(&result) {
        let _ = std::fs::write(&meta, bytes);
    }
    emit("done", 1.0);
    Ok(result)
}

#[tauri::command]
pub async fn external_audio_sync(
    app: AppHandle,
    state: State<'_, MpvState>,
    request: SyncRequest,
) -> Result<SyncResult, String> {
    let external = chosen_file(&request.path)?;
    let (_, now) = playing(&state).await?;
    if now.duration_sec <= 0.0 {
        return Err("Wait until the film has started, then try again.".into());
    }
    let ordinal = reference_ordinal(&now.tracks)
        .ok_or("This film has no audio of its own to compare with.")?;
    let reference = Reference {
        url: now.source,
        headers: now.headers,
        ordinal,
        duration_sec: now.duration_sec,
    };
    let (guard, cancel) = JobGuard::start(&request.job_id);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let gate = ProgressGate::new();
        let emit = |stage: &str, progress: f64| {
            if !gate.pass(stage, progress, Instant::now()) {
                return;
            }
            let _ = app.emit(
                PROGRESS_EVENT,
                Progress {
                    job_id: &request.job_id,
                    stage,
                    progress: progress as f32,
                },
            );
        };
        sync_with_progress(
            &emit,
            &reference,
            &request.job_id,
            &external,
            request.ordinal,
            &cancel,
        )
    })
    .await
    .map_err(|e| format!("sync task: {e}"))?
}

#[tauri::command]
pub fn external_audio_cancel(job_id: String) {
    if let Ok(map) = jobs().lock() {
        if let Some(flag) = map.get(&job_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

/// The streams kept apart for "Add it anyway", by sync job, until they are added or let go. The
/// page names the job, never a file, so it can only ever delete what a sync kept.
fn kept_streams() -> &'static Mutex<HashMap<String, PathBuf>> {
    static KEPT: OnceLock<Mutex<HashMap<String, PathBuf>>> = OnceLock::new();
    KEPT.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Deletes the stream a sync kept for "Add it anyway" once the user declines it, instead of
/// leaving it to the cache prune.
#[tauri::command]
pub fn external_audio_discard(job_id: String) {
    let kept = kept_streams()
        .lock()
        .ok()
        .and_then(|mut m| m.remove(&job_id));
    if let Some(path) = kept {
        let _ = std::fs::remove_file(path);
    }
}

// ---------------------------------------------------------------------------------------------
// Attaching and removing

/// A track title mpv shows in the menu: one line, of a sensible length.
fn clean_title(title: &str) -> String {
    let one_line: String = title.chars().filter(|c| !c.is_control()).collect();
    let trimmed = one_line.trim();
    let short: String = trimmed.chars().take(120).collect();
    if short.is_empty() {
        "Audio".into()
    } else {
        short
    }
}

/// An ISO 639 code, or nothing.
fn clean_language(language: Option<&str>) -> String {
    language
        .map(str::trim)
        .filter(|l| (2..=3).contains(&l.len()) && l.chars().all(|c| c.is_ascii_alphabetic()))
        .map(str::to_ascii_lowercase)
        .unwrap_or_default()
}

/// mpv's `audio-add` for an added track, selected at once. `cached` selects the track already
/// loaded from that file instead of adding it again: the same dub picked twice comes back from the
/// sync cache as the same file, and a second press of "Add it anyway" names the same stream.
fn audio_add_args<'a>(file: &'a str, title: &'a str, language: &'a str) -> [&'a str; 5] {
    ["audio-add", file, "cached", title, language]
}

#[tauri::command]
pub async fn external_audio_attach(
    state: State<'_, MpvState>,
    request: AttachRequest,
) -> Result<(), String> {
    let path = chosen_file(&request.path)?;
    let (mpv, now) = playing(&state).await?;
    if now.source != request.source {
        return Err(FILM_CHANGED.into());
    }
    let file = path.to_string_lossy().into_owned();
    let title = clean_title(&request.title);
    let language = clean_language(request.language.as_deref());
    crate::mpv::mpv_argv_command(&mpv, &audio_add_args(&file, &title, &language))?;
    // Playing now, and saved from this file if asked: no longer the user's to discard.
    if let Ok(mut kept) = kept_streams().lock() {
        kept.retain(|_, p| p != &path);
    }
    crate::mpv::resync_audio_after_switch(&mpv);
    Ok(())
}

/// What plays once the added track `removing` is gone: the film's own default track, else its
/// first, else another added one. mpv itself selects nothing in place of a removed track that was
/// playing, which would leave the film silent.
fn replacement_track(tracks: &[PlayerAudioTrack], removing: i64) -> Option<i64> {
    let others = || tracks.iter().filter(|t| t.id != removing);
    others()
        .find(|t| !t.external && t.default)
        .or_else(|| others().find(|t| !t.external))
        .or_else(|| others().next())
        .map(|t| t.id)
}

#[tauri::command]
pub async fn external_audio_remove(
    state: State<'_, MpvState>,
    track_id: i64,
) -> Result<(), String> {
    let (mpv, now) = playing(&state).await?;
    let Some(track) = now.tracks.iter().find(|t| t.id == track_id && t.external) else {
        return Err("Only added audio can be removed".into());
    };
    let was_playing = track.selected;
    if was_playing {
        if let Some(id) = replacement_track(&now.tracks, track_id) {
            let _ = mpv.set_property("aid", id);
        }
    }
    crate::mpv::mpv_argv_command(&mpv, &["audio-remove", &track_id.to_string()])?;
    if was_playing {
        crate::mpv::resync_audio_after_switch(&mpv);
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Saving a track

/// A file name every desktop system accepts: no reserved characters, no trailing dot or space.
fn safe_file_stem(name: &str) -> String {
    let mapped: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let collapsed = mapped.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = collapsed.chars().take(120).collect();
    let trimmed = short
        .trim_matches(|c: char| c == '.' || c.is_whitespace())
        .to_string();
    if trimmed.is_empty() {
        "Audio".into()
    } else {
        trimmed
    }
}

/// The film's name without a media extension, as mpv titles a local file by its file name.
fn film_name(title: &str, source: &str) -> String {
    let raw = if title.trim().is_empty() {
        source
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .to_string()
    } else {
        title.trim().to_string()
    };
    const MEDIA: &[&str] = &[
        "mkv", "mp4", "m4v", "avi", "mov", "webm", "ts", "m2ts", "wmv", "flv", "mpg", "mpeg",
    ];
    match raw.rsplit_once('.') {
        Some((stem, ext))
            if MEDIA.contains(&ext.to_ascii_lowercase().as_str()) && !stem.is_empty() =>
        {
            stem.to_string()
        }
        _ => raw,
    }
}

fn track_label(track: &PlayerAudioTrack, index: usize) -> String {
    match (&track.title, &track.lang) {
        (Some(title), Some(lang)) if !title.eq_ignore_ascii_case(lang) => {
            format!("{title} ({lang})")
        }
        (Some(title), _) => title.clone(),
        (None, Some(lang)) => lang.clone(),
        (None, None) => format!("Audio {}", index + 1),
    }
}

/// `<dir>/<stem>.mka`, or `<stem> (2).mka` and so on when that name is taken. Never an existing
/// file: past `(999)` there is no name left rather than one to overwrite.
fn unique_destination(dir: &Path, stem: &str) -> Option<PathBuf> {
    std::iter::once(dir.join(format!("{stem}.mka")))
        .chain((2..1000).map(|n| dir.join(format!("{stem} ({n}).mka"))))
        .find(|p| !p.exists())
}

fn run_export(
    emit: &dyn Fn(f64),
    url: &str,
    headers: &HashMap<String, String>,
    ordinal: u32,
    duration: f64,
    dest: &Path,
    cancel: &AtomicBool,
) -> Result<String, String> {
    let partial = dest.with_extension("partial.mka");
    let mut cmd = Command::new(ffmpeg_path()?);
    cmd.args(["-hide_banner", "-v", "error", "-nostdin", "-y"]);
    push_input(&mut cmd, url, headers);
    cmd.arg("-map")
        .arg(format!("0:a:{ordinal}"))
        .args([
            "-vn",
            "-sn",
            "-dn",
            "-c:a",
            "copy",
            "-f",
            "matroska",
            "-progress",
            "pipe:1",
            "-nostats",
        ])
        .arg(&partial)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let running = spawn(cmd)?;
    let err_reader = running.stderr_reader();
    running.follow_progress(cancel, &|sec| {
        if duration > 0.0 {
            emit((sec / duration).clamp(0.0, 0.99));
        }
    });
    if cancel.load(Ordering::SeqCst) {
        drop(running);
        let _ = std::fs::remove_file(&partial);
        return Err("cancelled".into());
    }
    let status = running
        .child()
        .wait()
        .map_err(|_| "Could not save this audio track".to_string())?;
    let stderr = err_reader.join().unwrap_or_default();
    if !status.success() {
        let _ = std::fs::remove_file(&partial);
        return Err(format!(
            "Could not save this audio track: {}",
            last_line(&stderr)
        ));
    }
    std::fs::rename(&partial, dest).map_err(|_| "Could not save this audio track".to_string())?;
    emit(1.0);
    Ok(dest.to_string_lossy().into_owned())
}

/// Saves one audio track of the film, whole and unchanged, into the Downloads folder.
#[tauri::command]
pub async fn audio_track_export(
    app: AppHandle,
    state: State<'_, MpvState>,
    request: ExportRequest,
) -> Result<String, String> {
    let (_, now) = playing(&state).await?;
    let index = now
        .tracks
        .iter()
        .position(|t| t.id == request.track_id)
        .ok_or("That audio track is no longer available")?;
    let track = &now.tracks[index];
    // An added track is saved from its own file, never from the film: falling back to the film
    // would write its first audio track under the added track's name.
    let (url, headers, ordinal) = if track.external {
        let (file, ordinal) =
            external_source(&now.tracks, track.id).ok_or("This source cannot be saved")?;
        (file, HashMap::new(), ordinal)
    } else {
        let ordinal =
            embedded_ordinal(&now.tracks, track.id).ok_or("This source cannot be saved")?;
        (now.source.clone(), now.headers.clone(), ordinal)
    };
    if !is_http(&url) && local_path(&url).is_none() {
        return Err("This source cannot be saved".into());
    }
    let downloads = app
        .path()
        .download_dir()
        .map_err(|_| "The Downloads folder is not available".to_string())?;
    std::fs::create_dir_all(&downloads)
        .map_err(|_| "The Downloads folder is not available".to_string())?;
    let stem = safe_file_stem(&format!(
        "{} - {}",
        film_name(&now.title, &now.source),
        track_label(track, index)
    ));
    let dest = unique_destination(&downloads, &stem).ok_or_else(|| {
        format!("Could not save this audio track: Downloads already has 999 copies of {stem}")
    })?;
    let duration = now.duration_sec;
    let (guard, cancel) = JobGuard::start(&request.job_id);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let gate = ProgressGate::new();
        let emit = |progress: f64| {
            if !gate.pass("export", progress, Instant::now()) {
                return;
            }
            let _ = app.emit(
                PROGRESS_EVENT,
                Progress {
                    job_id: &request.job_id,
                    stage: "export",
                    progress: progress as f32,
                },
            );
        };
        run_export(&emit, &url, &headers, ordinal, duration, &dest, &cancel)
    })
    .await
    .map_err(|e| format!("export task: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tracks() -> Vec<PlayerAudioTrack> {
        audio_tracks_from(&json!([
            { "id": 1, "type": "video", "selected": true },
            { "id": 1, "type": "audio", "lang": "eng", "title": "English 5.1", "default": true },
            { "id": 2, "type": "audio", "lang": "jpn", "selected": true },
            { "id": 1, "type": "sub", "lang": "ara" },
            { "id": 3, "type": "audio", "external": true, "external-filename": "C:/dubs/film.ar.mka", "lang": "ara" },
            { "id": 4, "type": "audio", "external": true, "external-filename": "C:/dubs/two.mkv" },
            { "id": 5, "type": "audio", "external": true, "external-filename": "C:/dubs/two.mkv" },
        ]))
    }

    #[test]
    fn reads_only_audio_tracks_from_the_track_list() {
        let list = tracks();
        assert_eq!(
            list.iter().map(|t| t.id).collect::<Vec<_>>(),
            [1, 2, 3, 4, 5]
        );
        assert_eq!(list[0].title.as_deref(), Some("English 5.1"));
        assert!(list[0].default && !list[0].selected);
        assert!(list[2].external);
    }

    #[test]
    fn maps_track_ids_to_ffmpeg_stream_positions() {
        let list = tracks();
        assert_eq!(embedded_ordinal(&list, 2), Some(1));
        assert_eq!(embedded_ordinal(&list, 3), None);
        assert_eq!(
            external_source(&list, 3),
            Some(("C:/dubs/film.ar.mka".into(), 0))
        );
        // A second stream of the same added file is its second audio stream.
        assert_eq!(
            external_source(&list, 5),
            Some(("C:/dubs/two.mkv".into(), 1))
        );
        assert_eq!(external_source(&list, 1), None);
    }

    #[test]
    fn compares_against_the_films_own_selected_track() {
        let mut list = tracks();
        assert_eq!(reference_ordinal(&list), Some(1));
        // While an added dub plays, the film's default track is the reference.
        for t in &mut list {
            t.selected = t.id == 3;
        }
        assert_eq!(reference_ordinal(&list), Some(0));
        let only_added: Vec<PlayerAudioTrack> = list.into_iter().filter(|t| t.external).collect();
        assert_eq!(reference_ordinal(&only_added), None);
    }

    #[test]
    fn local_paths_never_receive_http_options() {
        let mut cmd = Command::new("ffmpeg");
        push_input(
            &mut cmd,
            "C:/films/movie.mkv",
            &HashMap::from([("User-Agent".into(), "x".into())]),
        );
        let args: Vec<String> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(args, ["-i", "C:/films/movie.mkv"]);
        let mut cmd = Command::new("ffmpeg");
        push_input(&mut cmd, "https://cdn.example/movie.mkv", &HashMap::new());
        let args: Vec<String> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert!(args.contains(&"-user_agent".to_string()));
        assert_eq!(
            args.last().map(String::as_str),
            Some("https://cdn.example/movie.mkv")
        );
    }

    #[test]
    fn file_urls_become_paths_and_other_schemes_are_refused() {
        #[cfg(windows)]
        assert_eq!(
            local_path("file:///C:/My%20Films/a.mkv"),
            Some(PathBuf::from("C:\\My Films\\a.mkv"))
        );
        #[cfg(not(windows))]
        assert_eq!(
            local_path("file:///home/me/My%20Films/a.mkv"),
            Some(PathBuf::from("/home/me/My Films/a.mkv"))
        );
        assert_eq!(local_path("smb://nas/a.mkv"), None);
        assert_eq!(local_path("https://x/a.mkv"), None);
        assert_eq!(local_path("D:\\a.mka"), Some(PathBuf::from("D:\\a.mka")));
    }

    #[test]
    fn guesses_dub_language_from_the_name() {
        assert_eq!(
            guess_language(Path::new("فيلم Monsters, Inc. 2001 مدبلج.mka")).as_deref(),
            Some("ara")
        );
        assert_eq!(
            guess_language(Path::new("Sonic.2020.720p.Arabic.Dub.mkv")).as_deref(),
            Some("ara")
        );
        assert_eq!(
            guess_language(Path::new("Sonic.2020.FRENCH.720p.mkv")).as_deref(),
            Some("fre")
        );
        assert_eq!(guess_language(Path::new("Sonic.2020.720p.mkv")), None);
        // A two-letter code counts only where release names put it, at the end.
        assert_eq!(
            guess_language(Path::new("Film.2020.ar.mka")).as_deref(),
            Some("ara")
        );
        assert_eq!(
            guess_language(Path::new("Film 2020 [DE].ac3")).as_deref(),
            Some("ger")
        );
        assert_eq!(guess_language(Path::new("It.2017.1080p.mkv")), None);
        assert_eq!(
            guess_language(Path::new("La Casa de Papel S01E01.mkv")),
            None
        );
        assert_eq!(
            guess_language(Path::new("La Casa de Papel S01E01 Castellano.mka")).as_deref(),
            Some("spa")
        );
        // The extension is not a word of the name.
        assert_eq!(guess_language(Path::new("Film 2020.ts")), None);
        // Persian and Urdu share the Arabic script but not all of its letters.
        assert_eq!(guess_language(Path::new("فیلم دوبله فارسی.mka")), None);
        assert_eq!(
            guess_language(Path::new("فيلم مدبلج عربي.mka")).as_deref(),
            Some("ara")
        );
    }

    #[test]
    fn removing_the_playing_added_track_falls_back_to_the_films_own() {
        let mut list = tracks();
        for t in &mut list {
            t.selected = t.id == 3;
        }
        // The film's default track, not merely its first.
        assert_eq!(replacement_track(&list, 3), Some(1));
        for t in &mut list {
            t.default = false;
        }
        assert_eq!(replacement_track(&list, 3), Some(1));
        // A film with no audio of its own keeps playing another added track.
        let only_added: Vec<PlayerAudioTrack> = list.into_iter().filter(|t| t.external).collect();
        assert_eq!(replacement_track(&only_added, 3), Some(4));
        assert_eq!(replacement_track(&only_added[..1], 3), None);
    }

    #[test]
    fn surround_sources_keep_five_one() {
        assert_eq!(layout_for(8), ("5.1", "640k"));
        assert_eq!(layout_for(6), ("5.1", "640k"));
        assert_eq!(layout_for(2), ("stereo", "448k"));
        assert_eq!(layout_for(1), ("mono", "192k"));
    }

    #[test]
    fn saved_tracks_get_safe_readable_names() {
        assert_eq!(
            film_name("Monsters.Inc.2001.2160p.mkv", ""),
            "Monsters.Inc.2001.2160p"
        );
        assert_eq!(
            film_name("", "https://cdn.example/a/Movie.2020.mp4?token=1"),
            "Movie.2020"
        );
        assert_eq!(
            film_name("Episode 3: The Return", "x"),
            "Episode 3: The Return"
        );
        assert_eq!(
            safe_file_stem("Episode 3: The Return - Arabic (ara)"),
            "Episode 3 The Return - Arabic (ara)"
        );
        assert_eq!(safe_file_stem("..  ..."), "Audio");
        assert_eq!(safe_file_stem("a\u{0007}b?.\n"), "a b");
        let track = PlayerAudioTrack {
            id: 2,
            external: false,
            external_filename: None,
            lang: Some("ara".into()),
            title: None,
            selected: false,
            default: false,
        };
        assert_eq!(track_label(&track, 1), "ara");
        assert_eq!(
            track_label(
                &PlayerAudioTrack {
                    lang: None,
                    ..track.clone()
                },
                1
            ),
            "Audio 2"
        );
        assert_eq!(
            track_label(
                &PlayerAudioTrack {
                    title: Some("Commentary".into()),
                    ..track
                },
                1
            ),
            "Commentary (ara)"
        );
    }

    #[test]
    fn a_taken_name_gets_a_number() {
        let dir = std::env::temp_dir().join(format!("harbor-export-test-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let first = unique_destination(&dir, "Film - ara").unwrap();
        assert_eq!(first, dir.join("Film - ara.mka"));
        std::fs::write(&first, b"x").unwrap();
        assert_eq!(
            unique_destination(&dir, "Film - ara"),
            Some(dir.join("Film - ara (2).mka"))
        );
        // Once every numbered name is taken there is none left, never one to overwrite.
        for n in 2..1000 {
            std::fs::write(dir.join(format!("Film - ara ({n}).mka")), b"x").unwrap();
        }
        assert_eq!(unique_destination(&dir, "Film - ara"), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn attached_titles_and_languages_are_cleaned() {
        assert_eq!(
            clean_title("  Arabic dub\n · Synced "),
            "Arabic dub · Synced"
        );
        assert_eq!(clean_title("\u{0000}"), "Audio");
        assert_eq!(clean_language(Some("ARA")), "ara");
        assert_eq!(clean_language(Some("ara,select")), "");
        assert_eq!(clean_language(None), "");
    }

    #[test]
    fn streamed_films_are_sampled_across_their_whole_length() {
        let starts = network_clip_starts(6000.0);
        assert_eq!(starts.len(), NETWORK_CLIPS);
        assert!(starts[0] > 200.0 && *starts.last().unwrap() < 5800.0);
        assert!(network_clip_starts(20.0).is_empty());
        // FFmpeg seeks to what `-ss` says, in whole milliseconds; the taps assume the same start.
        let odd = network_clip_starts(4288.064);
        assert!(
            odd.iter()
                .all(|s| (s * 1000.0 - (s * 1000.0).round()).abs() < 1e-6),
            "{odd:?}"
        );
        assert_eq!(format!("{:.3}", odd[3]).parse::<f64>().unwrap(), odd[3]);
    }

    #[test]
    fn progress_reaches_the_page_ten_times_a_second_at_most() {
        let gate = ProgressGate::new();
        let start = Instant::now();
        // A decoder reporting every 0.2 ms for a second, as it does on every pipe read.
        let sent = (0..5000u64)
            .filter(|&i| {
                gate.pass(
                    "decode",
                    i as f64 / 5000.0 * 0.5,
                    start + Duration::from_micros(200 * i),
                )
            })
            .count();
        assert!((5..=11).contains(&sent), "{sent}");
        // A new stage and the end always go through, the end only once.
        let later = |ms| start + Duration::from_millis(ms);
        assert!(gate.pass("analyze", 0.5, later(1001)));
        assert!(!gate.pass("analyze", 0.5001, later(1300)));
        assert!(gate.pass("done", 1.0, later(1302)));
        assert!(!gate.pass("done", 1.0, later(1500)));
    }

    #[test]
    fn a_cut_on_the_edge_of_a_streamed_films_clip_is_probed_between_the_clips() {
        let clip = |start: f64| RefClip {
            start_sec: start,
            features: Features {
                data: vec![0.0; (30.0 * audio_align::FPS) as usize * audio_align::BANDS],
            },
        };
        let clips = [clip(563.0), clip(637.0), clip(900.0)];
        // Placed at the end of the clip before the stretch, or at the start of the one after.
        assert_eq!(uncovered_around(&clips, 592.6), Some((593.0, 637.0)));
        assert_eq!(uncovered_around(&clips, 637.5), Some((593.0, 637.0)));
        // Inside a clip the analysis saw the cut itself.
        assert_eq!(uncovered_around(&clips, 650.0), None);
        assert_eq!(uncovered_around(&clips, 575.0), None);
    }

    #[test]
    fn the_same_dub_added_twice_is_selected_not_duplicated() {
        assert_eq!(
            audio_add_args("C:/cache/a1b2.mka", "Dub · Synced", "ara"),
            [
                "audio-add",
                "C:/cache/a1b2.mka",
                "cached",
                "Dub · Synced",
                "ara"
            ]
        );
    }

    #[test]
    fn a_piece_read_from_the_start_keeps_no_encoder_delay() {
        // `-ss 0` would make FFmpeg keep an AAC file's 1024 priming samples.
        assert_eq!(read_window(0.0, 12.5), ["-t", "12.500000"]);
        assert_eq!(
            read_window(649.2, 12.5),
            ["-ss", "649.200000", "-t", "12.500000"]
        );
    }

    #[test]
    fn a_dub_with_many_cuts_probes_four_and_marks_the_rest_approximate() {
        let clip = |start: f64| RefClip {
            start_sec: start,
            features: Features {
                data: vec![0.0; (30.0 * audio_align::FPS) as usize * audio_align::BANDS],
            },
        };
        let clips: Vec<RefClip> = (0..10).map(|i| clip(i as f64 * 100.0)).collect();
        let segment = |start_sec: f64, end_sec: f64| Segment {
            start_sec,
            end_sec,
            speed: 1.0,
            intercept: 0.0,
            anchors: 10,
            rms_ms: 1.0,
        };
        // Six cuts, each on the edge of a clip.
        let mut segments = Vec::new();
        let mut start = 0.0;
        for end in [30.0, 130.0, 230.0, 330.0, 430.0, 530.0] {
            segments.push(segment(start, end));
            start = end;
        }
        segments.push(segment(start, 1000.0));
        assert_eq!(
            cuts_to_probe(&clips, &segments),
            (
                vec![
                    (0, 30.0, 100.0),
                    (1, 130.0, 200.0),
                    (2, 230.0, 300.0),
                    (3, 330.0, 400.0)
                ],
                true
            )
        );
        // A cut inside a clip was placed from the film itself and needs no probe.
        let segments = [
            segment(0.0, 115.0),
            segment(115.0, 230.0),
            segment(230.0, 1000.0),
        ];
        assert_eq!(
            cuts_to_probe(&clips, &segments),
            (vec![(1, 230.0, 300.0)], false)
        );
    }

    #[test]
    fn a_clip_whose_match_no_segment_kept_is_widened_within_its_neighbours() {
        let clip = |start: f64, len: f64| RefClip {
            start_sec: start,
            features: Features {
                data: vec![0.0; (len * audio_align::FPS) as usize * audio_align::BANDS],
            },
        };
        let clips = [clip(171.5, 30.0), clip(434.5, 30.0), clip(697.6, 30.0)];
        // Two strays in one clip widen it once, by the same amount each side.
        assert_eq!(
            widened_spans(&clips, &[449.5, 452.0], 4288.0),
            vec![(1, 418.5, 480.5)]
        );
        // Never into a neighbour or past the film's ends.
        let tight = [clip(0.0, 30.0), clip(40.0, 30.0)];
        assert_eq!(
            widened_spans(&tight, &[10.0, 55.0], 80.0),
            vec![(0, 0.0, 40.0), (1, 30.0, 80.0)]
        );
        // A stretch decoded wide already, or between clips, has nothing to widen.
        let wide = [clip(100.0, WIDE_CLIP_SEC)];
        assert!(widened_spans(&wide, &[120.0, 300.0], 600.0).is_empty());
    }

    /// Syncs a real dub to a real film. Run with `HARBOR_SYNC_REF=<film> HARBOR_SYNC_REF_TRACK=<n>
    /// HARBOR_SYNC_EXT=<audio file> cargo test --lib live_sync -- --ignored --nocapture`, and
    /// `HARBOR_SYNC_EXT_TRACK=<n>` for another audio stream of that file than its first.
    /// `HARBOR_SYNC_EXPECT=mismatch` checks that a dub of another film is refused instead.
    #[test]
    #[ignore]
    fn live_sync_of_a_real_dub() {
        let (Ok(film), Ok(external)) = (
            std::env::var("HARBOR_SYNC_REF"),
            std::env::var("HARBOR_SYNC_EXT"),
        ) else {
            return;
        };
        let ordinal = std::env::var("HARBOR_SYNC_REF_TRACK")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        let ext_ordinal = std::env::var("HARBOR_SYNC_EXT_TRACK")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        let expect = std::env::var("HARBOR_SYNC_EXPECT").unwrap_or_else(|_| "match".into());
        let duration = probe_file(Path::new(&film))
            .expect("probe film")
            .duration_sec;
        let reference = Reference {
            url: film,
            headers: HashMap::new(),
            ordinal,
            duration_sec: duration,
        };
        let cancel = AtomicBool::new(false);
        let started = std::time::Instant::now();
        let last = Mutex::new(String::new());
        let external = PathBuf::from(external);
        // A fresh analysis every run: remove what an earlier run cached.
        let key = cache_key(&reference, &external, ext_ordinal);
        let _ = std::fs::remove_file(cache_dir().join(format!("{key}.json")));
        let result = sync_with_progress(
            &|stage, p| {
                let line = format!("{stage} {}0%", (p * 10.0).floor() as u32);
                let mut last = last.lock().unwrap();
                if *last != line {
                    eprintln!(
                        "[live-sync] {line} at {:.1}s",
                        started.elapsed().as_secs_f64()
                    );
                    *last = line;
                }
            },
            &reference,
            "live",
            &external,
            ext_ordinal,
            &cancel,
        )
        .expect("sync");
        eprintln!(
            "[live-sync] {result:?} in {:.1}s",
            started.elapsed().as_secs_f64()
        );
        if expect == "mismatch" {
            assert_eq!(result.verdict, "mismatch", "{result:?}");
            assert!(result.output_path.is_none());
            // "Add it anyway" gets the chosen stream on its own when the file has several.
            let streams = probe_file(&external).expect("probe audio").streams.len();
            assert_eq!(
                result
                    .unsynced_path
                    .as_deref()
                    .is_some_and(|p| Path::new(p).is_file()),
                streams > 1,
                "{result:?}"
            );
            return;
        }
        assert_eq!(result.verdict, expect, "{result:?}");
        assert!(result
            .output_path
            .as_deref()
            .is_some_and(|p| Path::new(p).is_file()));
        assert!(result.verify_windows >= 10, "{result:?}");
        assert!(result.verify_p95_ms < 25.0, "{result:?}");
        assert!(result.verify_median_ms.abs() < 6.0, "{result:?}");
    }
}
