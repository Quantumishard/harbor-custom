use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrack {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) explicit: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) media_kind: Option<String>,
    pub(super) id: String,
    pub(super) connector_id: Option<String>,
    pub(super) source_id: Option<String>,
    pub(super) playback_url: Option<String>,
    pub(super) title: String,
    pub(super) artist: String,
    pub(super) album: Option<String>,
    pub(super) artwork: String,
    pub(super) duration_seconds: u64,
    pub(super) duration_label: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicStream {
    pub(super) url: String,
    pub(super) mime_type: String,
    pub(super) bitrate: u64,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub(super) http_headers: std::collections::BTreeMap<String, String>,
}

impl MusicTrack {
    pub(super) async fn radio_url(&self) -> Result<String, String> {
        let url = self
            .playback_url
            .as_deref()
            .and_then(|raw| reqwest::Url::parse(raw).ok())
            .filter(|url| {
                url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
            })
            .ok_or("Invalid radio stream")?;
        crate::http_fetch::resolve_public_target(&url)
            .await
            .map_err(|_| "Invalid radio stream")?;
        Ok(url.to_string())
    }
}

impl MusicStream {
    pub(super) fn request_headers(&self) -> Result<reqwest::header::HeaderMap, String> {
        let invalid = || "Music source returned invalid request headers".to_string();
        if self.http_headers.len() > 16 {
            return Err(invalid());
        }
        let mut headers = reqwest::header::HeaderMap::new();
        for (name, value) in &self.http_headers {
            if name.len() > 128 || value.len() > 8192 {
                return Err(invalid());
            }
            let name =
                reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|_| invalid())?;
            let value = reqwest::header::HeaderValue::from_str(value).map_err(|_| invalid())?;
            headers.insert(name, value);
        }
        Ok(headers)
    }
}

/// The video rendition of a track. `audio_url` is separate because YouTube only muxes audio
/// into video up to 720p; above that mpv plays the video and is handed the audio alongside it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicVideoStream {
    pub(super) url: String,
    pub(super) audio_url: Option<String>,
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub(super) http_headers: std::collections::BTreeMap<String, String>,
    /// Heights this upload actually offers, so the picker never lists a ceiling it cannot serve.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) available_heights: Vec<u32>,
}

pub(super) fn duration_label(seconds: u64) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}
