use crate::ytdlp_update::YtDlpOutput;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use tauri_plugin_shell::process::{Command, CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const MERGED_DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(240);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(120);
const CACHE_MAX_BYTES: u64 = 1_500_000_000;
const CACHE_MAX_AGE: Duration = Duration::from_secs(14 * 24 * 60 * 60);

const FORMAT_LOW: &str = "best[height<=360][ext=mp4][vcodec!=none][acodec!=none]";
const FORMAT_HIGH: &str = "best[height<=720][ext=mp4][vcodec!=none][acodec!=none]";
const FORMAT_1080: &str =
    "bestvideo[height<=1080][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/bestvideo[height<=1080]+bestaudio/best[height<=1080]";
const FORMAT_BEST: &str =
    "bestvideo[ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/bestvideo+bestaudio/best";
const FORMAT_LOW_MERGED: &str =
    "bestvideo[height<=360][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=360]+bestaudio/best[height<=360][ext=mp4][vcodec!=none][acodec!=none]";
const FORMAT_HIGH_MERGED: &str =
    "bestvideo[height<=720][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720][ext=mp4][vcodec!=none][acodec!=none]";

fn cache_dir() -> PathBuf {
    std::env::temp_dir().join("harbor-trailers")
}

fn sanitize_id(id: &str) -> Result<String, String> {
    let safe: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if safe.is_empty() {
        return Err("invalid video id".to_string());
    }
    Ok(safe)
}

fn normalize_quality(q: Option<String>) -> &'static str {
    match q.as_deref() {
        Some("low") | Some("360p") => "360p",
        Some("1080p") => "1080p",
        Some("best") => "best",
        _ => "720p",
    }
}

fn quality_path(id: &str, quality: &str) -> PathBuf {
    cache_dir().join(format!("v2-{}-{}.mp4", id, quality))
}

fn format_for(quality: &str, can_merge: bool) -> &'static str {
    match (quality, can_merge) {
        ("1080p", true) => FORMAT_1080,
        ("best", true) => FORMAT_BEST,
        ("360p", true) => FORMAT_LOW_MERGED,
        ("720p", true) => FORMAT_HIGH_MERGED,
        ("360p", false) => FORMAT_LOW,
        _ => FORMAT_HIGH,
    }
}

fn fallback_format(
    quality: &str,
    primary_merged: bool,
    ffmpeg_available: bool,
) -> Option<(&'static str, bool)> {
    if primary_merged {
        return Some((
            if quality == "360p" {
                FORMAT_LOW
            } else {
                FORMAT_HIGH
            },
            false,
        ));
    }
    if !ffmpeg_available {
        return None;
    }
    match quality {
        "360p" => Some((FORMAT_LOW_MERGED, true)),
        "720p" => Some((FORMAT_HIGH_MERGED, true)),
        _ => None,
    }
}

#[derive(Default, Deserialize, Serialize)]
struct DownloadMetadata {
    #[serde(default)]
    title: String,
    duration: Option<f64>,
    height: Option<u64>,
}

fn cached_info(
    path: &Path,
    size: u64,
    stream_url: Option<String>,
    meta: &DownloadMetadata,
) -> TrailerInfo {
    TrailerInfo {
        file_path: path.to_string_lossy().to_string(),
        stream_url,
        quality: meta
            .height
            .map(|height| format!("{height}p"))
            .unwrap_or_else(|| "unknown".into()),
        duration_seconds: meta.duration.unwrap_or(0.0) as u64,
        title: meta.title.clone(),
        size_bytes: size,
    }
}

// A command name can execute through PATH, but yt-dlp's --ffmpeg-location
// requires a filesystem path. Resolve it before passing it to the sidecar.
fn resolve_ffmpeg_path(candidate: &Path, search_path: &std::ffi::OsStr) -> Option<PathBuf> {
    std::iter::once(candidate.to_path_buf())
        .chain(std::env::split_paths(search_path).map(|dir| dir.join(candidate)))
        .filter(|path| path.is_file())
        .find_map(|path| path.canonicalize().ok())
}

