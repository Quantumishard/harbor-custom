use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tokio::sync::{broadcast, watch, Mutex as AsyncMutex};

use crate::status::ActivityStatus;

/// Shared state between the gateway task and `DiscordRpcClient`.
pub struct GatewayState {
    /// Sender of the connection-status channel: every state transition
    /// (`Ok`, `Disconnected`, `NetworkError`, `TokenInvalid`, `Stopped`, ...)
    /// is broadcast through it.
    pub status_tx: watch::Sender<ActivityStatus>,
    /// Receiver side of the same channel: `DiscordRpcClient::activity_status()`
    /// reads the current status here, and `start_activity()` awaits the first
    /// `Ok` (or an error) on it.
    pub status_rx: watch::Receiver<ActivityStatus>,

    /// Gateway session id received with the last READY, used to build RESUME
    /// frames. `None` until the first READY, cleared on non-resumable
    /// invalidation (op 9 with `d=false`, close 4009).
    pub session_id: AsyncMutex<Option<String>>,
    /// Sequence number (`s` field) of the last gateway event received;
    /// replayed in RESUME frames so Discord can fill the event gap.
    pub last_seq: AtomicU64,
    /// `true` once the current session is authenticated (READY/RESUMED).
    /// Guards which presence sends actually reach the gateway and whether a
    /// reconnect may attempt a RESUME.
    pub ready: AtomicBool,
    /// Resume endpoint returned by READY (`resume_gateway_url`); preferred
    /// over `GATEWAY_URL` on reconnections so the session lands back on the
    /// same Discord infrastructure.
    pub resume_url: AsyncMutex<Option<String>>,
    /// Display name of the authenticated user (best-effort: populated from
    /// READY and refreshed on USER_UPDATE; exposed via
    /// `DiscordRpcClient::user_name()`).
    pub user_name: AsyncMutex<Option<String>>,

    /// The last presence payload sent on this gateway. Re-sent after a fresh
    /// IDENTIFY: a new Discord session starts with no presence, so a mid-run
    /// reconnect (close 1000, op 9, ...) would otherwise leave the profile
    /// blank until the application sends a new activity. On re-push, a missing
    /// `timestamps.start` is filled from `activity_started_at` (verbatim
    /// otherwise).
    last_presence: Mutex<Option<String>>,

    /// Unix time (ms) at which the currently displayed activity was first
    /// sent on the gateway. On reconnection, re-pushed activities are stamped
    /// with it so Discord's elapsed-time display keeps counting from the
    /// original start instead of restarting from zero.
    activity_started_at: Mutex<Option<i64>>,

    /// Set to `true` once the current session reached READY/RESUMED. Lets the
    /// gateway loop reset its reconnect counter: it counts consecutive
    /// failures, not failures over the client's lifetime.
    session_established: AtomicBool,

    /// Sender used by `request_stop()`: closing this watch channel tells the
    /// gateway loop to exit after `stop_activity()`.
    stop_tx: watch::Sender<bool>,
    /// Receiver half of the stop signal, cloned into each session's
    /// `tokio::select!` so it can abort mid-session.
    pub(crate) stop_rx: watch::Receiver<bool>,

    /// Broadcast channel carrying outgoing presence payloads (op 3) from the
    /// client to the active session's WebSocket writer.
    pub presence_broadcast: broadcast::Sender<String>,
    /// Heartbeat interval (ms) advertised by the HELLO frame; defaults to
    /// Discord's typical 41 250 ms until HELLO is received.
    pub heartbeat_interval_ms: AtomicU64,

    /// Optional per-client log tag, prefixed onto every log line the gateway
    /// task emits, so interleaved clients can be distinguished.
    log_tag: Option<Arc<str>>,
}

impl GatewayState {
    /// Convenience constructor without a log tag (kept as public API even if
    /// not called internally once callers use `new_with_tag`).
    #[allow(dead_code)]
    pub fn new() -> Arc<Self> {
        Self::new_with_tag(None)
    }

    /// Create shared gateway state carrying an optional log tag.
    pub fn new_with_tag(log_tag: Option<String>) -> Arc<Self> {
        let (presence_tx, _) = broadcast::channel(64);
        let (stop_tx, stop_rx) = watch::channel(false);
        let (status_tx, status_rx) = watch::channel(ActivityStatus::NotStarted);

        Arc::new(Self {
            status_tx,
            status_rx,
            session_id: AsyncMutex::new(None),
            last_seq: AtomicU64::new(0),
            ready: AtomicBool::new(false),
            resume_url: AsyncMutex::new(None),
            user_name: AsyncMutex::new(None),
            last_presence: Mutex::new(None),
            activity_started_at: Mutex::new(None),
            session_established: AtomicBool::new(false),
            stop_tx,
            stop_rx,
            presence_broadcast: presence_tx,
            heartbeat_interval_ms: AtomicU64::new(41_250),
            log_tag: log_tag.map(Arc::from),
        })
    }

    /// The optional tag applied to this client's logs, if any.
    pub fn log_tag(&self) -> Option<&str> {
        self.log_tag.as_deref()
    }

    /// Store the last presence payload sent on this gateway.
    pub fn clone_last_presence(&self) -> Option<String> {
        self.last_presence.lock().unwrap().clone()
    }

    /// Stamp / clear the start time of the displayed activity (Unix ms).
    pub fn set_activity_started_at(&self, start: Option<i64>) {
        *self.activity_started_at.lock().unwrap() = start;
    }

    /// Start time of the displayed activity, if one was sent (Unix ms).
    pub fn activity_started_at(&self) -> Option<i64> {
        *self.activity_started_at.lock().unwrap()
    }

    /// Mark the current session as established (READY or RESUMED received).
    pub fn mark_session_established(&self) {
        self.session_established.store(true, Ordering::SeqCst);
    }

    /// Whether the session that just ended had reached READY/RESUMED.
    /// Resets the flag (to be called once, from the gateway loop).
    pub fn take_session_established(&self) -> bool {
        self.session_established.swap(false, Ordering::SeqCst)
    }

    pub fn set_sync(&self, status: ActivityStatus) {
        let _ = self.status_tx.send(status);
    }

    pub fn set_async(&self, status: ActivityStatus) {
        let _ = self.status_tx.send(status);
    }

    pub fn request_stop(&self) {
        let _ = self.stop_tx.send(true);
    }

    pub fn is_stopped(&self) -> bool {
        *self.stop_rx.borrow()
    }

    pub fn send_presence(&self, payload: String) {
        // Remember the exact payload so it can be re-sent verbatim after a
        // fresh IDENTIFY (see `handle_ws_message` / `Event::Ready`).
        *self.last_presence.lock().unwrap() = Some(payload.clone());
        let _ = self.presence_broadcast.send(payload);
    }
}