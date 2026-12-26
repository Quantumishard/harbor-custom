use serde_json::{Map, Value};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::Manager;

fn settings_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn settings_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = settings_path(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// Flushed before the rename, so a power loss leaves the old file or the new one, never an empty one.
fn write_atomic(path: &std::path::Path, content: &str) -> Result<(), String> {
    use std::io::Write;
    let tmp = path.with_extension("json.tmp");
    let mut file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn settings_write(app: tauri::AppHandle, content: String) -> Result<(), String> {
    write_atomic(&settings_path(&app)?, &content)?;
    #[cfg(desktop)]
    crate::fs_scope::allow_settings_content(&app, &content);
    Ok(())
}

fn secrets_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("secrets.json"))
}

// Sign-ins the music connectors write themselves. The page sends its whole store and only knows these
// as they were when it started, so what the file holds counts.
const NATIVE_SECRETS: [&str; 2] = ["harbor.spotify.", "harbor.subsonic."];

/// What a backup may bring back, one line per sign-in: the keys that say somebody is signed in, then
/// what goes with them. The rest of `NATIVE_SECRETS` belongs to this installation, like the path of the
/// program Harbor starts for Spotify, and is never taken from a backup.
const RESTORABLE: [(&[&str], &[&str]); 3] = [
    (
        &[
            "harbor.spotify.v1.credentials",
            "harbor.spotify.v1.webToken",
        ],
        &["harbor.spotify.v1.clientId"],
    ),
    (&["harbor.spotify.soloist.v1.apiKey"], &[]),
    (
        &["harbor.subsonic.v1.token"],
        &[
            "harbor.subsonic.v1.baseUrl",
            "harbor.subsonic.v1.username",
            "harbor.subsonic.v1.salt",
        ],
    ),
];

// Held from reading secrets.json to writing it, as the page and the connectors both change it.
static SECRETS_LOCK: Mutex<()> = Mutex::new(());

fn lock_secrets() -> MutexGuard<'static, ()> {
    SECRETS_LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

fn is_native_secret(key: &str) -> bool {
    NATIVE_SECRETS.iter().any(|prefix| key.starts_with(prefix))
}

fn read_secrets_file(path: &std::path::Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn parse_secrets(content: &str) -> Result<Map<String, Value>, String> {
    if content.trim().is_empty() {
        return Ok(Map::new());
    }
    serde_json::from_str(content).map_err(|e| format!("The saved sign-ins are not readable: {e}"))
}

fn write_page_secrets(path: &std::path::Path, content: &str) -> Result<(), String> {
    let _guard = lock_secrets();
    let Some(held) = read_secrets_file(path)?.and_then(|held| parse_secrets(&held).ok()) else {
        return write_atomic(path, content);
    };
    let mut items = parse_secrets(content)?;
    items.retain(|key, _| !is_native_secret(key));
    items.extend(held.into_iter().filter(|(key, _)| is_native_secret(key)));
    write_atomic(path, &Value::Object(items).to_string())
}

fn change_secrets_file(
    path: &std::path::Path,
    change: impl FnOnce(&mut Map<String, Value>),
) -> Result<(), String> {
    let _guard = lock_secrets();
    let mut items = parse_secrets(&read_secrets_file(path)?.unwrap_or_default())?;
    change(&mut items);
    write_atomic(path, &Value::Object(items).to_string())
}

/// Changes sign-ins of the music connectors. Their keys must be listed in `NATIVE_SECRETS`.
#[cfg(any(
    all(desktop, feature = "music"),
    all(target_os = "android", feature = "phone")
))]
pub(crate) fn change_secrets(
    app: &tauri::AppHandle,
    change: impl FnOnce(&mut Map<String, Value>),
) -> Result<(), String> {
    change_secrets_file(&secrets_path(app)?, change)
}

/// Puts the music sign-ins of a backup back. One that is there now stays: it is newer than any
/// backup, and an old token may have been replaced by it.
fn restore_secrets_file(path: &std::path::Path, saved: &Map<String, Value>) -> Result<(), String> {
    change_secrets_file(path, |items| {
        for (signs, others) in RESTORABLE {
            let signed_in = |held: &Map<String, Value>| signs.iter().any(|k| held.contains_key(*k));
            if signed_in(items) || !signed_in(saved) {
                continue;
            }
            for key in signs.iter().chain(others) {
                if let Some(value) = saved.get(*key) {
                    items.insert((*key).to_string(), value.clone());
                }
            }
        }
    })
}

