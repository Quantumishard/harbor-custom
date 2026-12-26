use serde_json::Value;

pub(crate) const MPV_COMMAND_PREFIXES: &[&str] = &[
    "no-osd",
    "osd-bar",
    "osd-msg",
    "osd-msg-bar",
    "osd-auto",
    "expand-properties",
    "raw",
    "repeatable",
    "nonrepeatable",
    "nonscalable",
    "async",
    "sync",
];

const MPV_CONSOLE_ALLOWED_COMMANDS: &[&str] = &[
    "af",
    "vf",
    "seek",
    "stop",
    "frame-step",
    "frame-back-step",
    "ao-reload",
    "script-reload",
    "change-list",
    "show-text",
    "show-progress",
    "print-text",
    "script-binding",
    "script-message",
    "script-message-to",
    "add",
    "cycle",
    "cycle-values",
    "multiply",
    "set",
];

pub(crate) const MPV_CONSOLE_PROPERTY_COMMANDS: &[&str] = &[
    "set",
    "add",
    "cycle",
    "cycle-values",
    "multiply",
    "change-list",
];

pub(crate) fn validate_console_command_argv(cmd: &[Value]) -> Result<Vec<String>, String> {
    let args: Vec<String> = cmd.iter().map(value_to_arg).collect();
    if args.is_empty() {
        return Err("empty command".into());
    }
    let mut idx = 0;
    while idx < args.len() && MPV_COMMAND_PREFIXES.contains(&args[idx].as_str()) {
        if args[idx] == "async" {
            return Err("async prefix is not supported in console".into());
        }
        idx += 1;
    }
    let real_cmd = args
        .get(idx)
        .ok_or_else(|| "missing command after prefixes".to_string())?
        .as_str();
    if !MPV_CONSOLE_ALLOWED_COMMANDS.contains(&real_cmd) {
        return Err(format!("console command not allowed: {}", real_cmd));
    }
    if MPV_CONSOLE_PROPERTY_COMMANDS.contains(&real_cmd) {
        let mut prop_idx = idx + 1;
        if real_cmd == "cycle-values"
            && args
                .get(prop_idx)
                .map(|s| s.trim_matches(|c| c == '"' || c == '\''))
                == Some("!reverse")
        {
            prop_idx += 1;
        }
        let prop = args
            .get(prop_idx)
            .ok_or_else(|| format!("{} requires a property name", real_cmd))?;
        if mpv_property_blocked(prop) {
            return Err(format!("property blocked: {}", prop));
        }
    }
    Ok(args)
}

pub(crate) fn mpv_property_blocked(name: &str) -> bool {
    // Fail closed on property expansion expressions (${missing:log-file}) or backslash escapes ("lo\u0067-file")
    if name.contains('$') || name.contains('\\') {
        return true;
    }
    let n = name.to_ascii_lowercase();
    let n = n
        .strip_prefix("options/")
        .or_else(|| n.strip_prefix("file-local-options/"))
        .unwrap_or(&n);
    const BLOCKED: &[&str] = &[
        "script",
        "input-",
        "load-scripts",
        "ytdl-raw",
        "screenshot-dir",
        "screenshot-directory",
        "screenshot-template",
        "sub-add",
        "log-file",
        "terminal",
        "vo-image-",
        "record-file",
        "dump-cache-file",
        "ao-pcm-file",
        "watch-later-directory",
    ];
    BLOCKED.iter().any(|b| n.starts_with(b))
}

pub(crate) fn value_to_arg(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Bool(b) => {
            if *b {
                "yes".into()
            } else {
                "no".into()
            }
        }
        Value::Number(n) => n.to_string(),
        Value::Null => String::new(),
        _ => v.to_string(),
    }
}
