#[cfg(desktop)]
use std::path::Path;
#[cfg(desktop)]
use std::time::Duration;

use tauri::AppHandle;
#[cfg(desktop)]
use tokio::sync::OnceCell;

#[derive(Clone, Debug, serde::Serialize)]
pub struct CastServerStatus {
    pub bundled: bool,
    pub running: bool,
    pub ready: bool,
    pub port: Option<u16>,
    pub last_error: Option<String>,
    pub restart_count: u32,
}

pub fn stop() {
    crate::torrent_engine::stop_lan_server();
}

#[cfg(desktop)]
fn is_stremio_server_image(name: &std::ffi::OsStr) -> bool {
    name.to_string_lossy()
        .to_ascii_lowercase()
        .starts_with("stremio-server")
}

/// Older versions ran stremio-server from Harbor's own folder; one started from anywhere else is the user's.
#[cfg(desktop)]
fn is_harbor_sidecar(exe: &Path, install_dir: &Path) -> bool {
    exe.file_name().is_some_and(is_stremio_server_image)
        && exe.parent().is_some_and(|dir| same_dir(dir, install_dir))
}

#[cfg(desktop)]
fn same_dir(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

#[cfg(desktop)]
fn kill_orphan_sidecars() {
    let Some(install_dir) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
    else {
        return;
    };
    kill_sidecars_in(&install_dir);
}

#[cfg(windows)]
#[cfg(desktop)]
fn kill_sidecars_in(install_dir: &Path) {
    use crate::proc_guard::win;
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let candidates: Vec<Pid> = win::process_ids(is_stremio_server_image)
        .into_iter()
        .map(Pid::from_u32)
        .collect();
    if candidates.is_empty() {
        return;
    }
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&candidates),
        false,
        ProcessRefreshKind::nothing().with_exe(UpdateKind::Always),
    );
    for pid in candidates {
        let sidecar = system
            .process(pid)
            .and_then(|process| process.exe())
            .is_some_and(|exe| is_harbor_sidecar(exe, install_dir));
        if sidecar {
            win::terminate(pid.as_u32());
        }
    }
}

#[cfg(not(windows))]
#[cfg(desktop)]
fn kill_sidecars_in(install_dir: &Path) {
    let Ok(output) = std::process::Command::new("pgrep")
        .arg("stremio-server")
        .output()
    else {
        return;
    };
    for pid in String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.trim().parse::<i32>().ok())
    {
        if executable_of(pid).is_some_and(|exe| is_harbor_sidecar(&exe, install_dir)) {
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
    }
}

#[cfg(target_os = "linux")]
#[cfg(desktop)]
fn executable_of(pid: i32) -> Option<std::path::PathBuf> {
    std::fs::read_link(format!("/proc/{pid}/exe")).ok()
}

// macOS `ps` prints the full executable path for `comm`.
#[cfg(all(unix, not(target_os = "linux")))]
#[cfg(desktop)]
fn executable_of(pid: i32) -> Option<std::path::PathBuf> {
    let output = std::process::Command::new("ps")
        .args(["-o", "comm=", "-p", &pid.to_string()])
        .output()
        .ok()?;
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!path.is_empty()).then(|| std::path::PathBuf::from(path))
}

/// Filled when the clean-up of sidecars that an older version left running is over.
#[cfg(desktop)]
static LEGACY_CLEANUP: OnceCell<()> = OnceCell::const_new();

/// A kill does not wait for the processes it ends, and a port is held until its process is gone. The
/// updater and the installer allow about as much time after the same kill.
#[cfg(desktop)]
const SIDECAR_EXIT_GRACE: Duration = Duration::from_millis(500);

/// Keeps a clean-up that hangs from holding the LAN listener back for good.
#[cfg(desktop)]
const LEGACY_CLEANUP_WAIT: Duration = Duration::from_secs(10);

/// Runs `cleanup` on a blocking thread, unless that has been done. Every caller returns when the
/// run is over and what it ended has had time to exit.
#[cfg(desktop)]
async fn run_once(done: &OnceCell<()>, cleanup: impl FnOnce() + Send + 'static) {
    done.get_or_init(|| async move {
        let _ = tokio::task::spawn_blocking(cleanup).await;
        tokio::time::sleep(SIDECAR_EXIT_GRACE).await;
    })
    .await;
}

#[cfg(desktop)]
pub fn ensure_started_on_setup(_app: &AppHandle) {
    // Not awaited here: the clean-up must not hold the window back.
    tauri::async_runtime::spawn(run_once(&LEGACY_CLEANUP, kill_orphan_sidecars));
}

/// Waits for the clean-up that setup started. Until it is over, an old sidecar can still hold the
/// LAN port.
#[cfg(desktop)]
pub async fn wait_for_legacy_cleanup() {
    let cleanup = run_once(&LEGACY_CLEANUP, kill_orphan_sidecars);
    let _ = tokio::time::timeout(LEGACY_CLEANUP_WAIT, cleanup).await;
}

#[cfg(desktop)]
#[tauri::command]
pub fn stop_stremio_sidecar() {
    kill_orphan_sidecars();
}

#[tauri::command]
pub fn cast_server_status() -> CastServerStatus {
    let (running, port, last_error) = crate::torrent_engine::lan_status();
    CastServerStatus {
        bundled: running,
        running,
        ready: running,
        port,
        last_error,
        restart_count: 0,
    }
}

#[tauri::command]
pub async fn cast_server_restart(app: AppHandle) -> Result<(), String> {
    crate::torrent_engine::start_lan_server(&app)
        .await
        .map(|_| ())
}

#[tauri::command]
pub fn cast_server_stop() {
    stop();
    #[cfg(desktop)]
    kill_orphan_sidecars();
}

#[cfg(test)]
mod tests {
    use super::{is_harbor_sidecar, run_once};
    use std::net::{Ipv4Addr, TcpListener};
    use std::path::Path;
    use std::time::Duration;
    use tokio::sync::OnceCell;

    #[test]
    fn only_a_stremio_server_in_harbors_own_folder_is_a_sidecar() {
        let dir = Path::new("C:/Program Files/Harbor");
        assert!(is_harbor_sidecar(&dir.join("stremio-server.exe"), dir));
        assert!(is_harbor_sidecar(&dir.join("Stremio-Server-x86_64.exe"), dir));
        assert!(!is_harbor_sidecar(Path::new("C:/Stremio/stremio-server.exe"), dir));
        assert!(!is_harbor_sidecar(&dir.join("sub/stremio-server.exe"), dir));
        assert!(!is_harbor_sidecar(&dir.join("harbor.exe"), dir));
    }

    #[tokio::test]
    async fn the_port_of_an_old_sidecar_is_free_once_the_cleanup_has_been_awaited() {
        let done = OnceCell::new();
        // Stands in for the old sidecar, which holds its port.
        let sidecar = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let address = sidecar.local_addr().unwrap();

        // Returns before the port is free, as a kill does.
        let setup = run_once(&done, move || {
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(50));
                drop(sidecar);
            });
        });
        let lan_server = async {
            run_once(&done, || panic!("the clean-up has to run only once")).await;
            TcpListener::bind(address).map(drop)
        };

        let ((), bound) = tokio::join!(biased; setup, lan_server);
        bound.expect("the LAN server was started while the old sidecar still held the port");
    }

    #[tokio::test]
    async fn a_cleanup_that_fails_still_lets_the_listener_start() {
        let done = OnceCell::new();
        run_once(&done, || panic!("clean-up failed")).await;
        assert!(done.initialized());
    }
}
