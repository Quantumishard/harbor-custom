// The Android entry. Desktop keeps its own `run()` in lib.rs, untouched.
//
// This builder exists because almost nothing in the desktop one survives the
// port: single-instance and window-state compile to empty crates on Android,
// updater and process declare support level "none", and every window call the
// desktop setup makes (show, set_focus, set_position) is a #[cfg(desktop)]
// method in tauri 2. Sharing one builder would mean threading cfg attributes
// through a 400 line function and putting the desktop path at risk on every
// future edit. Two builders keep the desktop path literally unchanged.
//
use crate::{
    crash_report, diagnostics, download, ebook_tts, fonts, gamepad, http_fetch, local_lib,
    media_server, power, proc_mem, settings_store, stream_proxy, streams, stremio_auth,
    subtitle_credentials, temp_prune, torrent_engine, transcode, web_server,
};

#[cfg(not(all(target_os = "android", feature = "phone")))]
#[tauri::command]
fn lan_ip() -> Option<String> {
    use std::net::{IpAddr, UdpSocket};
    for target in ["1.1.1.1:80", "8.8.8.8:80", "192.168.1.1:80"] {
        let Ok(sock) = UdpSocket::bind("0.0.0.0:0") else {
            continue;
        };
        if sock.connect(target).is_err() {
            continue;
        }
        let Ok(addr) = sock.local_addr() else {
            continue;
        };
        if let IpAddr::V4(v4) = addr.ip() {
            if !v4.is_loopback() && !v4.is_unspecified() {
                return Some(v4.to_string());
            }
        }
    }
    None
}