fn download_metadata(output: &YtDlpOutput) -> Result<DownloadMetadata, String> {
    let stdout = String::from_utf8_lossy(&output.stdout);
    let json = stdout
        .lines()
        .find_map(|line| line.strip_prefix("HARBOR_TRAILER:"))
        .ok_or_else(|| "yt-dlp did not report completed trailer metadata".to_string())?;
    let metadata: DownloadMetadata =
        serde_json::from_str(json).map_err(|error| format!("trailer metadata: {error}"))?;
    if metadata.height.unwrap_or(0) == 0 {
        return Err("downloaded trailer has no video resolution".into());
    }
    Ok(metadata)
}

fn yt_dlp_failure(source: &str, label: &str, output: &YtDlpOutput) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let detail = if stderr.trim().is_empty() {
        stdout.trim()
    } else {
        stderr.trim()
    };
    let status = output
        .exit_code
        .map(|code| code.to_string())
        .unwrap_or_else(|| "signal".to_string());
    if detail.is_empty() {
        format!("{source} yt-dlp {label} exited with status {status}")
    } else {
        format!("{source} yt-dlp {label} exited with status {status}: {detail}")
    }
}

trait KillProcess {
    fn terminate(self);
}

impl KillProcess for CommandChild {
    fn terminate(self) {
        let _ = self.kill();
    }
}

fn ytdlp_temp_dir() -> PathBuf {
    std::env::temp_dir().join("harbor-ytdlp")
}

fn ytdlp_sidecar(app: &tauri::AppHandle, label: &str) -> Result<Command, String> {
    let command = app
        .shell()
        .sidecar("yt-dlp")
        .map_err(|error| format!("bundled yt-dlp {label} unavailable: {error}"))?;
    let dir = ytdlp_temp_dir();
    if std::fs::create_dir_all(&dir).is_err() {
        return Ok(command);
    }
    let path = dir.to_string_lossy().to_string();
    Ok(command
        .env("TMPDIR", &path)
        .env("TMP", &path)
        .env("TEMP", &path))
}

fn is_ytdlp_extraction(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        entry
            .file_name()
            .to_str()
            .is_some_and(|name| name.starts_with("yt_dlp"))
    })
}