#[tauri::command]
pub fn secrets_restore(app: tauri::AppHandle, items: Map<String, Value>) -> Result<(), String> {
    restore_secrets_file(&secrets_path(&app)?, &items)
}

#[tauri::command]
pub fn secrets_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    read_secrets_file(&secrets_path(&app)?)
}

#[tauri::command]
pub fn secrets_write(app: tauri::AppHandle, content: String) -> Result<(), String> {
    write_page_secrets(&secrets_path(&app)?, &content)
}

// Dev builds keep their own WebView storage, so they mirror it into their own file.
const USER_DATA_FILE: &str = if cfg!(debug_assertions) {
    "user-data.dev.json"
} else {
    "user-data.json"
};

fn user_data_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(USER_DATA_FILE))
}

// Returned verbatim: the frontend decides what a corrupt file means, so Rust never discards one.
fn read_user_data_file(path: &std::path::Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// Durable copy of the localStorage keys listed in src/lib/durable-store.ts, as one JSON object.
#[tauri::command]
pub fn user_data_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    read_user_data_file(&user_data_path(&app)?)
}

#[tauri::command]
pub fn user_data_write(app: tauri::AppHandle, content: String) -> Result<(), String> {
    write_atomic(&user_data_path(&app)?, &content)
}

#[cfg(any(all(desktop, feature = "music"), all(target_os="android", feature="phone")))]
pub(crate) fn secret_value(app: &tauri::AppHandle, key: &str) -> Result<Option<String>, String> {
    let Some(content) = secrets_read(app.clone())? else {
        return Ok(None);
    };
    let value =
        serde_json::from_str::<serde_json::Value>(&content).map_err(|error| error.to_string())?;
    Ok(value
        .as_object()
        .and_then(|items| items.get(key))
        .and_then(serde_json::Value::as_str)
        .map(str::to_string))
}

pub fn read_torrents_disabled(app: &tauri::AppHandle) -> bool {
    let Ok(path) = settings_path(app) else {
        return false;
    };
    let Ok(s) = std::fs::read_to_string(&path) else {
        return false;
    };
    parse_torrents_disabled(&s)
}

pub fn read_defer_torrent_engine(app: &tauri::AppHandle) -> bool {
    let Ok(path) = settings_path(app) else {
        return false;
    };
    let Ok(s) = std::fs::read_to_string(&path) else {
        return false;
    };
    parse_bool_flag(&s, "deferTorrentEngine")
}

fn parse_torrents_disabled(json: &str) -> bool {
    parse_bool_flag(json, "torrentsDisabled")
}

fn parse_bool_flag(json: &str, key: &str) -> bool {
    let needle = format!("\"{}\"", key);
    let Some(idx) = json.find(&needle) else {
        return false;
    };
    let rest = &json[idx + needle.len()..];
    let mut chars = rest.chars().peekable();
    while let Some(c) = chars.peek() {
        if c.is_whitespace() || *c == ':' {
            chars.next();
        } else {
            break;
        }
    }
    matches!(chars.next(), Some('t') | Some('T'))
}

