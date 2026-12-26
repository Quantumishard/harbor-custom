#[cfg(windows)]
mod audio;
mod captions;
#[cfg(windows)]
pub(crate) mod control;
mod input;
mod picture;
#[cfg(windows)]
pub(crate) mod render;

use crate::{
    cast_hls::HlsState,
    cast_transcode::{self, CastJob},
};
use picture::{Picture, INPUT_LIMITS};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, OnceLock},
    time::Duration,
};
use tauri::Manager;
use tokio::sync::{Mutex, Semaphore};

static SLOTS: Semaphore = Semaphore::const_new(2);
struct ActiveSession {
    source: Arc<input::Input>,
    source_url: String,
    probe: cast_transcode::MediaProbe,
    _permit: tokio::sync::SemaphorePermit<'static>,
}
static ACTIVE: Mutex<Option<HashMap<String, ActiveSession>>> = Mutex::const_new(None);

pub(crate) fn sessions() -> HlsState {
    static STATE: OnceLock<HlsState> = OnceLock::new();
    STATE.get_or_init(HlsState::new).clone()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    url: String,
    position: f64,
    audio_index: Option<u32>,
    #[cfg(windows)]
    #[serde(default)]
    mse: bool,
    #[cfg(windows)]
    buffer: Option<render::BufferProfile>,
    picture: Picture,
    caption: Option<captions::Caption>,
}

// The wire uses the container's stream index. FFmpeg audio selectors are
// zero-based within the audio streams, while mpv's aid starts at one.
fn audio_ordinal(probe: &cast_transcode::MediaProbe, index: Option<u32>) -> Result<usize, String> {
    match index {
        Some(index) => probe
            .audio
            .iter()
            .position(|a| a.index == index)
            .ok_or_else(|| "audio-track".into()),
        None => Ok(0),
    }
}