fn purge_extractions(dir: &Path, min_age: Duration, attribute: bool, now: SystemTime) -> u32 {
    if std::fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_symlink()) {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        if !entry
            .file_name()
            .to_str()
            .is_some_and(|n| n.starts_with("_MEI"))
        {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let age = meta
            .modified()
            .ok()
            .and_then(|at| now.duration_since(at).ok())
            .unwrap_or_default();
        if age < min_age {
            continue;
        }
        let path = entry.path();
        if attribute && !is_ytdlp_extraction(&path) {
            continue;
        }
        if std::fs::remove_dir_all(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

fn is_darwin_user_temp(dir: &Path) -> bool {
    dir.starts_with("/var/folders") || dir.starts_with("/private/var/folders")
}

pub(crate) fn sweep_ytdlp_extractions() {
    let now = SystemTime::now();
    let mut removed = purge_extractions(&ytdlp_temp_dir(), Duration::from_secs(3600), false, now);
    let shared = std::env::temp_dir();
    if cfg!(target_os = "macos") && is_darwin_user_temp(&shared) {
        removed += purge_extractions(&shared, Duration::from_secs(6 * 3600), true, now);
    }
    if removed > 0 {
        eprintln!("[harbor::trailer] removed {removed} orphaned yt-dlp extraction directories");
    }
}

#[cfg(test)]
impl KillProcess for std::process::Child {
    fn terminate(mut self) {
        let _ = self.kill();
        let _ = self.wait();
    }
}

struct KillProcessOnDrop<T: KillProcess>(Option<T>);

impl<T: KillProcess> KillProcessOnDrop<T> {
    fn disarm(&mut self) {
        self.0.take();
    }
}

impl<T: KillProcess> Drop for KillProcessOnDrop<T> {
    fn drop(&mut self) {
        if let Some(child) = self.0.take() {
            child.terminate();
        }
    }
}

async fn collect_sidecar_output(
    command: Command,
    args: Vec<String>,
    label: &str,
) -> Result<YtDlpOutput, String> {
    let (mut events, child) = command
        .args(args)
        .spawn()
        .map_err(|error| format!("yt-dlp {label} could not start: {error}"))?;
    let mut child = KillProcessOnDrop(Some(child));
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    while let Some(event) = events.recv().await {
        match event {
            CommandEvent::Stdout(mut bytes) => {
                stdout.append(&mut bytes);
                stdout.push(b'\n');
            }
            CommandEvent::Stderr(mut bytes) => {
                stderr.append(&mut bytes);
                stderr.push(b'\n');
            }
            CommandEvent::Terminated(status) => {
                child.disarm();
                return Ok(YtDlpOutput {
                    success: status.code == Some(0),
                    exit_code: status.code,
                    stdout,
                    stderr,
                });
            }
            CommandEvent::Error(error) => {
                return Err(format!("yt-dlp {label}: {error}"));
            }
            _ => {}
        }
    }
    Err(format!("yt-dlp {label} ended without an exit status"))
}

pub(crate) async fn run_yt_dlp(
    app: &tauri::AppHandle,
    args: Vec<String>,
    timeout: Duration,
    label: &str,
) -> Result<YtDlpOutput, String> {
    #[cfg(target_os = "linux")]
    {
        let run = async {
            let system_failure = {
                let mut command = tokio::process::Command::new("yt-dlp");
                command.args(&args).kill_on_drop(true);
                match crate::child_pipe::output(&mut command).await {
                    Ok(output) => {
                        let output = YtDlpOutput {
                            success: output.status.success(),
                            exit_code: output.status.code(),
                            stdout: output.stdout,
                            stderr: output.stderr,
                        };
                        if output.success {
                            eprintln!("[harbor::trailer] system yt-dlp completed {label}");
                            return Ok(output);
                        }
                        yt_dlp_failure("system", label, &output)
                    }
                    Err(error) => format!("system yt-dlp {label} could not start: {error}"),
                }
            };
            eprintln!("[harbor::trailer] {system_failure}; trying bundled yt-dlp");

            let bundled = match ytdlp_sidecar(app, label) {
                Ok(command) => collect_sidecar_output(command, args, label).await,
                Err(error) => Err(error),
            };
            match bundled {
                Ok(output) => {
                    if output.success {
                        eprintln!("[harbor::trailer] bundled yt-dlp completed {label}");
                        Ok(output)
                    } else {
                        Err(format!(
                            "{system_failure}; {}",
                            yt_dlp_failure("bundled", label, &output)
                        ))
                    }
                }
                Err(bundled_failure) => Err(format!("{system_failure}; {bundled_failure}")),
            }
        };
        return tokio::time::timeout(timeout, run)
            .await
            .map_err(|_| format!("yt-dlp {label} timed out after {}s", timeout.as_secs()))?;
    }

    #[cfg(not(target_os = "linux"))]
    {
        let command = ytdlp_sidecar(app, label)?;
        let output = tokio::time::timeout(timeout, collect_sidecar_output(command, args, label))
            .await
            .map_err(|_| format!("yt-dlp {label} timed out"))??;
        Ok(output)
    }
}

fn download_args(format: &str, output: &str, url: &str, ffmpeg: Option<&Path>) -> Vec<String> {
    let mut args = vec![
        "-f".into(),
        format.into(),
        "-o".into(),
        output.into(),
        "--no-playlist".into(),
        "--no-warnings".into(),
        "--quiet".into(),
        "--force-overwrites".into(),
        "--no-mtime".into(),
        "--no-simulate".into(),
        "--print".into(),
        "after_move:HARBOR_TRAILER:{\"title\":%(title)j,\"duration\":%(duration)j,\"height\":%(height)j}".into(),
    ];
    if let Some(path) = ffmpeg {
        args.push("--ffmpeg-location".into());
        args.push(path.to_string_lossy().to_string());
        args.push("--merge-output-format".into());
        args.push("mp4".into());
    }
    args.push(url.into());
    args
}

fn completed_download(
    output: Result<YtDlpOutput, String>,
    label: &str,
) -> Result<YtDlpOutput, String> {
    match output {
        Ok(output) if output.success => Ok(output),
        Ok(output) => Err(yt_dlp_failure("bundled", label, &output)),
        Err(error) => Err(error),
    }
}

pub fn sweep_cache() {
    let dir = cache_dir();
    let entries = match std::fs::read_dir(&dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    let now = SystemTime::now();
    let mut keep: Vec<(PathBuf, SystemTime, u64)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if !meta.is_file() {
            continue;
        }
        let mtime = meta.modified().unwrap_or(now);
        let age = now.duration_since(mtime).unwrap_or_default();
        if age > CACHE_MAX_AGE {
            let _ = std::fs::remove_file(&path);
            continue;
        }
        keep.push((path, mtime, meta.len()));
    }
    let total: u64 = keep.iter().map(|(_, _, s)| s).sum();
    if total <= CACHE_MAX_BYTES {
        return;
    }
    keep.sort_by_key(|(_, m, _)| *m);
    let mut to_evict = total - CACHE_MAX_BYTES;
    for (path, _, size) in keep {
        if to_evict == 0 {
            break;
        }
        let _ = std::fs::remove_file(&path);
        to_evict = to_evict.saturating_sub(size);
    }
}

#[derive(Serialize)]
pub struct TrailerInfo {
    pub file_path: String,
    pub stream_url: Option<String>,
    pub quality: String,
    pub duration_seconds: u64,
    pub title: String,
    pub size_bytes: u64,
}

#[derive(Serialize)]
pub struct YoutubeStream {
    url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    audio_url: Option<String>,
    headers: std::collections::BTreeMap<String, String>,
    transcode: bool,
}

fn requested_height(quality: Option<&str>) -> Option<u64> {
    match quality {
        Some("360p") => Some(360),
        Some("720p") => Some(720),
        Some("1080p") => Some(1080),
        _ => None,
    }
}

fn format_has_audio(format: &serde_json::Value) -> bool {
    format["acodec"]
        .as_str()
        .is_some_and(|codec| !codec.is_empty() && codec != "none")
}

fn select_hls_video<'a>(
    formats: &'a [serde_json::Value],
    max_height: Option<u64>,
) -> Option<&'a serde_json::Value> {
    formats
        .iter()
        .filter(|format| {
            format["protocol"] == "m3u8_native"
                && format["vcodec"]
                    .as_str()
                    .is_some_and(|codec| codec.starts_with("avc1"))
                && format["url"].as_str().is_some()
                && format["height"]
                    .as_u64()
                    .is_some_and(|height| max_height.map_or(true, |cap| height <= cap))
        })
        .max_by_key(|format| format["height"].as_u64().unwrap_or(0))
}

fn select_hls_audio(formats: &[serde_json::Value]) -> Option<String> {
    formats
        .iter()
        .filter(|format| {
            format["protocol"] == "m3u8_native"
                && format["vcodec"].as_str() == Some("none")
                && format["url"].as_str().is_some()
        })
        .max_by_key(|format| {
            (
                format["language_preference"].as_i64().unwrap_or(0),
                format["format_id"]
                    .as_str()
                    .and_then(|id| id.split('-').next())
                    .and_then(|id| id.parse::<i64>().ok())
                    .unwrap_or(0),
            )
        })
        .and_then(|format| format["url"].as_str().map(str::to_string))
}

fn highest_video_height(formats: &[serde_json::Value]) -> u64 {
    formats
        .iter()
        .filter(|format| {
            format["url"].as_str().is_some()
                && format["vcodec"]
                    .as_str()
                    .is_some_and(|codec| !codec.is_empty() && codec != "none")
        })
        .filter_map(|format| format["height"].as_u64())
        .max()
        .unwrap_or(0)
}

fn select_muxed<'a>(
    formats: &'a [serde_json::Value],
    max_height: Option<u64>,
) -> Option<&'a serde_json::Value> {
    formats
        .iter()
        .filter(|format| {
            format["url"].as_str().is_some()
                && format["protocol"]
                    .as_str()
                    .is_some_and(|protocol| protocol != "m3u8_native" && protocol != "mhtml")
                && format["vcodec"]
                    .as_str()
                    .is_some_and(|codec| !codec.is_empty() && codec != "none")
                && format["acodec"]
                    .as_str()
                    .is_some_and(|codec| !codec.is_empty() && codec != "none")
                && format["height"]
                    .as_u64()
                    .is_some_and(|height| max_height.map_or(true, |cap| height <= cap))
        })
        .max_by_key(|format| format["height"].as_u64().unwrap_or(0))
}

