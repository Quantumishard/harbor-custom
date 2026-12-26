use tokio::process::{Child, Command};

pub fn init() {
    #[cfg(windows)]
    win::init();
}

pub fn configure_command(cmd: &mut Command) {
    #[cfg(target_os = "linux")]
    unsafe {
        cmd.pre_exec(|| {
            unsafe { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) };
            Ok(())
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = cmd;
}

/// Same lifetime guarantee for blocking `std::process` children, such as the
/// long-lived Music sidecar owned by a synchronous host thread.
pub fn configure_std_command(cmd: &mut std::process::Command) {
    #[cfg(target_os = "linux")]
    unsafe {
        use std::os::unix::process::CommandExt;
        cmd.pre_exec(|| {
            unsafe { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) };
            Ok(())
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = cmd;
}

pub fn adopt(child: &Child) {
    #[cfg(windows)]
    if let Some(handle) = child.raw_handle() {
        win::assign(handle as isize);
    }
    #[cfg(not(windows))]
    let _ = child;
}

pub fn adopt_std(child: &std::process::Child) {
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        win::assign(child.as_raw_handle() as isize);
    }
    #[cfg(not(windows))]
    let _ = child;
}

pub fn reap_orphans() {
    reap_platform();
}

/// IPC pipe-name marker of the thumbnail helper: `harbor-thumbs-<owner pid>-<session>`.
const THUMBS_PIPE_PREFIX: &str = "harbor-thumbs-";
/// IPC pipe-name marker of a multiview helper: `harbor-mv-<slot>-<owner pid>`.
const MULTIVIEW_PIPE_PREFIX: &str = "harbor-mv-";

/// Who started an mpv helper, as read from its IPC pipe name.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HelperOwner {
    Pid(u32),
    /// No owner pid in the name, which only a Harbor without pid-scoped names writes.
    Unknown,
}

fn leading_number(text: &str) -> Option<(u32, &str)> {
    let end = text
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(text.len());
    Some((text[..end].parse().ok()?, &text[end..]))
}

/// The owner of the helper this command-line argument names, or `None` for no Harbor helper pipe.
pub(crate) fn helper_owner(arg: &str) -> Option<HelperOwner> {
    let arg = arg.to_ascii_lowercase();
    let owner = match arg.find(THUMBS_PIPE_PREFIX) {
        Some(at) => leading_number(&arg[at + THUMBS_PIPE_PREFIX.len()..])
            .filter(|(_, rest)| rest.starts_with('-'))
            .map(|(pid, _)| pid),
        None => {
            let at = arg.find(MULTIVIEW_PIPE_PREFIX)?;
            leading_number(&arg[at + MULTIVIEW_PIPE_PREFIX.len()..])
                .and_then(|(_, rest)| rest.strip_prefix('-'))
                .and_then(leading_number)
                .map(|(pid, _)| pid)
        }
    };
    Some(owner.map_or(HelperOwner::Unknown, HelperOwner::Pid))
}

fn is_mpv_image(name: &std::ffi::OsStr) -> bool {
    name.to_string_lossy()
        .to_ascii_lowercase()
        .starts_with("mpv")
}

fn command_line_owner(args: &[std::ffi::OsString]) -> Option<HelperOwner> {
    args.iter()
        .find_map(|arg| helper_owner(&arg.to_string_lossy()))
}

/// Orphaned once the owner exited; a live owner pid keeps the helper even if that pid was reused.
fn should_reap(owner: Option<HelperOwner>, is_alive: impl Fn(u32) -> bool) -> bool {
    match owner {
        None => false,
        Some(HelperOwner::Unknown) => true,
        Some(HelperOwner::Pid(pid)) => !is_alive(pid),
    }
}

// Setup thread, before the window: start no process. Snapshots open none; sysinfo reads only mpv* command lines.
#[cfg(windows)]
fn reap_platform() {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let candidates: Vec<Pid> = win::process_ids(is_mpv_image)
        .into_iter()
        .map(Pid::from_u32)
        .collect();
    if candidates.is_empty() {
        return;
    }
    let running: std::collections::HashSet<u32> = win::process_ids(|_| true).into_iter().collect();
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&candidates),
        false,
        ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always),
    );
    for pid in candidates {
        // The name is checked again: this is sysinfo's own, later look at the process.
        let owner = system
            .process(pid)
            .filter(|process| is_mpv_image(process.name()))
            .and_then(|process| command_line_owner(process.cmd()));
        if should_reap(owner, |owner| running.contains(&owner)) {
            win::terminate(pid.as_u32());
        }
    }
}

