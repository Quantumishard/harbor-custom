use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use discord_rich_presence::activity::{
    Activity, ActivityType, Assets, Button, Party, StatusDisplayType, Timestamps,
};
use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use discord_social_rpc::ActivityStatus;
use serde::Deserialize;
use tauri::{AppHandle, Manager};

use crate::discord_gateway::{ConnectError, Gateway};

const APP_ID: &str = "1510339683215736892";
/// The Harbor mark is uploaded to the Discord application, so it renders even when no
/// external artwork is available. It is the large image when nothing else fills that spot,
/// and the small badge over a real poster otherwise.
const LOGO_ASSET: &str = "harbor_logo";
/// Discord rate-limits activity updates; a short gap merges a burst of changes without
/// making a normal change feel delayed.
const MIN_SEND_GAP: Duration = Duration::from_millis(400);
/// How often a card shown through the linked account looks for the Discord app again.
const APP_CHECK: Duration = Duration::from_secs(15);
/// The app's pipe only reports that Discord closed when something is sent, so an unchanged
/// card is sent again when the linked account could take over.
const APP_RESEND: Duration = Duration::from_secs(60);
const ACCOUNT_RETRY: Duration = Duration::from_secs(30);

#[derive(Default, Clone)]
struct Desired {
    active: bool,
    paused: bool,
    listening: bool,
    name: Option<String>,
    status_display_type: Option<String>,
    details: Option<String>,
    details_url: Option<String>,
    state: Option<String>,
    state_url: Option<String>,
    large_image: Option<String>,
    large_text: Option<String>,
    large_url: Option<String>,
    small_image: Option<String>,
    small_text: Option<String>,
    small_url: Option<String>,
    start_ts: Option<i64>,
    end_ts: Option<i64>,
    party_id: Option<String>,
    party_size: Option<[i32; 2]>,
    buttons: Vec<(String, String)>,
}

#[derive(Default)]
struct Account {
    token: Option<String>,
    refused: bool,
}

pub struct DiscordState {
    desired: Mutex<Desired>,
    enabled: AtomicBool,
    generation: AtomicU64,
    /// Short-lived access to the linked Discord account, for when the app is not running.
    account: Mutex<Account>,
    /// Wakes the presence loop as soon as a change arrives instead of waiting for its tick.
    wake: Condvar,
    wake_lock: Mutex<()>,
}

impl DiscordState {
    pub fn new() -> Self {
        Self {
            desired: Mutex::new(Desired::default()),
            enabled: AtomicBool::new(false),
            generation: AtomicU64::new(0),
            account: Mutex::new(Account::default()),
            wake: Condvar::new(),
            wake_lock: Mutex::new(()),
        }
    }