fn stream_from_format(
    format: &serde_json::Value,
    audio_url: Option<String>,
    transcode: bool,
) -> Result<YoutubeStream, String> {
    let url = format["url"]
        .as_str()
        .filter(|url| url.starts_with("https://"))
        .ok_or_else(|| "YouTube did not return a playable stream".to_string())?;
    let headers = serde_json::from_value(
        format
            .get("http_headers")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({})),
    )
    .map_err(|_| "YouTube returned invalid request headers".to_string())?;
    Ok(YoutubeStream {
        url: url.to_string(),
        audio_url,
        headers,
        transcode,
    })
}

#[tauri::command]
pub async fn resolve_youtube_stream(
    video_id: String,
    quality: Option<String>,
    app: tauri::AppHandle,
) -> Result<YoutubeStream, String> {
    let id = sanitize_id(&video_id)?;
    // A muxed rendition lets every player backend consume one seekable URL.
    let args = vec![
        "--no-warnings".to_string(),
        "--no-playlist".to_string(),
        "--skip-download".to_string(),
        "-f".to_string(),
        "bestvideo[protocol=m3u8_native][vcodec^=avc1]/best".to_string(),
        "--dump-single-json".to_string(),
        format!("https://www.youtube.com/watch?v={id}"),
    ];
    let output =
        crate::ytdlp_update::run(&app, args, Duration::from_secs(45), "YouTube stream").await?;
    let metadata: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| "YouTube did not return stream metadata".to_string())?;
    let formats = metadata
        .get("formats")
        .and_then(serde_json::Value::as_array);

    // Addon YouTube sources call this without a quality preference. Keep the
    // master manifest there: those callers do not pass a separate audio URL
    // through the proxy.
    if quality.is_none() {
        if let Some(formats) = formats {
            if let Some(hls) = select_hls_video(formats, None) {
                let mut payload = hls.clone();
                payload["url"] = payload
                    .get("manifest_url")
                    .cloned()
                    .ok_or_else(|| "YouTube did not return an HLS master manifest".to_string())?;
                let stream = stream_from_format(&payload, None, true)?;
                verify_youtube_stream(&stream).await?;
                return Ok(stream);
            }
            if let Some(muxed) = select_muxed(formats, None) {
                let stream = stream_from_format(muxed, None, false)?;
                verify_youtube_stream(&stream).await?;
                return Ok(stream);
            }
        }
        let stream = parse_youtube_stream(&output.stdout)?;
        verify_youtube_stream(&stream).await?;
        return Ok(stream);
    }

    // Trailer playback always passes a quality. Play the selected HLS variant
    // directly: the master playlist lets FFmpeg pick the first (lowest)
    // rendition, and separate HLS audio must be muxed in.
    let max_height = requested_height(quality.as_deref());
    if let Some(formats) = formats {
        let available_height = highest_video_height(formats);
        let target_height = max_height.map_or(available_height, |cap| cap.min(available_height));
        if let Some(hls) = select_hls_video(formats, max_height) {
            let selected_height = hls["height"].as_u64().unwrap_or(0);
            if selected_height >= target_height {
                let audio_url =
                    if format_has_audio(hls) {
                        None
                    } else {
                        Some(select_hls_audio(formats).ok_or_else(|| {
                            "YouTube did not return an HLS audio stream".to_string()
                        })?)
                    };
                let stream = stream_from_format(hls, audio_url, true)?;
                verify_youtube_stream(&stream).await?;
                return Ok(stream);
            }
        }

        // Progressive streams are a single muxed URL, so they need no proxy
        // muxing. Only use one when it meets the requested quality.
        if let Some(muxed) = select_muxed(formats, max_height) {
            let selected_height = muxed["height"].as_u64().unwrap_or(0);
            if selected_height >= target_height {
                let stream = stream_from_format(muxed, None, false)?;
                verify_youtube_stream(&stream).await?;
                return Ok(stream);
            }
        }
    }

    // Let the caller use the download path, which merges the best available
    // video and audio, rather than silently playing below the selected quality.
    Err("YouTube has no stream at the requested quality".to_string())
}

