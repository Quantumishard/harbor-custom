pub mod catalog;
pub mod jellyfin;
#[cfg(desktop)]
pub mod local;
pub mod plex;
pub mod soundcloud;
pub mod subsonic;
pub mod youtube_music;

use super::registry::ConnectorRegistry;

pub fn register(registry: &ConnectorRegistry) -> Result<(), String> {
    // The Android TV build leaves out the Python that yt-dlp needs.
    #[cfg(target_os = "android")]
    let youtube = crate::binary_lookup::android_media_tool("python").is_some();
    #[cfg(desktop)]
    let youtube = true;
    if youtube {
        registry.register(Box::new(youtube_music::YouTubeMusicConnector::new()))?;
    }
    registry.register(Box::new(soundcloud::SoundCloudConnector::new()))?;
    registry.register(Box::new(catalog::CatalogConnector::new()))?;
    #[cfg(desktop)]
    registry.register(Box::new(local::LocalConnector::new()))?;
    registry.register(Box::new(subsonic::SubsonicConnector::new()))?;
    registry.register(Box::new(jellyfin::JellyfinConnector::new()))?;
    registry.register(Box::new(plex::PlexConnector::new()))
}
