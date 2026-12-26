//! Music on Android. The library, search and sources are the desktop modules; this file only adds
//! the phone's state and playback through the Android player.

// The shared connectors also cover video, diagnostics and library editing.
#![allow(dead_code)]
use audio::MusicAudioSettings;
use serde_json::json;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

mod audio;
mod catalog_commands;
mod commands {
    pub mod collection;
    pub mod search;
}
mod connector;
mod connectors;
mod db;
mod library;
mod matching;
mod media;
mod migrations;
mod model;
mod mpv_errors;
mod registry;
mod rows;
mod session;
mod store;
mod stream_probe;
pub(crate) mod trace;

pub use catalog_commands::*;
pub use commands::{collection::*, search::*};
use media::duration_label;
pub use media::{MusicStream, MusicTrack, MusicVideoStream};
pub use model::*;
pub use session::*;

pub struct MusicState {
    db: db::MusicDb,
    registry: registry::ConnectorRegistry,
    audio: Mutex<MusicAudioSettings>,
    audio_path: PathBuf,
    session: Mutex<String>,
}

/// Artwork links can carry a media server's token, so the library stays in the folder Android
/// leaves out of cloud backups.
fn private_directory(data: PathBuf) -> PathBuf {
    data.join("no_backup")
}

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("phone-music")
        .setup(|app, _| {
            let registry = registry::ConnectorRegistry::new();
            connectors::register(&registry)?;
            let data = app.path().app_data_dir()?;
            let db = db::MusicDb::new();
            db.initialize(&private_directory(data.clone()).join("music.db"))?;
            let audio_path = data.join("music-audio.json");
            let audio = std::fs::read(&audio_path)
                .ok()
                .and_then(|saved| serde_json::from_slice::<MusicAudioSettings>(&saved).ok())
                .unwrap_or_default()
                .normalized();
            app.manage(MusicState {
                db,
                registry,
                audio: Mutex::new(audio),
                audio_path,
                session: Mutex::default(),
            });
            Ok(())
        })
        .build()
}

fn replay_gain(settings: &MusicAudioSettings) -> &str {
    match settings.replay_gain.as_str() {
        "off" => "no",
        mode => mode,
    }
}

fn audio_settings(state: &MusicState) -> Result<MusicAudioSettings, String> {
    state
        .audio
        .lock()
        .map(|settings| settings.clone())
        .map_err(|_| "Music audio settings are unavailable".into())
}

#[tauri::command]
pub fn music_audio_settings_get(
    state: State<'_, MusicState>,
) -> Result<MusicAudioSettings, String> {
    audio_settings(state.inner())
}

#[tauri::command]
pub async fn music_audio_settings_set(
    app: tauri::AppHandle,
    state: State<'_, MusicState>,
    settings: MusicAudioSettings,
) -> Result<MusicAudioSettings, String> {
    let settings = settings.normalized();
    let data = serde_json::to_vec(&settings).map_err(|error| error.to_string())?;
    std::fs::write(&state.audio_path, data).map_err(|error| error.to_string())?;
    *state
        .audio
        .lock()
        .map_err(|_| "Music audio settings are unavailable")? = settings.clone();
    let session = state
        .session
        .lock()
        .map(|session| session.clone())
        .unwrap_or_default();
    let pitch = if settings.keep_pitch { "yes" } else { "no" };
    for (action, value) in [
        ("speed", settings.speed.to_string()),
        ("audio-pitch-correction", pitch.to_string()),
        ("replaygain", replay_gain(&settings).to_string()),
    ] {
        // Nothing may be playing. The next song starts with the saved settings either way.
        let _ = crate::mobile::phone_player::play(
            app.state(),
            json!({"session": session, "action": action, "value": value}),
        )
        .await;
    }
    Ok(settings)
}

#[tauri::command]
pub async fn music_play_track(
    app: tauri::AppHandle,
    state: State<'_, MusicState>,
    mut track: MusicTrack,
    volume: f64,
    session: String,
) -> Result<(), String> {
    let audio = audio_settings(state.inner())?;
    let id = track.connector_id.as_deref().ok_or("Missing source")?;
    let mut request = json!({
        "session": session, "audioOnly": true, "volume": audio.clamp_volume(volume) * 100.0,
        "title": track.title, "artist": track.artist, "artwork": track.artwork,
        "speed": audio.speed, "keepPitch": audio.keep_pitch,
        "replayGain": replay_gain(&audio)
    });
    *state.session.lock().map_err(|_| "Playback failed")? = session.clone();
    if id == "radio" {
        request["url"] = json!(track.radio_url().await?);
        request["live"] = json!(true);
    } else if id == "local" {
        let uri = track
            .source_id
            .filter(|s| s.starts_with("content://"))
            .ok_or("Missing file")?;
        request["url"] = json!(uri);
    } else {
        track.playback_url = None;
        let stream = resolve_track(&app, state.inner(), &track)
            .await
            .map_err(|_| "Playback failed")?;
        stream.request_headers()?;
        request["url"] = json!(stream.url);
        request["headers"] = json!(stream.http_headers);
    }
    // Finding a stream can take seconds. A song chosen meanwhile is the one to play.
    if *state.session.lock().map_err(|_| "Playback failed")? != session {
        return Ok(());
    }
    crate::mobile::phone_player::play(app.state(), request).await?;
    Ok(())
}
