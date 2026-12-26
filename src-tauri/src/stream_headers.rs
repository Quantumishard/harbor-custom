pub(crate) fn mpv_header_field(name: &str, value: &str) -> String {
    // mpv parses this option as a comma-separated string list. An unescaped
    // Accept-Language comma creates an invalid second HTTP header (HTTP 400).
    format!("{name}: {value}")
        .replace('\\', "\\\\")
        .replace(',', "\\,")
}

/// The player's HTTP identity for a stream, shared with the thumbnail pipeline.
pub(crate) fn stream_http_options(
    headers: &Option<std::collections::HashMap<String, String>>,
) -> (String, Vec<String>) {
    let mut user_agent = "VLC/3.0.20 LibVLC/3.0.20".to_string();
    let mut header_fields: Vec<String> = Vec::new();
    if let Some(headers) = headers {
        for (k, v) in headers {
            if k.eq_ignore_ascii_case("user-agent") {
                user_agent = v.clone();
            } else {
                header_fields.push(mpv_header_field(k, v));
            }
        }
    }
    (user_agent, header_fields)
}
