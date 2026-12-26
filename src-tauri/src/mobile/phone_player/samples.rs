use super::Player;
use crate::subsync::url_guard;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    sync::Arc,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{process::Command, sync::Mutex};

#[derive(Clone, serde::Deserialize)]
struct Source {
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
}

impl Source {
    fn command(&self, time: f64) -> Result<Command, String> {
        url_guard::validate_media_url(&self.url, false)?;
        let mut cmd =
            Command::new(crate::transcode::locate_ffmpeg().ok_or("FFmpeg not installed")?);
        cmd.kill_on_drop(true).args([
            "-nostdin",
            "-v",
            "quiet",
            "-threads",
            "2",
            "-protocol_whitelist",
            "http,https,tcp,tls,crypto",
            "-rw_timeout",
            "10000000",
        ]);
        if let Some(ua) = url_guard::user_agent(&self.headers) {
            cmd.arg("-user_agent").arg(ua);
        }
        let headers = url_guard::safe_header_blob(&self.headers);
        if !headers.is_empty() {
            cmd.arg("-headers").arg(headers);
        }
        if time.is_finite() && time > 0.0 {
            cmd.arg("-ss").arg(format!("{time:.3}"));
        }
        cmd.arg("-i").arg(&self.url);
        Ok(cmd)
    }
}

async fn output(mut cmd: Command, seconds: u64) -> Result<Vec<u8>, String> {
    let result = tokio::time::timeout(Duration::from_secs(seconds), cmd.output())
        .await
        .map_err(|_| "Sample timed out")?
        .map_err(|e| e.to_string())?;
    if !result.status.success() || result.stdout.is_empty() {
        return Err("Could not sample this stream".into());
    }
    Ok(result.stdout)
}

// Decode only the requested interval of the playing stream. Never record the
// microphone or unrelated applications.
pub(crate) async fn audio_clip(app: &AppHandle, seconds: u32) -> Result<Vec<u8>, String> {
    let player = app.state::<Player>();
    let request: Value = player
        .0
        .run_mobile_plugin_async("play", json!({"action":"sample-source"}))
        .await
        .map_err(|e| e.to_string())?;
    let time = if request["live"].as_bool() == Some(true) {
        0.0
    } else {
        (request["position"].as_f64().unwrap_or_default() - seconds as f64 / 2.0).max(0.0)
    };
    let source: Source = serde_json::from_value(request).map_err(|e| e.to_string())?;
    let mut cmd = source.command(time)?;
    cmd.arg("-t")
        .arg(seconds.to_string())
        .args(["-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"]);
    output(cmd, seconds as u64 + 15).await
}

#[derive(Default)]
struct Queue {
    next: Option<u32>,
    prefetch: VecDeque<u32>,
    recent: VecDeque<(u32, String)>,
    active: Option<u32>,
    running: bool,
}

struct Session {
    id: String,
    source: Source,
    queue: Mutex<Queue>,
    stop: tokio_util::sync::CancellationToken,
}

#[derive(Default)]
pub(crate) struct Previews(Mutex<Option<Arc<Session>>>);

#[tauri::command]
pub(crate) async fn thumbs_set_url(
    state: State<'_, Previews>,
    url: String,
    headers: HashMap<String, String>,
) -> Result<String, String> {
    let mut current = state.0.lock().await;
    if let Some(old) = current.take() {
        old.stop.cancel();
    }
    url_guard::validate_media_url(&url, false)?;
    let id = uuid::Uuid::new_v4().to_string();
    *current = Some(Arc::new(Session {
        id: id.clone(),
        source: Source { url, headers },
        queue: Mutex::default(),
        stop: Default::default(),
    }));
    Ok(id)
}

#[tauri::command]
pub(crate) async fn thumbs_stop(state: State<'_, Previews>) -> Result<(), String> {
    if let Some(old) = state.0.lock().await.take() {
        old.stop.cancel();
    }
    Ok(())
}