#[tauri::command]
pub async fn processor_start(app: tauri::AppHandle, request: Value) -> Result<Value, String> {
    let request: Request = serde_json::from_value(request).map_err(|_| "request")?;
    if !crate::web_server::web_serve_status() {
        return Err("offline".into());
    }
    if !(0.0..=604800.0).contains(&request.position) {
        return Err("position".into());
    }
    let permit = SLOTS.try_acquire().map_err(|_| "busy")?;
    // Seeking or changing the output format can start a replacement
    // stream. Reuse only the exact active source, including its signed query.
    // The proxy still validates and pins every upstream request and redirect.
    let existing = ACTIVE.lock().await.as_ref().and_then(|sessions| {
        sessions
            .values()
            .find(|s| s.source_url == request.url)
            .map(|s| (s.source.clone(), s.probe.clone()))
    });
    let shaders = resolve_shaders(&app, request.picture.shaders.clone()).await?;
    let (media, caps) = tokio::join!(
        async {
            if let Some(existing) = existing {
                return Ok(existing);
            }
            let source = Arc::new(input::open(&request.url).await?);
            let probe = cast_transcode::probe_input(&source.url, &HashMap::new(), INPUT_LIMITS)
                .await
                .map_err(|_| "probe")?;
            Ok::<_, String>((source, probe))
        },
        cast_transcode::caps()
    );
    let (source, probe) = media?;
    let audio = audio_ordinal(&probe, request.audio_index)?;
    let video = probe.video.as_ref().ok_or("video")?;
    #[cfg(not(windows))]
    let ffmpeg = picture::full_ffmpeg(&caps).await;
    #[cfg(windows)]
    let ffmpeg = None;
    #[cfg(not(windows))]
    if request.picture.rtx_hdr || request.picture.rtx_vsr {
        return Err("rtx".into());
    }
    let sessions = sessions();
    let direct = cfg!(windows)
        && caps.nvenc
        && !request.picture.cpu
        && request.picture.hdr
        && !request.picture.force_sdr
        && (video.hdr
            || request.picture.boost
            || request.picture.rtx_hdr
            || video.dolby_vision.is_some());
    for (use_direct, software) in [(true, false), (false, false), (false, true)] {
        if use_direct && !direct {
            continue;
        }
        let mut plan = picture::plan(
            video,
            &request.picture,
            &caps,
            cfg!(windows) || ffmpeg.is_some(),
            software || request.picture.cpu,
        )?;
        let hardware = plan.summary.hardware.is_some();
        if use_direct && !plan.hls_fmp4 {
            continue;
        }
        #[cfg(windows)]
        let mut renderer = render::Render::prepare(
            &mut plan,
            &probe,
            &request.picture,
            request.caption.as_ref(),
            audio,
            use_direct,
        )?;
        #[cfg(not(windows))]
        if let Some(caption) = &request.caption {
            if caption.embedded_index.is_some() {
                caption.apply_bitmap(&mut plan, &probe.subtitles)?;
            } else {
                caption.apply(&mut plan, request.position)?;
            }
        }
        #[cfg(not(windows))]
        if request.audio_index.is_some() {
            let map = plan
                .output
                .iter_mut()
                .find(|arg| *arg == "0:a:0?")
                .ok_or("audio-map")?;
            *map = format!("0:a:{audio}");
        }
        let info = json!({
            "renderer": if cfg!(windows) {"libmpv"} else {"ffmpeg"},
            "direct": use_direct, "encoder": plan.summary.video,
            "width": plan.width, "height": plan.height, "hdr": plan.hls_fmp4,
            "duration": probe.duration, "fps": plan.fps, "subtitles": probe.subtitles,
            "bitmapSubtitleIndices": probe.subtitles.iter().filter(|s| s.is_bitmap()).map(|s| s.index).collect::<Vec<_>>(),
            "audio": probe.audio, "audioIndex": probe.audio.get(audio).map(|track|track.index)
        });
        #[cfg(windows)]
        let info = {
            let mut info = info;
            if let Some(profile) = &request.buffer {
                renderer.set_buffer(profile)?;
            }
            renderer.short_segments = request.mse && use_direct;
            if renderer.short_segments {
                info["mse"] = json!(plan.hls_codecs);
            }
            info["liveControls"] = json!(true);
            info["audioRenderer"] = json!("libmpv");
            info
        };
        let job = CastJob {
            url: source.url.clone(),
            seek_sec: request.position,
            fast_seek: false,
            headers: Default::default(),
            plan,
            stats: Default::default(),
            duration_sec: Some(probe.duration),
        };
        let id = sessions
            .register_pipeline(
                job,
                shaders.as_deref(),
                request
                    .caption
                    .as_ref()
                    .filter(|c| c.embedded_index.is_none())
                    .map(|c| c.ass.as_str()),
                ffmpeg.clone(),
                #[cfg(windows)]
                Some(renderer),
            )
            .await
            .map_err(|_| "encoder")?;
        if sessions.ready(&id).await && crate::web_server::web_serve_status() {
            ACTIVE
                .lock()
                .await
                .get_or_insert_with(Default::default)
                .insert(
                    id.clone(),
                    ActiveSession {
                        source,
                        source_url: request.url,
                        probe,
                        _permit: permit,
                    },
                );
            let session = id.clone();
            tokio::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(3)).await;
                    sessions.evict_idle(Duration::from_secs(90)).await;
                    if !crate::web_server::web_serve_status() || !sessions.contains(&session).await
                    {
                        break;
                    }
                }
                processor_stop(session).await;
            });
            return Ok(json!({"id":id,"info":info}));
        }
        sessions.stop_session(&id).await;
        if !hardware {
            break;
        }
    }
    Err("encoder".into())
}

