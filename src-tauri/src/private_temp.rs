//! A temporary folder Harbor can always write to.
//!
//! `/tmp` is shared between accounts on Linux. When another account created `/tmp/harbor-subs`
//! first (one run with `sudo` is enough), nobody else can write there and every subtitle fails.

use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};

const FOLDERS: [&str; 5] = ["", "prepared", "live", "saved", "preview"];

fn create_private(dir: &Path) -> std::io::Result<()> {
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
}

fn writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".harbor-{}", std::process::id()));
    create_private(dir).is_ok()
        && std::fs::create_dir(&probe).is_ok()
        && std::fs::remove_dir(&probe).is_ok()
}

fn usable(temp: &Path) -> bool {
    let subs = temp.join("harbor-subs");
    FOLDERS.iter().all(|name| writable(&subs.join(name)))
}

fn fallback() -> Option<PathBuf> {
    let absolute = |key| {
        std::env::var_os(key)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    absolute("XDG_CACHE_HOME")
        .or_else(|| absolute("HOME").map(|home| home.join(".cache")))
        .map(|cache| cache.join("app.harbor").join("tmp"))
}

/// Moves this process to a temporary folder of its own when the shared one cannot be used.
/// Call before any thread starts: it changes `TMPDIR`, which every later user of the folder reads.
pub fn prepare() {
    if usable(&std::env::temp_dir()) {
        return;
    }
    match fallback().filter(|dir| usable(dir)) {
        Some(dir) => {
            eprintln!("[temp] the shared temporary folder is not writable, using Harbor's own");
            std::env::set_var("TMPDIR", dir);
        }
        None => eprintln!("[temp] no writable temporary folder, subtitles cannot be saved"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn a_folder_someone_else_locked_is_not_usable() {
        let root = std::env::temp_dir().join(format!("harbor-private-temp-{}", std::process::id()));
        create_private(&root).unwrap();
        assert!(usable(&root));
        let lock = |name: &str, mode| {
            let dir = root.join("harbor-subs").join(name);
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(mode)).unwrap();
        };
        // Root ignores permissions, so the check only means something for a normal account.
        if unsafe { libc::geteuid() } != 0 {
            for name in FOLDERS {
                lock(name, 0o500);
                assert!(!usable(&root), "{name}");
                lock(name, 0o700);
            }
        }
        assert!(usable(&root));
        std::fs::remove_dir_all(root).unwrap();
    }
}