async fn verify_youtube_stream(stream: &YoutubeStream) -> Result<(), String> {
    let video = verify_media_url(&stream.url, &stream.headers);
    let audio = async {
        match stream.audio_url.as_deref() {
            Some(url) => verify_media_url(url, &stream.headers).await,
            None => Ok(()),
        }
    };
    let (video, audio) = tokio::join!(video, audio);
    video?;
    audio?;
    Ok(())
}

async fn verify_media_url(
    url: &str,
    headers: &std::collections::BTreeMap<String, String>,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "Could not verify YouTube playback".to_string())?;
    let mut request = client.get(url);
    for (name, value) in headers {
        request = request.header(name, value);
    }
    // Extraction can succeed while the CDN refuses the URL. Test an actual
    // media GET, not HEAD, before publishing a source to the video element.
    let mut response = request
        .header(reqwest::header::RANGE, "bytes=0-")
        .send()
        .await
        .map_err(|_| "YouTube playback verification failed".to_string())?;
    if !response.status().is_success() {
        return Err(format!("YouTube rejected playback: {}", response.status()));
    }
    if response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("text/") || value.contains("json"))
    {
        return Err("YouTube returned a non-media response".to_string());
    }
    match response.chunk().await {
        Ok(Some(bytes)) if !bytes.is_empty() => Ok(()),
        _ => Err("YouTube returned no media bytes".to_string()),
    }
}