pub fn run() {
    // librqbit speaks rustls, and rustls refuses to work until a process wide
    // crypto provider is installed. Desktop does this too.
    let _ = rustls::crypto::ring::default_provider().install_default();
    std::thread::spawn(temp_prune::sweep_temp);

    let proxy_state = tauri::async_runtime::block_on(stream_proxy::ProxyState::start())
        .unwrap_or_else(|e| {
            eprintln!("[stream-proxy] failed to start: {}", e);
            stream_proxy::ProxyState::placeholder()
        });

    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.manage(crate::dvr::DvrState::new());
    #[cfg(all(target_os = "android", feature = "phone"))]
    let builder = builder.manage(phone_player::samples::Previews::default()).plugin(crate::music::plugin()).plugin(phone_player::plugin()).on_page_load(|webview, payload| {
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
            // Queue boot on the WebView after Android releases the page-load callback.
            let _ = webview.eval("document.documentElement.setAttribute('data-phone-ready','');window.dispatchEvent(new Event('harbor:phone-ready'))");
        }
    });
    builder
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .manage(proxy_state)
        .manage(download::DownloadState::new())
        .setup(|app| {
            if let Err(error) = crash_report::initialize(app.handle()) {
                eprintln!("[harbor::crash-report] initialization failed: {error}");
            }
            crate::thumb_cache::allow_asset_access(app.handle());
            torrent_engine::ensure_started_on_setup(app.handle());
            gamepad::spawn(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::play,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::android_discord,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::android_system,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::mpv_console_command,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::mpv_android_log,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::send_clickable_notification,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::deeplink_set_stremio,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::song_id::recognize_now_playing,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::song_id::recognize_now_playing_ai,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::samples::thumbs_get,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::samples::thumbs_prefetch,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::samples::thumbs_pin,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::samples::thumbs_spawn_eager,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::samples::thumbs_stop,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::samples::thumbs_set_url,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::anime4k::anime4k_download,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::anime4k::anime4k_dir,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::shaders::shader_download,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::shaders::shader_dir,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::mpv_gif_start,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::mpv_gif_stop,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::mpv_gif_abort,
            #[cfg(all(target_os = "android", feature = "phone"))]
            phone_player::mpv_clip_save,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_connections,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_health,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_connect,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_disconnect,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_browse_connector,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_home_rows,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_search_typed,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_search,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_catalog_playlist_page,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_play_track,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_album_tracks,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_artist_top,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_artist_rows,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_station_tracks,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_artist_catalog,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_library_rows,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_source_candidates,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_resolve_stream,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_prewarm_track,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_db_init,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_audio_settings_get,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_audio_settings_set,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_import_linked_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_sync_linked_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_unlink_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_catalog_playlist_tracks,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_set_liked,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_add_recent,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_set_queue,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_list_albums,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_list_artists,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_list_playlists,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_create_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_rename_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_delete_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_add_to_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_add_tracks_to_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_reorder_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::music_remove_from_playlist,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::trace::music_playback_startup_timeout,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::music::trace::music_playback_diagnostics,
            #[cfg(all(target_os = "android", feature = "phone"))]
            crate::dlna::lan_ip,
            #[cfg(not(all(target_os = "android", feature = "phone")))]
            lan_ip,
            crate::save_text_file,
            crate::harbor_take_pending_file,
            crate::harbor_set_webview_memory_low,
            crate::harbor_set_webview_visible,
            crate::harbor_set_context_menu,
            crate::harbor_try_suspend_webview,
            crate::harbor_resume_webview,
            crash_report::take_startup_crash_report,
            settings_store::settings_read,
            settings_store::settings_write,
            settings_store::secrets_read,
            settings_store::secrets_write,
            settings_store::secrets_restore,
            settings_store::user_data_read,
            settings_store::user_data_write,
            media_server::media_server_request,
            http_fetch::harbor_fetch,
            http_fetch::cached_thumb_path,
            http_fetch::thumb_cache_size,
            http_fetch::clear_thumb_cache,
            http_fetch::harbor_upload,
            subtitle_credentials::subtitle_credential_bind,
            subtitle_credentials::subtitle_credentials_clear,
            stream_proxy::proxy_register,
            stream_proxy::proxy_unregister,
            stream_proxy::proxy_gc_idle,
            torrent_engine::paired::paired_engine_ticket,
            torrent_engine::torrent_engine_status,
            torrent_engine::torrent_engine_set_enabled,
            torrent_engine::torrent_engine_add,
            torrent_engine::torrent_engine_select,
            torrent_engine::torrent_engine_select_set,
            torrent_engine::torrent_engine_stats,
            torrent_engine::torrent_engine_list,
            torrent_engine::torrent_engine_pause,
            torrent_engine::torrent_engine_resume,
            torrent_engine::torrent_engine_remove,
            torrent_engine::torrent_engine_selftest,
            torrent_engine::torrent_engine_restart,
            torrent_engine::torrent_engine_hard_reset,
            torrent_engine::torrent_engine_set_options,
            web_server::web_serve_start,
            web_server::web_serve_stop,
            web_server::web_serve_status,
            web_server::remote_ws_broadcast,
            crate::processor::processor_start,
            crate::processor::processor_stop,
            crate::processor::processor_touch,
            crate::processor::processor_sync,
            crate::processor::processor_caption,
            web_server::remote_ws_send,
            web_server::remote_manga_publish_page,
            web_server::remote_manga_release_pages,
            web_server::remote_ws_client_count,
            web_server::remote_manga_server_state,
            web_server::remote_ws_require_update,
            web_server::web_remote_token,
            streams::streams_run_pipeline,
            local_lib::harbor_scan_folder,
            download::download_start,
            download::download_cancel,
            crate::download_files::download_file_info,
            crate::download_files::download_delete_file,
            crate::download_files::download_remove_empty_folder,
            crate::download_files::harbor_download_dir,
            diagnostics::diagnostics_collect,
            diagnostics::diagnostics_cleanup,
            proc_mem::harbor_process_memory,
            temp_prune::temp_usage_bytes,
            temp_prune::temp_clear,
            fonts::install_sub_font,
            fonts::remove_sub_font,
            fonts::list_sub_fonts,
            ebook_tts::ebook_tts_synthesize,
            ebook_tts::ebook_tts_cancel,
            ebook_tts::ebook_tts_voices,
            gamepad::gamepad_list,
            gamepad::gamepad_set_enabled,
            gamepad::gamepad_set_background_input,
            power::power_inhibit,
            stremio_auth::stremio_auth_start,
            transcode::cast_ffmpeg_present,
            temp_prune::clear_playback_disk_cache,
            #[cfg(target_os = "android")]
            crate::subsync::moviehash::compute_moviehash,
            #[cfg(target_os = "android")]
            crate::subsync::sync_subtitle,
            #[cfg(target_os = "android")]
            crate::subsync::align::subsync_align_builtin,
            #[cfg(target_os = "android")]
            crate::subsync::align::subsync_align_speech,
            #[cfg(target_os = "android")]
            crate::subsync::analysis_control::subsync_cancel_session,
            #[cfg(target_os = "android")]
            crate::subsync::cache_audio::subsync_prepare_cache_audio,
            #[cfg(target_os = "android")]
            crate::subsync::embedded_reference::subsync_embedded_reference,
            #[cfg(target_os = "android")]
            crate::subsync::scorer::subsync_score_transform,
            #[cfg(target_os = "android")]
            crate::subsync::scorer::subsync_preflight_candidates,
            #[cfg(target_os = "android")]
            crate::subsync::torrent_sync::torrent_sync_availability,
            #[cfg(target_os = "android")]
            crate::subsync::torrent_sync::torrent_sync_subtitle,
            #[cfg(target_os = "android")]
            crate::subsync::torrent_sync::torrent_score_transform,
            #[cfg(target_os = "android")]
            crate::subsync::audio_tracks::audio_probe_tracks,
            #[cfg(target_os = "android")]
            crate::subsync::fingerprint::compute_chromaprint,
            #[cfg(target_os = "android")]
            crate::subsync::asr::asr_transcribe_windows,
            #[cfg(target_os = "android")]
            crate::subsync::moonshine::moonshine_model_status,
            #[cfg(target_os = "android")]
            crate::subsync::moonshine::moonshine_runtime_install,
            #[cfg(target_os = "android")]
            crate::subsync::moonshine::moonshine_model_download,
            #[cfg(target_os = "android")]
            crate::subsync::moonshine::moonshine_model_remove,
            #[cfg(target_os = "android")]
            crate::subsync::moonshine::moonshine_transcribe_windows,
            #[cfg(target_os = "android")]
            crate::subsync::playback_vad::subsync_playback_speech,
            #[cfg(target_os = "android")]
            crate::subsync::asr::asr_verify,
            #[cfg(target_os = "android")]
            crate::sub_extract::subtitle_extract,
            #[cfg(target_os = "android")]
            crate::sub_extract::subtitle_extract_ass,
            #[cfg(target_os = "android")]
            crate::asr_model::asr_ensure_model,
            #[cfg(target_os = "android")]
            crate::asr_model::asr_model_path,
            #[cfg(target_os = "android")]
            crate::asr_model::asr_model_status,
            #[cfg(target_os = "android")]
            crate::asr_model::asr_model_download,
            #[cfg(target_os = "android")]
            crate::asr_model::asr_model_remove,
            #[cfg(target_os = "android")]
            crate::cf_relay::cf_list_accounts,
            #[cfg(target_os = "android")]
            crate::cf_relay::cf_deploy_relay,
            #[cfg(target_os = "android")]
            crate::cf_relay::cf_delete_relay,
            #[cfg(target_os = "android")]
            crate::cf_relay::cf_relay_status,
            #[cfg(target_os = "android")]
            crate::dvr::dvr_start,
            #[cfg(target_os = "android")]
            crate::dvr::dvr_stop,
            #[cfg(target_os = "android")]
            crate::dvr::dvr_list,
            #[cfg(target_os = "android")]
            crate::dvr::dvr_default_dir,
            #[cfg(target_os = "android")]
            crate::dvr::dvr_reveal,
            #[cfg(target_os = "android")]
            crate::cast::cast_discover,
            #[cfg(target_os = "android")]
            crate::cast_server::cast_server_status,
            #[cfg(target_os = "android")]
            crate::cast_server::cast_server_restart,
            #[cfg(target_os = "android")]
            crate::cast_server::cast_server_stop,
            #[cfg(target_os = "android")]
            crate::harbor_lan::harbor_lan_identity,
            #[cfg(target_os = "android")]
            crate::harbor_lan::harbor_lan_advertise,
            #[cfg(target_os = "android")]
            crate::harbor_lan::harbor_lan_stop_advertise,
            #[cfg(target_os = "android")]
            crate::harbor_lan::harbor_lan_discover,
            #[cfg(target_os = "android")]
            crate::cast::cast_load,
            #[cfg(target_os = "android")]
            crate::cast::cast_play,
            #[cfg(target_os = "android")]
            crate::cast::cast_pause,
            #[cfg(target_os = "android")]
            crate::cast::cast_seek,
            #[cfg(target_os = "android")]
            crate::cast::cast_stop,
            #[cfg(target_os = "android")]
            crate::cast::cast_status,
            #[cfg(target_os = "android")]
            crate::cast::cast_reload,
            #[cfg(target_os = "android")]
            crate::cast::cast_preview,
            #[cfg(target_os = "android")]
            crate::cast::cast_volume,
            #[cfg(target_os = "android")]
            crate::cast::cast_capabilities,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                #[cfg(target_os = "android")]
                {
                    crate::cast_server::stop();
                    crate::dvr::shutdown(app_handle);
                    crate::harbor_lan::harbor_lan_stop_advertise();
                }
                stream_proxy::shutdown(app_handle);
                torrent_engine::stop();
                crash_report::mark_clean_exit();
            }
        });
}