    fn signal(&self) {
        self.wake.notify_all();
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceInput {
    pub activity_type: Option<String>,
    pub name: Option<String>,
    pub status_display_type: Option<String>,
    pub details: Option<String>,
    pub details_url: Option<String>,
    pub state: Option<String>,
    pub state_url: Option<String>,
    pub poster_url: Option<String>,
    pub large_text: Option<String>,
    pub large_url: Option<String>,
    pub small_image_url: Option<String>,
    pub small_text: Option<String>,
    pub small_url: Option<String>,
    pub start_ts: Option<i64>,
    pub end_ts: Option<i64>,
    #[serde(default)]
    pub paused: bool,
    pub party_id: Option<String>,
    pub party_size: Option<[i32; 2]>,
    #[serde(default)]
    pub buttons: Vec<ButtonInput>,
}

#[derive(Debug, Deserialize)]
pub struct ButtonInput {
    pub label: String,
    pub url: String,
}

fn clean(s: Option<String>) -> Option<String> {
    s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

fn safe_image(url: Option<String>) -> Option<String> {
    let u = url?;
    if u.starts_with("https://") && u.len() <= 256 {
        Some(u)
    } else {
        None
    }
}

fn safe_button_url(url: &str) -> bool {
    url.starts_with("https://") && url.len() <= 512
}

fn safe_link(url: Option<String>) -> Option<String> {
    let u = url?;
    if safe_button_url(&u) {
        Some(u)
    } else {
        None
    }
}

fn safe_asset_url(url: Option<String>) -> Option<String> {
    safe_link(url).filter(|u| u.chars().count() <= 256)
}

fn safe_asset_text(value: Option<String>) -> Option<String> {
    clean(value).filter(|v| v.chars().count() >= 2)
}

#[cfg(test)]
mod asset_validation_tests {
    use super::*;

    #[test]
    fn short_japanese_album_name_is_omitted() {
        assert_eq!(safe_asset_text(Some("眼".to_string())), None);
        assert_eq!(safe_asset_text(Some("魔界".to_string())), Some("魔界".to_string()));
    }

    #[test]
    fn nothing_to_show_clears_the_linked_accounts_card() {
        assert!(account_card(&Desired::default()).is_none());
        let card = account_card(&Desired {
            active: true,
            name: Some("Severance".to_string()),
            buttons: vec![("Get Harbor".to_string(), "https://harborcommunity.site".to_string())],
            ..Desired::default()
        })
        .unwrap();
        assert_eq!(card["name"], "Severance");
        assert_eq!(card["buttons"][0]["label"], "Get Harbor");
        assert!(card["endTs"].is_null());
    }

    #[test]
    fn long_percent_encoded_album_link_is_omitted() {
        let long_url = format!("https://harborcommunity.site/?harbor-music=album/{}", "%E3%83%87".repeat(40));
        assert_eq!(safe_asset_url(Some(long_url)), None);
        assert_eq!(safe_asset_url(Some("https://harborcommunity.site".to_string())), Some("https://harborcommunity.site".to_string()));
    }
}

fn safe_buttons(buttons: Vec<ButtonInput>) -> Vec<(String, String)> {
    buttons
        .into_iter()
        .filter(|b| !b.label.trim().is_empty() && safe_button_url(&b.url))
        .take(2)
        .map(|b| (b.label.trim().to_string(), b.url))
        .collect()
}

#[tauri::command]
pub fn discord_set_presence(state: tauri::State<'_, DiscordState>, p: PresenceInput) {
    {
        let mut d = state.desired.lock().unwrap();
        d.active = true;
        d.paused = p.paused;
        d.listening = p.activity_type.as_deref() == Some("listening");
        d.name = clean(p.name).filter(|v| v.chars().count() <= 128);
        d.status_display_type = clean(p.status_display_type);
        d.details = clean(p.details);
        d.details_url = safe_link(p.details_url);
        d.state = clean(p.state);
        d.state_url = safe_link(p.state_url);
        d.large_image = safe_image(p.poster_url);
        d.large_text = safe_asset_text(p.large_text);
        d.large_url = safe_asset_url(p.large_url);
        d.small_image = safe_image(p.small_image_url);
        d.small_text = safe_asset_text(p.small_text);
        d.small_url = safe_asset_url(p.small_url);
        d.start_ts = if p.paused { None } else { p.start_ts };
        d.end_ts = if p.paused { None } else { p.end_ts };
        d.party_id = clean(p.party_id);
        d.party_size = p.party_size;
        d.buttons = safe_buttons(p.buttons);
    }
    state.generation.fetch_add(1, Ordering::SeqCst);
    state.signal();
}

#[tauri::command]
pub fn discord_clear(state: tauri::State<'_, DiscordState>) {
    {
        let mut d = state.desired.lock().unwrap();
        *d = Desired::default();
    }
    state.generation.fetch_add(1, Ordering::SeqCst);
    state.signal();
}

#[tauri::command]
pub fn discord_set_account(state: tauri::State<'_, DiscordState>, token: Option<String>) {
    {
        let mut account = state.account.lock().unwrap();
        let token = clean(token);
        if account.token == token {
            return;
        }
        *account = Account {
            token,
            refused: false,
        };
    }
    state.signal();
}

/// True once Discord turned the current token down, so the app fetches a new one.
#[tauri::command]
pub fn discord_account_refused(state: tauri::State<'_, DiscordState>) -> bool {
    state.account.lock().unwrap().refused
}

#[tauri::command]
pub fn discord_set_enabled(state: tauri::State<'_, DiscordState>, on: bool) {
    state.enabled.store(on, Ordering::SeqCst);
    state.generation.fetch_add(1, Ordering::SeqCst);
    state.signal();
}

pub fn shutdown(app: &AppHandle) {
    let state = app.state::<DiscordState>();
    state.enabled.store(false, Ordering::SeqCst);
    if let Ok(mut d) = state.desired.lock() {
        *d = Desired::default();
    };
    state.signal();
}

/// The card for a linked account, from the values already checked for the app.
fn account_card(d: &Desired) -> Option<serde_json::Value> {
    d.active.then(|| {
        serde_json::json!({
            "activityType": if d.listening { "listening" } else { "watching" },
            "name": d.name,
            "details": d.details,
            "state": d.state,
            "posterUrl": d.large_image,
            "largeText": d.large_text,
            "smallImageUrl": d.small_image,
            "smallText": d.small_text,
            "startTs": d.start_ts,
            "endTs": d.end_ts,
            "buttons": d
                .buttons
                .iter()
                .map(|(label, url)| serde_json::json!({ "label": label, "url": url }))
                .collect::<Vec<_>>(),
        })
    })
}

fn connect_app() -> Option<DiscordIpcClient> {
    let mut client = DiscordIpcClient::new(APP_ID);
    client.connect().ok().map(|()| client)
}

/// Where the card goes: the Discord app when it runs here, else the linked account.
enum Link {
    None,
    App(DiscordIpcClient),
    Account { gateway: Gateway, token: String },
}

impl Link {
    fn close(&mut self) {
        match std::mem::replace(self, Link::None) {
            Link::None => {}
            Link::App(mut client) => {
                let _ = client.clear_activity();
                let _ = client.close();
            }
            Link::Account { gateway, .. } => gateway.close(),
        }
    }
}

pub fn run_loop(app: AppHandle) {
    if APP_ID.starts_with("REPLACE_WITH") {
        eprintln!("[harbor::discord] APP_ID not configured, rich presence disabled");
        return;
    }
    let mut link = Link::None;
    let mut last_gen: u64 = u64::MAX;
    let mut backoff_ms: u64 = 1000;
    let mut last_sent_at: Option<Instant> = None;
    let mut app_checked_at = Instant::now();
    let mut account_retry_at: Option<Instant> = None;

    loop {
        let state = app.state::<DiscordState>();
        // A presence change wakes the loop immediately; the timeout keeps connection retries
        // and the paused-hide grace period moving when nothing else changes.
        {
            let guard = state.wake_lock.lock().unwrap();
            let _ = state.wake.wait_timeout(guard, Duration::from_secs(1));
        }

        if !state.enabled.load(Ordering::SeqCst) {
            link.close();
            last_gen = u64::MAX;
            account_retry_at = None;
            continue;
        }

        let account = {
            let account = state.account.lock().unwrap();
            account.token.clone().filter(|_| !account.refused)
        };
        if let Link::Account { gateway, token } = &link {
            let alive = matches!(
                gateway.status(),
                ActivityStatus::Ok | ActivityStatus::Disconnected | ActivityStatus::NetworkError
            );
            if !alive || account.as_ref() != Some(token) {
                link.close();
            }
        }

        let look_for_app = match link {
            Link::None => true,
            Link::App(_) => false,
            Link::Account { .. } => app_checked_at.elapsed() >= APP_CHECK,
        };
        if look_for_app {
            app_checked_at = Instant::now();
            if let Some(client) = connect_app() {
                link.close();
                link = Link::App(client);
                last_gen = u64::MAX;
                backoff_ms = 1000;
            }
        }
        if matches!(link, Link::None) {
            let Some(token) = account else { continue };
            if account_retry_at.is_some_and(|at| Instant::now() < at) {
                continue;
            }
            match Gateway::connect(&token) {
                Ok(gateway) => {
                    link = Link::Account { gateway, token };
                    last_gen = u64::MAX;
                    account_retry_at = None;
                }
                Err(ConnectError::TokenRefused) => {
                    let mut account = state.account.lock().unwrap();
                    if account.token.as_ref() == Some(&token) {
                        account.refused = true;
                    }
                    continue;
                }
                Err(_) => {
                    account_retry_at = Some(Instant::now() + ACCOUNT_RETRY);
                    continue;
                }
            }
        } else if account.is_some()
            && matches!(link, Link::App(_))
            && last_sent_at.is_some_and(|at| at.elapsed() >= APP_RESEND)
        {
            last_gen = u64::MAX;
        }

        let gen = state.generation.load(Ordering::SeqCst);
        if gen == last_gen {
            continue;
        }
        // Coalesce a burst of changes (fast skipping) without delaying a normal one; the
        // desired state is read after the gap, so the newest change is what gets sent.
        let since = last_sent_at.map_or(MIN_SEND_GAP, |at| at.elapsed());
        if since < MIN_SEND_GAP {
            std::thread::sleep(MIN_SEND_GAP - since);
        }
        let gen = state.generation.load(Ordering::SeqCst);
        let desired = state.desired.lock().unwrap().clone();
        let sent = match &mut link {
            Link::None => continue,
            Link::App(client) => send_to_app(client, &desired),
            Link::Account { gateway, .. } => gateway.show(account_card(&desired).as_ref()),
        };
        if sent {
            last_gen = gen;
            last_sent_at = Some(Instant::now());
            backoff_ms = 1000;
        } else {
            // Discord was closed or stopped answering: start over with whatever is reachable.
            link.close();
            last_gen = u64::MAX;
            std::thread::sleep(Duration::from_millis(backoff_ms));
            backoff_ms = (backoff_ms.saturating_mul(2)).min(60_000);
        }
    }
}

fn send_to_app(c: &mut DiscordIpcClient, desired: &Desired) -> bool {
    let result = if desired.active {
        let mut assets =
            Assets::new().large_image(desired.large_image.as_deref().unwrap_or(LOGO_ASSET));
        match desired.small_image.as_deref() {
            Some(s) => {
                assets = assets
                    .small_image(s)
                    .small_text(desired.small_text.as_deref().unwrap_or("Harbor"));
            }
            // Keep the small badge text (score and date) when no episode still
            // is available, over the Harbor mark.
            None if desired.large_image.is_some() => {
                assets = assets
                    .small_image(LOGO_ASSET)
                    .small_text(desired.small_text.as_deref().unwrap_or("Harbor"));
            }
            None => {}
        }
        if let Some(t) = desired.large_text.as_deref() {
            assets = assets.large_text(t);
        }
        if let Some(u) = desired.large_url.as_deref() {
            assets = assets.large_url(u);
        }
        if let Some(u) = desired.small_url.as_deref() {
            assets = assets.small_url(u);
        }
        let kind = if desired.listening {
            ActivityType::Listening
        } else {
            ActivityType::Watching
        };
        let mut act = Activity::new().activity_type(kind).assets(assets);
        if let Some(n) = desired.name.as_deref() {
            act = act.name(n);
        }
        let display_type = match desired.status_display_type.as_deref() {
            Some("name") => StatusDisplayType::Name,
            Some("state") => StatusDisplayType::State,
            Some("details") => StatusDisplayType::Details,
            _ if desired.name.is_some() => StatusDisplayType::Name,
            // Music and reading keep the song or title in the status line.
            _ => StatusDisplayType::Details,
        };
        act = act.status_display_type(display_type);
        if let Some(d) = desired.details.as_deref() {
            act = act.details(d);
        }
        if let Some(u) = desired.details_url.as_deref() {
            act = act.details_url(u);
        }
        if let Some(s) = desired.state.as_deref() {
            act = act.state(s);
        }
        if let Some(u) = desired.state_url.as_deref() {
            act = act.state_url(u);
        }
        match (desired.start_ts, desired.end_ts) {
            (Some(start), Some(end)) => {
                act = act.timestamps(Timestamps::new().start(start).end(end));
            }
            (Some(start), None) => {
                act = act.timestamps(Timestamps::new().start(start));
            }
            _ => {}
        }
        if let Some(size) = desired.party_size {
            let mut party = Party::new().size(size);
            if let Some(id) = desired.party_id.as_deref() {
                party = party.id(id);
            }
            act = act.party(party);
        }
        if !desired.buttons.is_empty() {
            let buttons: Vec<Button> = desired
                .buttons
                .iter()
                .map(|(label, url)| Button::new(label, url))
                .collect();
            act = act.buttons(buttons);
        }
        c.set_activity(act)
    } else {
        c.clear_activity()
    };
    result.is_ok()
}