fn parse_youtube_stream(bytes: &[u8]) -> Result<YoutubeStream, String> {
    let payload: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|_| "YouTube did not return stream metadata".to_string())?;
    stream_from_format(&payload, None, false)
}

#[tauri::command]
pub async fn fetch_trailer(
    video_id: String,
    quality: Option<String>,
    app: tauri::AppHandle,
    proxy_state: tauri::State<'_, crate::stream_proxy::ProxyState>,
) -> Result<TrailerInfo, String> {
    let quality = normalize_quality(quality);
    let safe_id = sanitize_id(&video_id)?;
    let dir = cache_dir();
    let file_path = quality_path(&safe_id, quality);

    if let Ok(meta) = std::fs::metadata(&file_path) {
        if meta.len() > 1024 {
            if let Ok(json) = std::fs::read(file_path.with_extension("json")) {
                if let Ok(metadata) = serde_json::from_slice::<DownloadMetadata>(&json) {
                    let stream_url = trailer_stream_url(&proxy_state, &file_path).await?;
                    return Ok(cached_info(&file_path, meta.len(), stream_url, &metadata));
                }
            }
        }
    }

    std::fs::create_dir_all(&dir).map_err(|e| format!("cache dir: {}", e))?;
    let url = format!("https://www.youtube.com/watch?v={}", video_id);

    let file_path_str = file_path.to_string_lossy().to_string();
    let ffmpeg = crate::transcode::locate_ffmpeg()
        .and_then(|path| resolve_ffmpeg_path(&path, &std::env::var_os("PATH").unwrap_or_default()));
    let wants_merge = ffmpeg.is_some();
    let effective_format = format_for(quality, wants_merge);
    let merge_ffmpeg = if wants_merge { ffmpeg.as_deref() } else { None };
    let dl_args = download_args(effective_format, &file_path_str, &url, merge_ffmpeg);
    let dl_timeout = if wants_merge {
        MERGED_DOWNLOAD_TIMEOUT
    } else {
        DOWNLOAD_TIMEOUT
    };
    let primary = completed_download(
        crate::ytdlp_update::run(&app, dl_args, dl_timeout, "download").await,
        "download",
    );

    let output = match primary {
        Ok(output) => output,
        Err(primary_error) => {
            let Some((fallback_format, fallback_merges)) =
                fallback_format(quality, wants_merge, ffmpeg.is_some())
            else {
                eprintln!("[harbor::trailer] download failed quality={quality}: {primary_error}");
                return Err(primary_error);
            };
            let fallback_label = if fallback_merges {
                "adaptive fallback"
            } else {
                "progressive fallback"
            };
            eprintln!(
            "[harbor::trailer] primary download failed quality={quality}: {primary_error}; retrying {fallback_label}"
        );
            let _ = std::fs::remove_file(&file_path);
            let fallback_ffmpeg = if fallback_merges {
                ffmpeg.as_deref()
            } else {
                None
            };
            let fallback_args =
                download_args(fallback_format, &file_path_str, &url, fallback_ffmpeg);
            let fallback_timeout = if fallback_merges {
                MERGED_DOWNLOAD_TIMEOUT
            } else {
                DOWNLOAD_TIMEOUT
            };
            let output = completed_download(
            crate::ytdlp_update::run(&app, fallback_args, fallback_timeout, fallback_label).await,
            fallback_label,
        )
        .map_err(|fallback_error| {
            eprintln!(
                "[harbor::trailer] {fallback_label} failed quality={quality}: {fallback_error}"
            );
            format!(
                "primary trailer download failed: {primary_error}; {fallback_label} failed: {fallback_error}"
            )
        })?;
            eprintln!("[harbor::trailer] {fallback_label} completed quality={quality}");
            output
        }
    };

    let file_meta = std::fs::metadata(&file_path).map_err(|e| format!("file check: {}", e))?;
    let size_bytes = file_meta.len();

    if size_bytes < 1024 {
        let _ = std::fs::remove_file(&file_path);
        return Err("downloaded file is too small".to_string());
    }

    eprintln!("[harbor::trailer] verified download bytes={size_bytes} quality={quality}");

    let metadata = download_metadata(&output)?;
    if let Ok(json) = serde_json::to_vec(&metadata) {
        if let Err(error) = std::fs::write(file_path.with_extension("json"), json) {
            eprintln!("[harbor::trailer] could not cache metadata: {error}");
        }
    }
    sweep_cache();
    let stream_url = trailer_stream_url(&proxy_state, &file_path).await?;

    Ok(cached_info(&file_path, size_bytes, stream_url, &metadata))
}

