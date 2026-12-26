#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::args_os().nth(1).as_deref()
        == Some(std::ffi::OsStr::new("--verify-linux-hdr-runtime"))
    {
        match harbor_lib::verify_linux_hdr_runtime() {
            Ok(message) => println!("{message}"),
            Err(error) => {
                eprintln!("{error}");
                std::process::exit(1);
            }
        }
        return;
    }
    #[cfg(desktop)]
    harbor_lib::run(|| tauri::generate_context!());
    #[cfg(mobile)]
    harbor_lib::run();
}
