//! The Discord card sent through a linked Discord account, for devices without the Discord app.

use discord_social_rpc::{
    Activity, ActivityStatus, ActivityType, Assets, Button, DiscordRpcClient, DiscordSocialRpc,
    Error, Timestamps,
};
use serde_json::Value;

const APP_ID: &str = "1560796168663859263";

pub enum ConnectError {
    TokenRefused,
    Network,
    Other,
}

impl From<Error> for ConnectError {
    fn from(error: Error) -> Self {
        match error {
            Error::InvalidToken(_) => Self::TokenRefused,
            Error::Network(_) => Self::Network,
            _ => Self::Other,
        }
    }
}

/// One connection. The crate blocks on its own Tokio runtime, so use this from a plain
/// worker thread, never from the UI thread or inside Tauri's runtime.
pub struct Gateway(DiscordRpcClient);

impl Gateway {
    pub fn connect(token: &str) -> Result<Self, ConnectError> {
        let client = DiscordSocialRpc::new(APP_ID).and_then(|rpc| rpc.create_new_client(token))?;
        if let Err(error) = client.start_activity() {
            let _ = client.stop_activity();
            return Err(error.into());
        }
        Ok(Self(client))
    }

    /// Shows a card, or clears it when there is nothing to show.
    pub fn show(&self, card: Option<&Value>) -> bool {
        let next = card.map_or_else(Activity::new, activity);
        self.0.set_activity(&next).is_ok()
    }

    pub fn status(&self) -> ActivityStatus {
        self.0.activity_status()
    }

    pub fn close(self) {
        let _ = self.0.stop_activity();
    }
}

fn activity(data: &Value) -> Activity {
    let field = |key: &str| data[key].as_str().unwrap_or_default();
    let millis = |key: &str| {
        data[key]
            .as_i64()
            .unwrap_or_default()
            .max(0)
            .saturating_mul(1000)
    };
    let kind = if field("activityType") == "listening" {
        ActivityType::Listening
    } else {
        ActivityType::Watching
    };
    let name = match field("name").trim() {
        "" => "Harbor",
        title => title,
    };
    let mut result = Activity::new().set_name(name).set_activity_type(kind);
    if !field("details").is_empty() {
        result = result.set_details(field("details"));
    }
    if !field("state").is_empty() {
        result = result.set_state(field("state"));
    }
    let (start, end) = (millis("startTs"), millis("endTs"));
    if start > 0 || end > 0 {
        let mut timestamps = Timestamps::new();
        if start > 0 {
            timestamps = timestamps.set_start(start);
        }
        if end > 0 {
            timestamps = timestamps.set_end(end);
        }
        result = result.set_timestamps(timestamps);
    }
    if field("posterUrl").starts_with("https://") {
        let mut assets = Assets::new()
            .set_large_image(field("posterUrl"))
            .set_large_text(field("largeText"));
        if field("smallImageUrl").starts_with("https://") {
            assets = assets
                .set_small_image(field("smallImageUrl"))
                .set_small_text(field("smallText"));
        }
        result = result.set_assets(assets);
    }
    for (index, button) in data["buttons"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|link| {
            let url = link["url"].as_str()?;
            let label = link["label"].as_str()?;
            (url.starts_with("https://") && !label.trim().is_empty())
                .then(|| Button::new(label, url))
        })
        .take(2)
        .enumerate()
    {
        result = if index == 0 {
            result.set_top_button(button)
        } else {
            result.set_bottom_button(button)
        };
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_card_keeps_its_pictures_and_drops_unsafe_links() {
        let card = format!(
            "{:?}",
            activity(&json!({
                "name": "Severance",
                "details": "S1 E2",
                "posterUrl": "https://img.example/poster.jpg",
                "smallImageUrl": "http://img.example/still.jpg",
                "buttons": [
                    { "label": "Bad", "url": "harbor://detail" },
                    { "label": " ", "url": "https://harborcommunity.site" },
                    { "label": "View on Harbor", "url": "https://harborcommunity.site/a" },
                    { "label": "Get Harbor", "url": "https://harborcommunity.site" },
                    { "label": "Third", "url": "https://harborcommunity.site/b" },
                ],
            }))
        );
        for kept in [
            "Severance",
            "S1 E2",
            "poster.jpg",
            "View on Harbor",
            "Get Harbor",
        ] {
            assert!(card.contains(kept), "{kept} is missing");
        }
        for dropped in ["still.jpg", "harbor://", "Third"] {
            assert!(!card.contains(dropped), "{dropped} is shown");
        }
    }

    #[test]
    #[ignore = "asks Discord's live gateway"]
    fn discord_refuses_a_made_up_token() {
        let _ = rustls::crypto::ring::default_provider().install_default();
        assert!(matches!(
            Gateway::connect("not-a-real-token-but-long-enough"),
            Err(ConnectError::TokenRefused)
        ));
    }
}