#[cfg(target_os = "linux")]
async fn trailer_stream_url(
    proxy_state: &crate::stream_proxy::ProxyState,
    path: &Path,
) -> Result<Option<String>, String> {
    proxy_state
        .register_local_file(path.to_path_buf())
        .await
        .map(Some)
}

#[cfg(not(target_os = "linux"))]
async fn trailer_stream_url(
    _proxy_state: &crate::stream_proxy::ProxyState,
    _path: &Path,
) -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(test)]
#[path = "trailer_tests.rs"]
mod tests;

#[derive(Deserialize, Serialize)]
pub struct TrailerSearchVideo {
    id: String,
    title: String,
    #[serde(default)]
    channel: Option<String>,
    #[serde(default)]
    duration: Option<f64>,
}

#[tauri::command]
pub async fn search_trailer_videos(
    app: tauri::AppHandle,
    query: String,
) -> Result<Vec<TrailerSearchVideo>, String> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 300 || query.chars().any(char::is_control) {
        return Err("invalid trailer search".into());
    }
    let args = vec![
        "--ignore-config".into(),
        "--no-warnings".into(),
        "--flat-playlist".into(),
        "--dump-single-json".into(),
        "--skip-download".into(),
        "--socket-timeout".into(),
        "8".into(),
        "--retries".into(),
        "0".into(),
        "--".into(),
        format!("ytsearch12:{query}"),
    ];
    let output = run_yt_dlp(&app, args, Duration::from_secs(25), "trailer search")
        .await
        .map_err(|_| "trailer search unavailable".to_string())?;
    if !output.success {
        return Err("trailer search unavailable".into());
    }
    #[derive(Deserialize)]
    struct SearchResult {
        entries: Vec<Option<TrailerSearchVideo>>,
    }
    let result: SearchResult = serde_json::from_slice(&output.stdout)
        .map_err(|_| "invalid trailer search response".to_string())?;
    Ok(result.entries.into_iter().flatten().take(12).collect())
}

#[tauri::command]
pub async fn inspect_trailer_video(video_id: String) -> Result<TrailerSearchVideo, String> {
    if video_id.len() != 11
        || !video_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("invalid video id".into());
    }
    #[derive(Deserialize)]
    struct Oembed {
        title: String,
        author_name: Option<String>,
    }
    let url = format!("https://www.youtube.com/watch?v={video_id}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(7))
        .build()
        .map_err(|_| "trailer metadata unavailable".to_string())?;
    let info = client
        .get("https://www.youtube.com/oembed")
        .query(&[("url", url.as_str()), ("format", "json")])
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| "trailer metadata unavailable".to_string())?
        .json::<Oembed>()
        .await
        .map_err(|_| "trailer metadata unavailable".to_string())?;
    Ok(TrailerSearchVideo {
        id: video_id,
        title: info.title,
        channel: info.author_name,
        duration: None,
    })
}