#[cfg(not(windows))]
fn reap_platform() {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let mut system = System::new();
    // Without tasks: on Linux sysinfo would otherwise list every thread as a process.
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .without_tasks()
            .with_cmd(UpdateKind::Always),
    );
    for process in system.processes().values() {
        let owner = if is_mpv_image(process.name()) {
            command_line_owner(process.cmd())
        } else {
            None
        };
        if should_reap(owner, |owner| {
            system.process(Pid::from_u32(owner)).is_some()
        }) {
            process.kill();
        }
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use std::sync::OnceLock;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    struct Job(HANDLE);
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    static JOB: OnceLock<Option<Job>> = OnceLock::new();

    pub fn init() {
        JOB.get_or_init(create);
    }

    fn create() -> Option<Job> {
        unsafe {
            let job = CreateJobObjectW(None, PCWSTR::null()).ok()?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                core::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
            .is_err()
            {
                let _ = CloseHandle(job);
                return None;
            }
            Some(Job(job))
        }
    }

    pub fn assign(raw: isize) {
        if raw == 0 {
            return;
        }
        let Some(Some(job)) = JOB.get() else {
            return;
        };
        unsafe {
            let _ = AssignProcessToJobObject(job.0, HANDLE(raw as *mut core::ffi::c_void));
        }
    }

    /// Ids of the running processes whose image name satisfies `wanted`. Read from a
    /// snapshot of the process list, so no process is opened.
    pub fn process_ids(wanted: impl Fn(&std::ffi::OsStr) -> bool) -> Vec<u32> {
        use std::os::windows::ffi::OsStringExt;
        use windows::Win32::System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        };
        let mut ids = Vec::new();
        unsafe {
            let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return ids;
            };
            let mut entry = PROCESSENTRY32W {
                dwSize: core::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
            while more {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|unit| *unit == 0)
                    .unwrap_or(entry.szExeFile.len());
                if wanted(&std::ffi::OsString::from_wide(&entry.szExeFile[..len])) {
                    ids.push(entry.th32ProcessID);
                }
                more = Process32NextW(snapshot, &mut entry).is_ok();
            }
            let _ = CloseHandle(snapshot);
        }
        ids
    }

    pub fn terminate(pid: u32) {
        use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
        unsafe {
            if let Ok(process) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                let _ = TerminateProcess(process, 1);
                let _ = CloseHandle(process);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{command_line_owner, helper_owner, is_mpv_image, should_reap, HelperOwner};
    use std::ffi::{OsStr, OsString};

    fn args(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    fn reaped(arg: &str, alive: &[u32]) -> bool {
        should_reap(helper_owner(arg), |pid| alive.contains(&pid))
    }

    #[test]
    fn mpv_images_match_by_prefix_whatever_the_case() {
        for name in ["mpv.exe", "MPV.EXE", "mpv", "mpvnet.exe"] {
            assert!(is_mpv_image(OsStr::new(name)), "{name}");
        }
        for name in ["harbor.exe", "ffmpeg.exe", "smpv.exe", ""] {
            assert!(!is_mpv_image(OsStr::new(name)), "{name}");
        }
    }

    #[test]
    fn helper_pipe_names_yield_their_owner_pid() {
        assert_eq!(
            helper_owner(r"--input-ipc-server=\\.\pipe\harbor-thumbs-4242-0123abcd"),
            Some(HelperOwner::Pid(4242))
        );
        assert_eq!(
            helper_owner("--input-ipc-server=/tmp/harbor-thumbs-77-9f9f.sock"),
            Some(HelperOwner::Pid(77))
        );
        assert_eq!(
            helper_owner(r"--input-ipc-server=\\.\pipe\HARBOR-MV-3-4242"),
            Some(HelperOwner::Pid(4242))
        );
        assert_eq!(
            helper_owner("--input-ipc-server=/tmp/harbor-mv-0-77.sock"),
            Some(HelperOwner::Pid(77))
        );
    }

    #[test]
    fn old_helper_pipe_names_have_no_owner() {
        // A uuid session can start with digits, so only digits followed by `-` count as a pid.
        for arg in [
            r"--input-ipc-server=\\.\pipe\harbor-thumbs-1a2b",
            r"--input-ipc-server=\\.\pipe\harbor-thumbs-0123abcd",
            "--input-ipc-server=/tmp/harbor-thumbs-abcd.sock",
            r"--input-ipc-server=\\.\pipe\harbor-mv-7",
            "--input-ipc-server=/tmp/harbor-mv-.sock",
        ] {
            assert_eq!(helper_owner(arg), Some(HelperOwner::Unknown), "{arg}");
        }
    }

    #[test]
    fn non_helper_arguments_name_no_owner() {
        for arg in [
            r"--input-ipc-server=\\.\pipe\harbor-external-mpv-9-abcd",
            "/tmp/harbor-external-mpv-9-abcd.sock",
            "movie.mkv",
            "",
        ] {
            assert_eq!(helper_owner(arg), None, "{arg}");
        }
        assert_eq!(command_line_owner(&args(&["mpv.exe", "movie.mkv"])), None);
        assert_eq!(command_line_owner(&[]), None);
        assert_eq!(
            command_line_owner(&args(&[
                "mpv.exe",
                r"--input-ipc-server=\\.\pipe\harbor-thumbs-12-ab",
                "--vo=null",
            ])),
            Some(HelperOwner::Pid(12))
        );
    }

    #[test]
    fn helper_with_a_live_owner_is_left_alone() {
        assert!(!reaped(r"\\.\pipe\harbor-thumbs-4242-0123abcd", &[4242]));
        assert!(!reaped(r"\\.\pipe\harbor-mv-1-4242", &[1, 4242]));
    }

    #[test]
    fn helper_with_a_dead_owner_is_reaped() {
        assert!(reaped(r"\\.\pipe\harbor-thumbs-4242-0123abcd", &[1, 99]));
        assert!(reaped("/tmp/harbor-mv-1-4242.sock", &[1]));
    }

    #[test]
    fn old_format_helper_without_an_owner_is_reaped() {
        assert!(reaped(r"\\.\pipe\harbor-thumbs-0123abcd", &[123]));
        assert!(reaped(r"\\.\pipe\harbor-mv-7", &[7]));
    }

    #[test]
    fn unrelated_mpv_is_never_reaped() {
        assert!(!reaped(r"\\.\pipe\harbor-external-mpv-9-abcd", &[]));
        assert!(!reaped("movie.mkv", &[]));
        assert!(!should_reap(None, |_| false));
    }
}