#[cfg(test)]
mod tests {
    use super::{
        change_secrets_file, read_user_data_file, restore_secrets_file, write_atomic,
        write_page_secrets,
    };
    use serde_json::{json, Value};

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let base = std::env::var_os("HARBOR_TEST_ROOT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let dir = base.join(format!("harbor-user-data-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    const SPOTIFY: &str = "harbor.spotify.v1.credentials";
    const NAVIDROME: &str = "harbor.subsonic.v1.token";
    const TRAKT: &str = "harbor.trakt.session.v1";

    fn stored(path: &std::path::Path) -> Value {
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    #[test]
    fn the_page_does_not_write_its_old_copy_over_a_music_sign_in() {
        let dir = temp_dir("secrets-page");
        let path = dir.join("secrets.json");
        write_page_secrets(
            &path,
            &json!({ TRAKT: "old", NAVIDROME: "first" }).to_string(),
        )
        .unwrap();
        // Signed in to Spotify and out of Navidrome after the page had read the file.
        change_secrets_file(&path, |items| {
            items.insert(SPOTIFY.into(), json!("made up"));
            items.remove(NAVIDROME);
        })
        .unwrap();

        let page = json!({ TRAKT: "renewed", NAVIDROME: "first", SPOTIFY: "older" }).to_string();
        write_page_secrets(&path, &page).unwrap();
        assert_eq!(
            stored(&path),
            json!({ TRAKT: "renewed", SPOTIFY: "made up" })
        );

        write_page_secrets(&path, "{}").unwrap();
        assert_eq!(stored(&path), json!({ SPOTIFY: "made up" }));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_music_sign_in_does_not_replace_a_file_it_cannot_understand() {
        let dir = temp_dir("secrets-broken");
        let path = dir.join("secrets.json");
        let add = |items: &mut serde_json::Map<String, Value>| {
            items.insert(SPOTIFY.into(), json!("made up"));
        };
        std::fs::write(&path, r#"{"harbor.trakt"#).unwrap();
        assert!(change_secrets_file(&path, add).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), r#"{"harbor.trakt"#);
        for nothing in ["", "{}"] {
            std::fs::write(&path, nothing).unwrap();
            change_secrets_file(&path, add).unwrap();
            assert_eq!(stored(&path), json!({ SPOTIFY: "made up" }));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn writers_at_the_same_time_keep_each_others_sign_ins() {
        let dir = temp_dir("secrets-both");
        let path = dir.join("secrets.json");
        std::thread::scope(|scope| {
            for writer in 0..4 {
                let path = &path;
                scope.spawn(move || {
                    for turn in 0..10 {
                        let page = json!({ TRAKT: turn }).to_string();
                        write_page_secrets(path, &page).unwrap();
                        change_secrets_file(path, |items| {
                            items.insert(format!("{SPOTIFY}.{writer}.{turn}"), json!(turn));
                        })
                        .unwrap();
                    }
                });
            }
        });
        assert_eq!(stored(&path).as_object().unwrap().len(), 41);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_backup_brings_back_the_music_sign_ins_that_are_gone() {
        let dir = temp_dir("secrets-restore");
        let path = dir.join("secrets.json");
        let device = "harbor.spotify.v1.deviceId";
        let salt = "harbor.subsonic.v1.salt";
        let program = "harbor.spotify.soloist.v1.executable";
        let held = json!({ TRAKT: "now", device: "this one", NAVIDROME: "now" });
        std::fs::write(&path, held.to_string()).unwrap();
        let saved = json!({
            TRAKT: "then", SPOTIFY: "then", device: "another", NAVIDROME: "then", salt: "then", program: "x.exe"
        });

        restore_secrets_file(&path, saved.as_object().unwrap()).unwrap();
        assert_eq!(
            stored(&path),
            json!({ TRAKT: "now", device: "this one", NAVIDROME: "now", SPOTIFY: "then" })
        );

        std::fs::remove_file(&path).unwrap();
        restore_secrets_file(&path, saved.as_object().unwrap()).unwrap();
        assert_eq!(
            stored(&path),
            json!({ SPOTIFY: "then", NAVIDROME: "then", salt: "then" })
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn user_data_missing_file_reads_as_none() {
        let dir = temp_dir("missing");
        assert_eq!(read_user_data_file(&dir.join("user-data.json")), Ok(None));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn user_data_write_then_read_round_trips_and_leaves_no_temp_file() {
        let dir = temp_dir("roundtrip");
        let path = dir.join("user-data.json");
        let content = r#"{"harbor.watchevents.v1.p1":"[{\"id\":\"tt0903747\"}]"}"#;
        write_atomic(&path, content).unwrap();
        write_atomic(&path, content).unwrap();
        assert_eq!(read_user_data_file(&path), Ok(Some(content.to_string())));
        assert!(!path.with_extension("json.tmp").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn user_data_corrupt_file_is_returned_unchanged_for_the_frontend_to_rebuild() {
        let dir = temp_dir("corrupt");
        let path = dir.join("user-data.json");
        for corrupt in ["", "{\"harbor.watchevents.v1.p1\": \"[{\\\"id", "[1,2]"] {
            std::fs::write(&path, corrupt).unwrap();
            assert_eq!(read_user_data_file(&path), Ok(Some(corrupt.to_string())));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}