impl Session {
    async fn frame(&self, bucket: u32) -> Result<String, String> {
        let mut cmd = self.source.command(f64::from(bucket) * 2.0)?;
        cmd.args([
            "-an",
            "-frames:v",
            "1",
            "-vf",
            "scale=320:-2",
            "-q:v",
            "5",
            "-c:v",
            "mjpeg",
            "-f",
            "image2pipe",
            "pipe:1",
        ]);
        Ok(format!(
            "data:image/jpeg;base64,{}",
            STANDARD.encode(output(cmd, 12).await?)
        ))
    }

    async fn run(self: Arc<Self>, app: AppHandle) {
        loop {
            let bucket = {
                let mut q = self.queue.lock().await;
                let Some(bucket) = q.next.take().or_else(|| q.prefetch.pop_front()) else {
                    q.running = false;
                    return;
                };
                q.active = Some(bucket);
                bucket
            };
            let uri = tokio::select! {
                _=self.stop.cancelled()=>return,
                result=self.frame(bucket)=>result.ok(),
            };
            let mut q = self.queue.lock().await;
            q.active = None;
            if let Some(ref data) = uri {
                q.recent.push_front((bucket, data.clone()));
                q.recent.truncate(48);
            }
            let _ = app.emit(
                "thumb-ready",
                json!({"session":self.id,"bucket":bucket,"uri":uri}),
            );
        }
    }
}

async fn schedule(
    app: AppHandle,
    state: &Previews,
    id: &str,
    times: &[f64],
    priority: bool,
) -> Option<String> {
    let session = state
        .0
        .lock()
        .await
        .as_ref()
        .filter(|s| s.id == id)?
        .clone();
    let mut q = session.queue.lock().await;
    // Keep at most one decoder active. Scrubbing supersedes older requests.
    if !priority {
        q.prefetch.clear();
    }
    for &time in times.iter().take(4) {
        if !time.is_finite() || time < 0.0 {
            continue;
        }
        let bucket = (time / 2.0).round() as u32;
        if let Some((_, uri)) = q.recent.iter().find(|(b, _)| *b == bucket) {
            if priority {
                return Some(uri.clone());
            }
            continue;
        }
        if q.active == Some(bucket) || q.next == Some(bucket) {
            continue;
        }
        if priority {
            q.next = Some(bucket);
            q.prefetch.retain(|&b| b != bucket);
        } else if !q.prefetch.contains(&bucket) {
            q.prefetch.push_back(bucket);
        }
    }
    if !q.running && (q.next.is_some() || !q.prefetch.is_empty()) {
        q.running = true;
        tauri::async_runtime::spawn(session.clone().run(app));
    }
    None
}

#[tauri::command]
pub(crate) async fn thumbs_get(
    app: AppHandle,
    state: State<'_, Previews>,
    session: String,
    time_sec: f64,
) -> Result<Option<String>, String> {
    Ok(schedule(app, &state, &session, &[time_sec], true).await)
}
#[tauri::command]
pub(crate) async fn thumbs_prefetch(
    app: AppHandle,
    state: State<'_, Previews>,
    session: String,
    times: Vec<f64>,
) -> Result<(), String> {
    schedule(app, &state, &session, &times, false).await;
    Ok(())
}
#[tauri::command]
pub(crate) async fn thumbs_pin(
    app: AppHandle,
    state: State<'_, Previews>,
    session: String,
    times: Vec<f64>,
) -> Result<(), String> {
    thumbs_prefetch(app, state, session, times).await
}
#[tauri::command]
pub(crate) async fn thumbs_spawn_eager(
    app: AppHandle,
    state: State<'_, Previews>,
) -> Result<(), String> {
    let id = state.0.lock().await.as_ref().map(|s| s.id.clone());
    if let Some(id) = id {
        schedule(app, &state, &id, &[0.], false).await;
    }
    Ok(())
}
