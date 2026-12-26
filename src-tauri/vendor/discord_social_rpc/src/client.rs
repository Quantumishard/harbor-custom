use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use tokio::runtime::Runtime;
use log::{debug, info};

use crate::activity::Activity;
use crate::error::Error;
use crate::external_assets::ExternalAssetsResolver;
use crate::gateway::{run_gateway, GatewayState};
use crate::log::tagged;
use crate::payload::build_presence_update;
use crate::presence::PresenceStatus;
use crate::status::ActivityStatus;

/// A client that manages a Discord Rich Presence connection.
///
/// Created via [`DiscordSocialRpc::create_new_client`].
/// Use the builder methods to configure activity, then call `start_activity()`.
pub struct DiscordRpcClient {
    app_id: String,
    token: Mutex<String>,
    runtime: Arc<Runtime>,
    state: Arc<GatewayState>,
    current_activity: std::sync::Mutex<Option<Activity>>,
    asset_resolver: Arc<ExternalAssetsResolver>,
}

impl DiscordRpcClient {
    /// Create a new `DiscordRpcClient` (internal constructor).
    pub(crate) const fn new(
        app_id: String,
        token: String,
        runtime: Arc<Runtime>,
        state: Arc<GatewayState>,
        current_activity: std::sync::Mutex<Option<Activity>>,
        asset_resolver: Arc<ExternalAssetsResolver>,
    ) -> Self {
        Self {
            app_id,
            token: Mutex::new(token),
            runtime,
            state,
            current_activity,
            asset_resolver,
        }
    }

    /// The optional tag prefixed onto this client's log lines (may be empty).
    fn log_tag(&self) -> Option<&str> {
        self.state.log_tag()
    }

    /// The Discord application ID stamped onto every activity, so clients can
    /// fetch `metadata.button_urls` and make the presence buttons clickable.
    fn application_id(&self) -> Option<&str> {
        Some(self.app_id.as_str()).filter(|id| !id.is_empty())
    }

    /// Build and send a presence update for a resolved activity (no re-resolution).
    fn send_activity_inner(&self, activity: &Activity) {
        let presence_json = build_presence_update(
            PresenceStatus::Online,
            std::slice::from_ref(activity),
            self.application_id(),
            self.log_tag(),
        );
        let payload = presence_json.to_string();

        // Remember when this activity content first went out on the gateway,
        // so a re-push after a reconnect can restore a continuous elapsed
        // time. Re-sending the exact same payload keeps the original stamp.
        if self.state.clone_last_presence().as_deref() != Some(payload.as_str()) {
            self.state.set_activity_started_at(activity.timestamps.as_ref().and_then(|ts| ts.start));
        }

        self.state.send_presence(payload);
    }

    /// Check if an activity is "empty" (no meaningful content).
    /// An empty activity has no name (or default name), no state, no details,
    /// no assets, no timestamps, and no buttons.
    const fn is_activity_empty(activity: &Activity) -> bool {
        activity.name.is_empty()
            && activity.state.is_none()
            && activity.details.is_none()
            && activity.assets.is_none()
            && activity.timestamps.is_none()
            && activity.top_button.is_none()
            && activity.bottom_button.is_none()
    }

    /// Clear the current activity by sending an empty presence update.
    /// The client stays connected but nothing is displayed on Discord.
    fn clear_activity(&self) {
        let tag = self.log_tag();
        debug!("{}", tagged(tag, "client: clearing activity (sending empty presence)"));
        {
            let mut current = self.current_activity.lock().unwrap();
            *current = None;
        }

        // No displayed activity anymore: drop the elapsed-time anchor.
        self.state.set_activity_started_at(None);

        if self.state.ready.load(Ordering::SeqCst) {
            let clear_presence = build_presence_update(
                PresenceStatus::Online,
                &[],
                self.application_id(),
                tag,
            );
            self.state.send_presence(clear_presence.to_string());
        }
    }

    /// Store the activity and optionally send it if the gateway is ready.
    fn store_and_send_activity(&self, activity: &Activity) {
        let tag = self.log_tag();
        {
            let mut current = self.current_activity.lock().unwrap();
            *current = Some(activity.clone());
        }

        if self.state.ready.load(Ordering::SeqCst) {
            debug!(
                "{}",
                tagged(tag, "client: sending presence update via set_activity")
            );
            self.send_activity_inner(activity);
        } else {
            debug!("{}", tagged(tag, "client: activity stored (not yet connected)"));
        }
    }

    /// Configure the activity to display on Discord.
    ///
    /// If the activity is empty (default/new with no fields set), the current
    /// activity is cleared and nothing is displayed, but the client stays connected.
    ///
    /// If the client is already connected (after `start_activity()`), the
    /// activity is sent immediately via the Gateway. Otherwise it is stored
    /// and will be sent when `start_activity()` is called.
    ///
    /// # Errors
    ///
    /// Returns an error if the token lock is poisoned.
    ///
    /// # Panics
    ///
    /// Panics if the internal mutex is poisoned.
    pub fn set_activity(&self, activity: &Activity) -> Result<(), Error> {
        // If the activity is empty (default), clear the display
        if Self::is_activity_empty(activity) {
            self.clear_activity();
            return Ok(());
        }

        let token = self.token.lock().unwrap().clone();

        // Resolve external images now, so we don't need to re-resolve later
        let tag = self.log_tag();
        let resolved_activity = resolve_activity_images(
            activity,
            &self.app_id,
            &token,
            &self.asset_resolver,
            tag,
        );

        self.store_and_send_activity(&resolved_activity);
        Ok(())
    }

