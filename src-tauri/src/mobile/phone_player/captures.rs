use super::Player;
use serde_json::{json, Value};
use tauri::State;

async fn capture(player: &Player, args: Value) -> Result<Value, String> {
    player
        .0
        .run_mobile_plugin_async("capture", args)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn mpv_clip_save(
    player: State<'_, Player>,
    before_sec: f64,
    out_path: String,
    with_subs: bool,
) -> Result<Value, String> {
    capture(
        &player,
        json!({"action":"clip","seconds":before_sec,"name":out_path,"withSubs":with_subs}),
    )
    .await
}

#[tauri::command]
pub(crate) async fn mpv_gif_start(player: State<'_, Player>) -> Result<Value, String> {
    capture(&player, json!({"action":"start"})).await
}

#[tauri::command]
pub(crate) async fn mpv_gif_abort(player: State<'_, Player>) -> Result<Value, String> {
    capture(&player, json!({"action":"abort"})).await
}

#[tauri::command]
pub(crate) async fn mpv_gif_stop(
    player: State<'_, Player>,
    out_path: String,
) -> Result<Value, String> {
    let response = capture(&player, json!({"action":"finish"})).await?;
    let dir = std::path::PathBuf::from(response["directory"].as_str().ok_or("No frames")?);
    let id = dir
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("No recording")?
        .to_owned();
    let result = tauri::async_runtime::spawn_blocking(move || encode(&dir))
        .await
        .map_err(|e| e.to_string())?;
    let action = if result.is_ok() { "publish" } else { "discard" };
    let saved = capture(&player, json!({"action":action,"id":id,"name":out_path})).await?;
    result?;
    Ok(saved)
}

fn encode(dir: &std::path::Path) -> Result<(), String> {
    use image::{
        codecs::gif::{GifEncoder, Repeat},
        Delay, Frame,
    };
    let mut frames = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| p.extension().is_some_and(|ext| ext == "jpg"))
        .collect::<Vec<_>>();
    frames.sort();
    if frames.is_empty() {
        return Err("No frames captured".into());
    }
    let file = std::fs::File::create(dir.join("capture.gif")).map_err(|e| e.to_string())?;
    let mut encoder = GifEncoder::new_with_speed(std::io::BufWriter::new(file), 20);
    encoder
        .set_repeat(Repeat::Infinite)
        .map_err(|e| e.to_string())?;
    let timestamp = |path: &std::path::PathBuf| path.file_stem()?.to_str()?.parse::<u64>().ok();
    for (index, path) in frames.iter().enumerate() {
        let delay = frames
            .get(index + 1)
            .and_then(|next| timestamp(next)?.checked_sub(timestamp(path)?))
            .unwrap_or(125)
            .clamp(10, 5000) as u32;
        let pixels = image::open(path).map_err(|e| e.to_string())?.into_rgba8();
        encoder
            .encode_frame(Frame::from_parts(
                pixels,
                0,
                0,
                Delay::from_numer_denom_ms(delay, 1),
            ))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
