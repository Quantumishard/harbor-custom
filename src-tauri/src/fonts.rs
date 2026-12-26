use std::path::{Path, PathBuf};
use tauri::Manager;

fn is_font_file(p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(ext.as_str(), "otf" | "ttf" | "ttc")
}

fn has_font(dir: &std::path::Path) -> bool {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return false;
    };
    rd.flatten().any(|e| is_font_file(&e.path()))
}

pub fn locate_fonts_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut cands: Vec<PathBuf> = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        cands.push(res.join("fonts"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            cands.push(dir.join("fonts"));
            cands.push(dir.join("..").join("fonts"));
            cands.push(dir.join("..").join("..").join("fonts"));
            cands.push(
                dir.join("..")
                    .join("..")
                    .join("..")
                    .join("src-tauri")
                    .join("fonts"),
            );
        }
    }
    cands.push(PathBuf::from("src-tauri").join("fonts"));
    cands.push(PathBuf::from("fonts"));
    cands.into_iter().find(|d| d.is_dir() && has_font(d))
}

fn user_fonts_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?.join("fonts");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

fn seed_from_bundle(app: &tauri::AppHandle, dest: &Path) {
    let Some(src) = locate_fonts_dir(app) else {
        return;
    };
    if src == dest {
        return;
    }
    let Ok(rd) = std::fs::read_dir(&src) else {
        return;
    };
    for entry in rd.flatten() {
        let from = entry.path();
        if !is_font_file(&from) {
            continue;
        }
        let Some(name) = from.file_name() else {
            continue;
        };
        let to = dest.join(name);
        let same = std::fs::metadata(&to)
            .ok()
            .zip(entry.metadata().ok())
            .is_some_and(|(a, b)| a.len() == b.len());
        if same {
            continue;
        }
        if let Err(e) = std::fs::copy(&from, &to) {
            eprintln!("[harbor::fonts] could not seed {:?}: {e}", name);
        }
    }
}

/// The folder mpv reads: the user's once it holds a font, else the bundled one.
fn playback_fonts_dir(
    user: Option<PathBuf>,
    bundled: impl FnOnce() -> Option<PathBuf>,
) -> Option<PathBuf> {
    user.filter(|dir| has_font(dir)).or_else(bundled)
}

pub fn sub_fonts_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let user = user_fonts_dir(app);
    if let Some(dir) = &user {
        seed_from_bundle(app, dir);
    }
    playback_fonts_dir(user, || locate_fonts_dir(app))
}

fn safe_id(id: &str) -> Option<&str> {
    if id.is_empty() || id.len() > 64 {
        return None;
    }
    id.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        .then_some(id)
}

fn safe_ext(ext: &str) -> Option<&str> {
    matches!(ext, "ttf" | "otf" | "ttc").then_some(ext)
}

fn custom_font_file(dir: &Path, id: &str, ext: &str) -> PathBuf {
    dir.join(format!("harbor-custom-{id}.{ext}"))
}

