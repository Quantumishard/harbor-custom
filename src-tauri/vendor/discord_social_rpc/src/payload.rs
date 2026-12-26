use serde::Serialize;
use log::warn;
use crate::activity::Activity;
use crate::log::tagged;
use crate::presence::PresenceStatus;

// --- Internal payload types ---

#[derive(Serialize)]
pub struct PresenceUpdatePayload {
    pub since: u64,
    pub activities: Vec<ActivityPayload>,
    pub status: String,
    pub afk: bool,
}

#[derive(Serialize)]
pub struct ActivityPayload {
    pub name: String,
    #[serde(rename = "type")]
    pub activity_type: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub application_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamps: Option<TimestampPayload>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assets: Option<AssetsPayload>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub buttons: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadata: Option<MetadataPayload>,
}

/// Discord keeps the button URLs out of `buttons` (which only carries the
/// labels) and expects them, aligned by index, in `metadata.button_urls`.
///
/// Sending `buttons` as `[{label, url}]` objects instead makes Discord drop
/// the whole activity, so the presence never shows up.
#[derive(Serialize)]
pub struct MetadataPayload {
    pub button_urls: Vec<String>,
}

#[derive(Serialize)]
pub struct TimestampPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<i64>,
}

#[derive(Serialize)]
pub struct AssetsPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub large_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub large_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub small_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub small_text: Option<String>,
}

// --- Builder functions ---

/// Build a PRESENCE UPDATE (Gateway op 3) payload.
pub fn build_presence_update(
    status: PresenceStatus,
    activities: &[Activity],
    application_id: Option<&str>,
    log_tag: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({
        "op": 3,
        "d": PresenceUpdatePayload {
            since: 0,
            activities: activities
                .iter()
                .map(|activity| activity_to_payload(activity, application_id, log_tag))
                .collect(),
            status: status.as_str().to_string(),
            afk: false,
        }
    })
}

/// Build an IDENTIFY frame (Gateway op 2).
pub fn build_identify_frame(app_id: &str, token: &str) -> serde_json::Value {
    let bearer = ensure_bearer(token);
    serde_json::json!({
        "op": 2,
        "d": {
            "token": bearer,
            "intents": 0,
            "properties": {
                "os": std::env::consts::OS,
                "browser": "discord_social_rpc",
                "device": app_id
            },
            "compress": false
        }
    })
}

/// Build a heartbeat frame (Gateway op 1).
pub fn build_heartbeat_frame(seq: Option<u64>) -> serde_json::Value {
    serde_json::json!({ "op": 1, "d": seq })
}

/// Build a RESUME frame (Gateway op 6).
pub fn build_resume_frame(
    token: &str,
    session_id: &str,
    seq: u64,
) -> serde_json::Value {
    serde_json::json!({
        "op": 6,
        "d": {
            "token": ensure_bearer(token),
            "session_id": session_id,
            "seq": seq
        }
    })
}

// --- Helpers ---

/// Ensures the token has a `Bearer ` prefix.
fn ensure_bearer(token: &str) -> String {
    if token.starts_with("Bearer ") {
        token.to_string()
    } else {
        format!("Bearer {token}")
    }
}

fn activity_to_payload(
    activity: &Activity,
    application_id: Option<&str>,
    log_tag: Option<&str>,
) -> ActivityPayload {
    let name = if activity.name.is_empty() {
        match activity.activity_type() {
            crate::ActivityType::Playing => "Playing",
            crate::ActivityType::Listening => "Listening",
            crate::ActivityType::Watching => "Watching",
            crate::ActivityType::Competing => "Competing",
        }
        .to_string()
    } else {
        activity.name.clone()
    };

    let mut buttons = Vec::new();
    let mut button_urls = Vec::new();
    for button in [
        activity.top_button.as_ref(),
        activity.bottom_button.as_ref(),
    ]
    .into_iter()
    .flatten()
    {
        if !button.is_valid() {
            warn!(
                "{}",
                tagged(log_tag, "activity: skipping a button without a label or URL")
            );
            continue;
        }
        buttons.push(button.label.clone());
        button_urls.push(button.url.clone());
    }
    let metadata = (!button_urls.is_empty()).then_some(MetadataPayload { button_urls });

    ActivityPayload {
        name,
        activity_type: activity.activity_type().code(),
        application_id: application_id.map(str::to_string),
        state: activity.state.clone(),
        details: activity.details.clone(),
        timestamps: activity.timestamps.as_ref().map(|ts| TimestampPayload {
            start: ts.start,
            end: ts.end,
        }),
        assets: activity.assets.as_ref().map(|a| AssetsPayload {
            large_image: a.large_image.clone(),
            large_text: a.large_text.clone(),
            small_image: a.small_image.clone(),
            small_text: a.small_text.clone(),
        }),
        buttons,
        metadata,
    }
}

/// Inject a `timestamps.start` (Unix ms) into a presence payload (op 3) so a
/// re-pushed activity keeps its original elapsed time after a reconnect,
/// instead of restarting Discord's own timer from zero.
///
/// Returns `None` when the payload must be sent verbatim instead: it could
/// not be parsed, carries no activity, or already has a start timestamp (the
/// application-provided value always wins).
pub fn inject_presence_start(payload: &str, start_ms: i64) -> Option<String> {
    let mut value: serde_json::Value = serde_json::from_str(payload).ok()?;
    let activity = value
        .get_mut("d")?
        .get_mut("activities")?
        .as_array_mut()?
        .first_mut()?;

    if activity
        .get("timestamps")
        .and_then(|t| t.get("start"))
        .is_some()
    {
        return None;
    }

    let obj = activity.as_object_mut()?;
    obj.entry("timestamps")
        .or_insert_with(|| serde_json::json!({}))
        ["start"] = serde_json::json!(start_ms);
    Some(value.to_string())
}