async fn resolve_shaders(
    app: &tauri::AppHandle,
    names: Vec<String>,
) -> Result<Option<String>, String> {
    let root = app.path().app_data_dir().map_err(|_| "storage")?;

    if names.len() > 24 {
        return Err("shader-limit".into());
    }
    // Only the built-in installers can fetch code. Custom GLSL must already
    // exist on the host under shaders/custom.
    #[cfg(any(desktop, all(target_os = "android", feature = "phone")))]
    {
        let packs: std::collections::BTreeSet<_> = names
            .iter()
            .filter_map(|s| s.split_once('/').map(|v| v.0))
            .collect();
        for pack in packs {
            match pack {
                "custom" => continue,
                "anime4k" => crate::anime4k::anime4k_download(app.clone(), false).await,
                _ => crate::shaders::shader_download(app.clone(), pack.to_owned(), false).await,
            }
            .map_err(|_| "shader-missing")?;
        }
    }
    tokio::task::spawn_blocking(move || picture::shader_source(&root, &names))
        .await
        .map_err(|_| "shader")?
}

#[cfg(windows)]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Update {
    audio_index: Option<u32>,
    picture: Picture,
    caption: Option<captions::Caption>,
}

#[cfg(windows)]
#[tauri::command]
pub async fn processor_update(
    app: tauri::AppHandle,
    id: String,
    request: Value,
) -> Result<bool, String> {
    let change: Update = serde_json::from_value(request).map_err(|_| "request")?;
    let control = sessions().processor_control(&id).await.ok_or("closed")?;
    let probe = ACTIVE
        .lock()
        .await
        .as_ref()
        .and_then(|s| s.get(&id).map(|s| s.probe.clone()))
        .ok_or("closed")?;
    let mut plan = picture::plan(
        probe.video.as_ref().ok_or("video")?,
        &change.picture,
        &cast_transcode::caps().await,
        true,
        change.picture.cpu,
    )?;
    if !control.compatible(&plan, change.picture.cpu) {
        return Ok(false);
    }
    let renderer = render::Render::prepare(
        &mut plan,
        &probe,
        &change.picture,
        change.caption.as_ref(),
        audio_ordinal(&probe, change.audio_index)?,
        false,
    )?;
    let shader = resolve_shaders(&app, change.picture.shaders).await?;
    control.apply(&renderer, shader, change.caption).await?;
    Ok(true)
}

#[cfg(windows)]
#[tauri::command]
pub async fn processor_progress(
    id: String,
    seconds: f64,
    buffering: bool,
    lead: Option<f64>,
) -> Result<(), String> {
    sessions()
        .processor_control(&id)
        .await
        .ok_or("closed")?
        .progress(seconds, buffering, lead)
}

#[tauri::command]
pub async fn processor_touch(id: String) -> bool {
    sessions().touch_session(&id).await
}

#[tauri::command]
pub async fn processor_stop(id: String) {
    if let Some(active) = ACTIVE.lock().await.as_mut() {
        active.remove(&id);
    }
    sessions().stop_session(&id).await;
}

#[tauri::command]
pub async fn processor_sync(
    id: String,
    cues: Vec<[f32; 2]>,
    duration: f32,
    position: Option<f32>,
    audio_index: Option<u32>,
) -> Result<Option<crate::subsync::SyncOut>, String> {
    if cues.len() > 12000
        || !(60.0..=604800.0).contains(&duration)
        || position.is_some_and(|v| !(0.0..=duration).contains(&v))
    {
        return Err("cues".into());
    }
    let (source, audio) = {
        let active = ACTIVE.lock().await;
        let session = active.as_ref().and_then(|m| m.get(&id)).ok_or("offline")?;
        (
            session.source.clone(),
            audio_ordinal(&session.probe, audio_index)?,
        )
    };
    captions::align(&source.url, cues, duration, position.unwrap_or(0.0), audio).await
}

#[tauri::command]
pub async fn processor_caption(id: String, index: u32) -> Result<String, String> {
    let source = ACTIVE
        .lock()
        .await
        .as_ref()
        .and_then(|m| {
            m.get(&id)
                .filter(|s| {
                    s.probe
                        .subtitles
                        .iter()
                        .any(|t| t.index == index && matches!(t.codec.as_str(), "ass" | "ssa"))
                })
                .map(|s| s.source.clone())
        })
        .ok_or("track")?;
    captions::extract(&source.url, index).await
}

#[cfg(test)]
mod live;