fn install_custom_font(
    user_dir: Option<&Path>,
    id: &str,
    ext: &str,
    base64: &str,
) -> Result<(), String> {
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
    let id = safe_id(id).ok_or("bad font id")?;
    let ext = safe_ext(ext).ok_or("libass can only read ttf, otf or ttc")?;
    let bytes = B64.decode(base64.as_bytes()).map_err(|e| e.to_string())?;
    if bytes.is_empty() || bytes.len() > 32 * 1024 * 1024 {
        return Err("bad font size".into());
    }
    let dir = user_dir.ok_or("no writable fonts dir")?;
    std::fs::write(custom_font_file(dir, id, ext), &bytes).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn install_sub_font(
    app: tauri::AppHandle,
    id: String,
    ext: String,
    base64: String,
) -> Result<(), String> {
    // Always the user's own folder, the one `list_sub_fonts` and `remove_sub_font`
    // read. `sub_fonts_dir` is what mpv reads: it is the bundled folder, or nothing
    // when the build ships no fonts, until the user's folder holds its first font.
    install_custom_font(user_fonts_dir(&app).as_deref(), &id, &ext, &base64)
}

#[tauri::command]
pub fn remove_sub_font(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let id = safe_id(&id).ok_or("bad font id")?;
    let Some(dir) = user_fonts_dir(&app) else {
        return Ok(());
    };
    for ext in ["ttf", "otf", "ttc"] {
        let _ = std::fs::remove_file(custom_font_file(&dir, id, ext));
    }
    Ok(())
}

fn list_custom_fonts(user_dir: Option<&Path>) -> Vec<String> {
    let Some(rd) = user_dir.and_then(|dir| std::fs::read_dir(dir).ok()) else {
        return Vec::new();
    };
    rd.flatten()
        .filter_map(|e| {
            let p = e.path();
            if !is_font_file(&p) {
                return None;
            }
            p.file_stem()
                .and_then(|s| s.to_str())
                .and_then(|s| s.strip_prefix("harbor-custom-"))
                .map(|s| s.to_string())
        })
        .collect()
}

#[tauri::command]
pub fn list_sub_fonts(app: tauri::AppHandle) -> Vec<String> {
    list_custom_fonts(user_fonts_dir(&app).as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    // "AAEAAA==" is the four-byte TrueType signature.
    const FONT: &str = "AAEAAA==";

    fn empty_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("harbor-fonts-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn an_upload_is_stored_and_listed_when_no_font_is_bundled() {
        let user = empty_dir();
        // A build without bundled fonts leaves mpv no folder to read. An upload
        // written to "the folder mpv reads" could then never be stored.
        assert_eq!(playback_fonts_dir(Some(user.clone()), || None), None);

        install_custom_font(Some(&user), "mi3x9abc-4f2k", "ttf", FONT).unwrap();

        assert_eq!(list_custom_fonts(Some(&user)), ["mi3x9abc-4f2k"]);
        assert_eq!(
            playback_fonts_dir(Some(user.clone()), || None),
            Some(user.clone())
        );
        std::fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn an_upload_never_lands_in_the_bundled_folder() {
        let user = empty_dir();
        let bundled = empty_dir();
        std::fs::write(bundled.join("Inter-Variable.ttf"), b"font").unwrap();
        // Seeding failed, so mpv still reads the bundled folder.
        assert_eq!(
            playback_fonts_dir(Some(user.clone()), || Some(bundled.clone())),
            Some(bundled.clone())
        );

        install_custom_font(Some(&user), "abc", "otf", FONT).unwrap();

        assert_eq!(list_custom_fonts(Some(&user)), ["abc"]);
        assert!(list_custom_fonts(Some(&bundled)).is_empty());
        assert_eq!(
            playback_fonts_dir(Some(user.clone()), || Some(bundled.clone())),
            Some(user.clone())
        );
        std::fs::remove_dir_all(user).unwrap();
        std::fs::remove_dir_all(bundled).unwrap();
    }

    #[test]
    fn bundled_fonts_are_not_listed_as_uploads() {
        let user = empty_dir();
        std::fs::write(user.join("Inter-Variable.ttf"), b"font").unwrap();
        std::fs::write(user.join("harbor-custom-abc.txt"), b"note").unwrap();
        assert!(list_custom_fonts(Some(&user)).is_empty());
        assert!(list_custom_fonts(None).is_empty());
        std::fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn an_upload_is_refused_without_a_folder_or_with_a_bad_name() {
        let user = empty_dir();
        assert!(install_custom_font(None, "abc", "ttf", FONT).is_err());
        assert!(install_custom_font(Some(&user), "../abc", "ttf", FONT).is_err());
        assert!(install_custom_font(Some(&user), "abc", "woff", FONT).is_err());
        assert!(install_custom_font(Some(&user), "abc", "ttf", "").is_err());
        assert!(list_custom_fonts(Some(&user)).is_empty());
        std::fs::remove_dir_all(user).unwrap();
    }
}
