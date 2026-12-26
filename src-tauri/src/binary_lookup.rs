use std::path::PathBuf;

/// Common locations for command-line media tools on a Linux desktop. The
/// caller should add app-bundled paths first, then use these candidates.
pub(crate) fn linux_binary_candidates(binary: &str) -> Vec<PathBuf> {
    let mut candidates = vec![PathBuf::from(binary)];

    if let Some(home) = std::env::var_os("HOME") {
        candidates.push(PathBuf::from(home).join(".local/bin").join(binary));
    }

    candidates.extend([
        PathBuf::from("/usr/local/bin").join(binary),
        PathBuf::from("/usr/bin").join(binary),
        PathBuf::from("/snap/bin").join(binary),
    ]);

    candidates
}

// Gradle extracts the two command-line tools alongside this library.
// Android does not allow executing downloads from a writable app directory.
#[cfg(target_os = "android")]
pub(crate) fn android_media_tool(name: &str) -> Option<PathBuf> {
    use std::ffi::CStr;
    use std::os::unix::ffi::OsStrExt;
    let mut info = std::mem::MaybeUninit::<libc::Dl_info>::uninit();
    // SAFETY: the function lives in the loaded Harbor library, which stays loaded for
    // this process. dladdr initializes info on success and owns the returned C string.
    let library = unsafe {
        if libc::dladdr(
            android_media_tool as *const () as *const libc::c_void,
            info.as_mut_ptr(),
        ) == 0
        {
            return None;
        }
        let path = info.assume_init().dli_fname;
        if path.is_null() {
            return None;
        }
        PathBuf::from(std::ffi::OsStr::from_bytes(CStr::from_ptr(path).to_bytes()))
    };
    let path = library.with_file_name(format!("libharbor_{name}.so"));
    path.is_file().then_some(path)
}
