//! The library a session starts from, shared by the desktop and phone builds.

use super::{connector, db, store, MusicTrack};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicSourceCandidate {
    pub(super) connector_id: String,
    pub(super) connector_name: String,
    pub(super) health: connector::ConnectorHealth,
    pub(super) track: MusicTrack,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicMigration {
    pub(super) liked_ids: Option<Vec<String>>,
    pub(super) recents: Option<Vec<MusicTrack>>,
    pub(super) queue: Option<Vec<MusicTrack>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicBootstrap {
    pub(super) liked_ids: Vec<String>,
    pub(super) liked_tracks: Vec<MusicTrack>,
    pub(super) recents: Vec<MusicTrack>,
    pub(super) queue: Vec<MusicTrack>,
}

pub(super) fn bootstrap(database: &db::MusicDb) -> Result<MusicBootstrap, String> {
    Ok(MusicBootstrap {
        liked_ids: store::liked_ids(database)?,
        liked_tracks: store::liked_tracks(database)?,
        recents: store::recents(database)?,
        queue: store::queue(database)?,
    })
}
