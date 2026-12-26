//! Environment for programs that belong to the system rather than to Harbor.
//!
//! The AppImage launcher points `LD_LIBRARY_PATH` and similar variables at the libraries inside the
//! image. Harbor needs them, but a system program that inherits them loads Harbor's older copies
//! instead of its own: on a newer distribution Python then has no working `ssl`.

/// Drops the entries of a `:`-separated value that lie inside `bundle`.
fn outside_bundle(value: &str, bundle: &str) -> String {
    value
        .split(':')
        .filter(|entry| !entry.is_empty() && !std::path::Path::new(entry).starts_with(bundle))
        .collect::<Vec<_>>()
        .join(":")
}

/// The variables to change so nothing points into `bundle`; `None` means unset.
fn changes(
    vars: impl Iterator<Item = (String, String)>,
    bundle: &str,
) -> Vec<(String, Option<String>)> {
    vars.filter(|(_, value)| value.contains(bundle))
        .map(|(key, value)| {
            let kept = outside_bundle(&value, bundle);
            (key, (!kept.is_empty()).then_some(kept))
        })
        .collect()
}

/// Call before spawning a program Harbor does not ship. Does nothing outside an AppImage.
pub fn use_system_libraries(command: &mut std::process::Command) {
    let Some(bundle) = std::env::var("APPDIR").ok().filter(|dir| dir.len() > 1) else {
        return;
    };
    let vars = std::env::vars_os()
        .filter_map(|(key, value)| Some((key.into_string().ok()?, value.into_string().ok()?)));
    for (key, value) in changes(vars, &bundle) {
        match value {
            Some(value) => command.env(key, value),
            None => command.env_remove(key),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_only_bundle_entries() {
        let vars = [
            ("LD_LIBRARY_PATH", "/tmp/.mount_H/usr/lib/:/tmp/.mount_H/lib/:"),
            ("PATH", "/tmp/.mount_H/usr/bin/:/usr/local/bin:/usr/bin"),
            ("PYTHONHOME", "/tmp/.mount_H/usr/"),
            ("HOME", "/home/a"),
            ("LIBRARY", "/tmp/.mount_Hx/lib"),
        ]
        .map(|(k, v)| (k.to_string(), v.to_string()));
        assert_eq!(
            changes(vars.into_iter(), "/tmp/.mount_H"),
            [
                ("LD_LIBRARY_PATH".into(), None),
                ("PATH".into(), Some("/usr/local/bin:/usr/bin".into())),
                ("PYTHONHOME".into(), None),
                ("LIBRARY".into(), Some("/tmp/.mount_Hx/lib".into())),
            ]
        );
    }
}
