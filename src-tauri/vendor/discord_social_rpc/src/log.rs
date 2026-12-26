//! Small helpers for emitting per-client tagged log lines.
//!
//! Kept intentionally dependency-free and generic: callers just pass an
//! opaque tag string (whatever identity the embedding application cares
//! about — a user id, a session id, …). The library prefixes it to its own
//! log lines so logs from many concurrent clients can be told apart.

/// Prefix `message` with `[<tag>] ` when a non-empty tag is set.
/// With no tag the message is returned unchanged, so existing (untagged)
/// clients keep byte-for-byte identical log output.
pub(crate) fn tagged(log_tag: Option<&str>, message: &str) -> String {
    match log_tag {
        Some(t) if !t.is_empty() => format!("[{t}] {message}"),
        _ => message.to_string(),
    }
}