#[cfg(all(target_os = "android", feature = "phone"))]
pub(crate) mod phone_player {
    use tauri::{
        plugin::{Builder, PluginHandle, TauriPlugin},
        Manager, State, Wry,
    };

    pub(crate) struct Player(pub(crate) PluginHandle<Wry>);

    #[tauri::command]
    pub(crate) async fn play(
        player: State<'_, Player>,
        request: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        player
            .0
            .run_mobile_plugin_async("play", request)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub(crate) async fn mpv_console_command(
        player: State<'_, Player>,
        cmd: Vec<serde_json::Value>,
    ) -> Result<(), String> {
        let args = crate::mpv_console::validate_console_command_argv(&cmd)?;
        player
            .0
            .run_mobile_plugin_async::<serde_json::Value>(
                "consoleCommand",
                serde_json::json!({"cmd":args}),
            )
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    #[tauri::command]
    pub(crate) async fn mpv_android_log(player: State<'_, Player>) -> Result<String, String> {
        let data = android_system(player, serde_json::json!({"action":"log"})).await?;
        Ok(crate::log_privacy::scrub(
            data["text"].as_str().unwrap_or_default(),
        ))
    }

    #[tauri::command]
    pub(crate) async fn android_discord(
        player: State<'_, Player>,
        request: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        player
            .0
            .run_mobile_plugin_async("discord", request)
            .await
            .map_err(|e| e.to_string())
    }

    mod discord;
    pub(crate) mod samples;
    #[tauri::command]
    pub(crate) async fn android_system(
        player: State<'_, Player>,
        request: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        player
            .0
            .run_mobile_plugin_async("systemAction", request)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub(crate) async fn send_clickable_notification(
        player: State<'_, Player>,
        title: String,
        body: String,
        deep_link: Option<String>,
    ) -> Result<(), String> {
        android_system(
            player,
            serde_json::json!({"action":"notify","title":title,"body":body,"deepLink":deep_link}),
        )
        .await
        .map(|_| ())
    }

    #[tauri::command]
    pub(crate) async fn deeplink_set_stremio(
        player: State<'_, Player>,
        enabled: bool,
    ) -> Result<(), String> {
        android_system(
            player,
            serde_json::json!({"action":"stremio","enabled":enabled}),
        )
        .await
        .map(|_| ())
    }

    mod captures;
    pub(crate) use captures::*;

    pub fn plugin() -> TauriPlugin<Wry> {
        Builder::new("phone-player")
            .setup(|app, api| {
                app.manage(Player(
                    api.register_android_plugin("app.harbor", "PhonePlayerPlugin")?,
                ));
                Ok(())
            })
            .build()
    }
}