#[derive(Serialize)]
pub struct TrailerEditionProbe {
    id: String,
    height: Option<u64>,
    duration: Option<f64>,
    // Short, coarse energy envelope only: never return media or signed URLs.
    envelope: Vec<f64>,
}

async fn trailer_audio_envelope(input: &str, remote: bool) -> Vec<f64> {
    let Some(ffmpeg) = crate::transcode::locate_ffmpeg() else {
        return Vec::new();
    };
    let mut command = tokio::process::Command::new(ffmpeg);
    command
        .kill_on_drop(true)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin"]);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    if remote {
        command.args([
            "-protocol_whitelist",
            "https,tls,tcp,crypto",
            "-rw_timeout",
            "5000000",
        ]);
    }
    command.args([
        "-i", input, "-vn", "-t", "35", "-ac", "1", "-ar", "4000", "-f", "s16le", "pipe:1",
    ]);
    let Ok(Ok(output)) =
        tokio::time::timeout(Duration::from_secs(12), crate::child_pipe::output(&mut command)).await
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    output
        .stdout
        .chunks_exact(800)
        .take(350)
        .map(|chunk| {
            let energy = chunk
                .chunks_exact(2)
                .map(|s| {
                    let sample = f64::from(i16::from_le_bytes([s[0], s[1]]));
                    sample * sample
                })
                .sum::<f64>()
                / 400.0;
            energy.sqrt().ln_1p()
        })
        .collect()
}

#[tauri::command]
pub async fn probe_trailer_edition(
    app: tauri::AppHandle,
    video_id: String,
) -> Result<TrailerEditionProbe, String> {
    if video_id.len() != 11
        || !video_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("invalid video id".into());
    }
    // A best-quality cached copy already records its actual downloaded height.
    let path = quality_path(&video_id, "best");
    if let Ok(bytes) = std::fs::read(path.with_extension("json")) {
        if let Ok(meta) = serde_json::from_slice::<DownloadMetadata>(&bytes) {
            if path.is_file() && meta.height.is_some() && meta.duration.is_some() {
                let envelope = trailer_audio_envelope(&path.to_string_lossy(), false).await;
                return Ok(TrailerEditionProbe {
                    id: video_id,
                    height: meta.height,
                    duration: meta.duration,
                    envelope,
                });
            }
        }
    }
    let args = vec![
        "--ignore-config".into(),
        "--no-warnings".into(),
        "--no-playlist".into(),
        "--skip-download".into(),
        "--socket-timeout".into(),
        "6".into(),
        "--retries".into(),
        "0".into(),
        "-f".into(),
        "bestaudio[protocol=https]/best[protocol=https]".into(),
        "--dump-single-json".into(),
        "--".into(),
        format!("https://www.youtube.com/watch?v={video_id}"),
    ];
    let output = run_yt_dlp(&app, args, Duration::from_secs(15), "trailer edition").await?;
    if !output.success {
        return Err("trailer edition unavailable".into());
    }
    let data: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| "invalid trailer edition response".to_string())?;
    let height = data
        .get("formats")
        .and_then(serde_json::Value::as_array)
        .map(|formats| highest_video_height(formats))
        .filter(|height| *height > 0);
    let duration = data["duration"].as_f64();
    // Only a YouTube CDN URL from our own extractor is accepted by FFmpeg.
    let audio_url = data["url"].as_str().filter(|url| {
        reqwest::Url::parse(url).ok().is_some_and(|u| {
            u.scheme() == "https"
                && u.host_str().is_some_and(|host| {
                    host == "googlevideo.com" || host.ends_with(".googlevideo.com")
                })
        })
    });
    let envelope = match audio_url {
        Some(url) if duration.is_some_and(|d| (15.0..=360.0).contains(&d)) => {
            trailer_audio_envelope(url, true).await
        }
        _ => Vec::new(),
    };
    Ok(TrailerEditionProbe {
        id: video_id,
        height,
        duration,
        envelope,
    })
}