    /// Connect to Discord Gateway and start displaying the configured activity.
    ///
    /// This establishes a WebSocket connection to Discord, identifies the
    /// client, and sends the current presence.
    ///
    /// # Errors
    ///
    /// Returns an error if the token lock is poisoned, the gateway times out,
    /// the token is invalid, or a network error occurs.
    ///
    /// # Panics
    ///
    /// Panics if the internal mutex is poisoned.
    pub fn start_activity(&self) -> Result<(), Error> {
        let state = self.state.clone();
        let app_id = self.app_id.clone();
        let token = self.token.lock().unwrap().clone();

        // Set initial status
        self.state.set_sync(ActivityStatus::Disconnected);

        // Launch the gateway task
        self.runtime.spawn(async move {
            run_gateway(state, app_id, token).await;
        });

        // Wait for either READY or an error condition
        self.runtime.block_on(async {
            let mut status_rx = self.state.status_rx.clone();

            loop {
                tokio::select! {
                    _ = status_rx.changed() => {
                        let status = status_rx.borrow().clone();
                        match status {
                            ActivityStatus::Ok => {
                                // Send the stored activity if any
                                let activity = {
                                    let current = self.current_activity.lock().unwrap();
                                    current.clone()
                                };
                                if let Some(act) = activity {
                                    self.send_activity_inner(&act);
                                }
                                return Ok(());
                            }
                            ActivityStatus::TokenInvalid => {
                                return Err(Error::InvalidToken(
                                    "Token rejected by Discord Gateway. Make sure the OAuth2 token has the 'sdk.social_layer_presence' scope.".to_string(),
                                ));
                            }
                            ActivityStatus::NetworkError => {
                                return Err(Error::Network(
                                    "Failed to connect to Discord Gateway (network issue)".to_string(),
                                ));
                            }
                            ActivityStatus::Stopped => {
                                return Err(Error::AlreadyStopped);
                            }
                            _ => {}
                        }
                    }
                    () = tokio::time::sleep(std::time::Duration::from_secs(15)) => {
                        return Err(Error::Network(
                            "Timed out waiting for gateway READY (15s) - check your internet connection".to_string(),
                        ));
                    }
                }
            }
        })?;

        info!("{}", tagged(self.log_tag(), "client: activity started successfully"));
        Ok(())
    }

    /// Get the current connection/activity status.
    pub fn activity_status(&self) -> ActivityStatus {
        self.state.status_rx.borrow().clone()
    }

    /// Get the user name if available (best-effort, available after READY).
    pub fn user_name(&self) -> Option<String> {
        self.runtime
            .block_on(async { self.state.user_name.lock().await.clone() })
    }

    /// Update the `OAuth2` token used by this client.
    /// Useful for token refresh without needing to recreate the client.
    /// The gateway task already has its own copy; this ensures future
    /// identify/resume attempts use the new token.
    ///
    /// # Panics
    ///
    /// Panics if the internal mutex is poisoned.
    pub fn set_token(&self, new_token: &str) {
        let mut token = self.token.lock().unwrap();
        *token = new_token.to_string();
        drop(token);
        info!("{}", tagged(self.log_tag(), "client: token updated"));
    }

    /// Stop displaying the activity and disconnect from Discord Gateway.
    ///
    /// This sends an empty presence update (clears the activity) and
    /// closes the WebSocket connection.
    ///
    /// # Errors
    ///
    /// Returns an error if the activity is already stopped.
    ///
    /// # Panics
    ///
    /// Panics if the internal mutex is poisoned.
    pub fn stop_activity(&self) -> Result<(), Error> {
        let tag = self.log_tag();
        info!("{}", tagged(tag, "client: stopping activity"));

        // Send empty presence to clear activity
        let clear_presence =
            build_presence_update(PresenceStatus::Online, &[], self.application_id(), tag);
        let payload = clear_presence.to_string();
        self.state.send_presence(payload);

        // Signal the gateway to stop
        self.state.request_stop();

        // Wait briefly for the gateway to clean up
        self.runtime.block_on(async {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        });

        // Reset state
        self.state.ready.store(false, Ordering::SeqCst);
        self.state.set_sync(ActivityStatus::Stopped);
        self.state.set_activity_started_at(None);

        // Clear activity
        {
            let mut current = self.current_activity.lock().unwrap();
            *current = None;
        }

        info!("{}", tagged(tag, "client: activity stopped"));
        Ok(())
    }
}

/// Resolve a single image field if it represents an external URL.
fn resolve_single_image(
    image: &mut Option<String>,
    external: &mut bool,
    resolver: &ExternalAssetsResolver,
    app_id: &str,
    token: &str,
    log_tag: Option<&str>,
) {
    if !*external {
        return;
    }
    if let Some(url) = image {
        if let Some(resolved_url) = resolver.resolve_with_tag(url, app_id, token, log_tag) {
            *image = Some(resolved_url);
        }
    }
    *external = false;
}

/// Resolve any external image URLs in the activity assets.
fn resolve_activity_images(
    activity: &Activity,
    app_id: &str,
    token: &str,
    resolver: &ExternalAssetsResolver,
    log_tag: Option<&str>,
) -> Activity {
    let mut resolved_activity = activity.clone();

    if let Some(assets) = resolved_activity.assets.as_mut() {
        resolve_single_image(
            &mut assets.large_image,
            &mut assets.large_image_external,
            resolver,
            app_id,
            token,
            log_tag,
        );
        resolve_single_image(
            &mut assets.small_image,
            &mut assets.small_image_external,
            resolver,
            app_id,
            token,
            log_tag,
        );
    }

    resolved_activity
}
