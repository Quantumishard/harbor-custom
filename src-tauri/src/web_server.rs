use axum::body::{Body, Bytes};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{RawQuery, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Response, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, oneshot, watch};

pub const WEB_PORT: u16 = 11471;
const DEV_FRONTEND: &str = "http://127.0.0.1:1420";

/// True when built/run via `tauri dev` (CLI sets `--cfg dev`).
fn is_tauri_dev() -> bool {
    tauri::is_dev()
}

static RUNNING: AtomicBool = AtomicBool::new(false);
static SERVE_WEB_APP: AtomicBool = AtomicBool::new(false);
static NEXT_CLIENT_ID: AtomicU64 = AtomicU64::new(1);
static NEXT_SERVER_GENERATION: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
struct ServeState {
    app: AppHandle,
    outbound: broadcast::Sender<String>,
    clients: Arc<ClientRegistry>,
    manga_pages: Arc<Mutex<RemoteMangaPages>>,
    generation: u64,
    /// True while other devices may not connect: remote access is off or the server has stopped.
    stopped: watch::Sender<bool>,
}

struct ClientSlot {
    tx: mpsc::UnboundedSender<String>,
    authed: bool,
    update_required: bool,
}

/// Connected /api/remote sockets by client id, each with a direct channel into its send task.
#[derive(Default)]
struct ClientRegistry {
    slots: Mutex<HashMap<u64, ClientSlot>>,
}

impl ClientRegistry {
    fn register(&self, client_id: u64, authed: bool) -> mpsc::UnboundedReceiver<String> {
        let (tx, rx) = mpsc::unbounded_channel();
        self.slots
            .lock()
            .unwrap()
            .insert(client_id, ClientSlot { tx, authed, update_required: false });
        rx
    }

    fn remove(&self, client_id: u64) {
        self.slots.lock().unwrap().remove(&client_id);
    }

    /// Queues `payload` for one socket; false when it is gone or the frame is not allowed for an unauthed socket.
    fn send(&self, client_id: u64, payload: String) -> bool {
        let slots = self.slots.lock().unwrap();
        let Some(slot) = slots.get(&client_id) else {
            return false;
        };
        if slot.update_required || (!slot.authed && !direct_allowed_unauthed(&payload)) {
            return false;
        }
        slot.tx.send(payload).is_ok()
    }

    fn len(&self) -> usize {
        self.slots.lock().unwrap().len()
    }

    fn authenticated_count(&self) -> usize {
        self.slots.lock().unwrap().values().filter(|slot| slot.authed && !slot.update_required).count()
    }

    fn require_update(&self, client_id: u64) -> bool {
        let mut slots = self.slots.lock().unwrap();
        let Some(slot) = slots.get_mut(&client_id) else { return false; };
        if !slot.authed { return false; }
        slot.update_required = true;
        // Pre-scope clients only render the existing pairing alert. Re-scanning
        // the QR opens the current bundle; the pairing token itself is unchanged.
        slot.tx.send(r#"{"t":"error","code":"unauthorized","message":"Reopen the Harbor remote using the QR code to update the reader controls."}"#.to_string()).is_ok()
    }

    fn update_required(&self, client_id: u64) -> bool {
        self.slots.lock().unwrap().get(&client_id).is_some_and(|slot| slot.update_required)
    }
}

fn shutdown_slot() -> &'static Mutex<Option<oneshot::Sender<()>>> {
    static S: OnceLock<Mutex<Option<oneshot::Sender<()>>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

fn serve_state_slot() -> &'static Mutex<Option<ServeState>> {
    static S: OnceLock<Mutex<Option<ServeState>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

fn is_spa_path(raw_path: &str) -> bool {
    raw_path == "/"
        || raw_path.is_empty()
        || raw_path == "/remote"
        || raw_path.starts_with("/remote/")
        || raw_path == "/reader"
        || raw_path.starts_with("/reader/")
}

/// Pages a paired phone or TV opens. They work without the full web app.
fn is_companion_page(raw_path: &str) -> bool {
    matches!(raw_path.strip_suffix('/').unwrap_or(raw_path), "/remote" | "/reader")
}

/// With the web app off, any other HTML would start it, including the index.html fallback.
/// Judged by the response because the asset resolver decodes and rewrites paths.
fn hide_web_app(raw_path: &str, response: Response<Body>) -> Response<Body> {
    let html = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.to_ascii_lowercase().starts_with("text/html"));
    if !html || is_companion_page(raw_path) {
        return response;
    }
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from("Opening Harbor in a browser is turned off on this device."))
        .unwrap()
}

fn serve_bundled_asset(app: &AppHandle, raw_path: &str) -> Response<Body> {
    let resolver = app.asset_resolver();
    let path = if is_spa_path(raw_path) {
        "/index.html".to_string()
    } else {
        raw_path.to_string()
    };
    let asset = resolver
        .get(path.clone())
        .or_else(|| resolver.get("/index.html".to_string()));
    match asset {
        Some(a) => {
            let cache = if path.ends_with(".html") || path == "/index.html" {
                "no-cache"
            } else {
                "public, max-age=31536000, immutable"
            };
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, a.mime_type)
                .header(header::CACHE_CONTROL, cache)
                .body(Body::from(a.bytes))
                .unwrap()
        }
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::CONTENT_TYPE, "text/plain")
            .body(Body::from(
                "Harbor web assets are not available in this build.",
            ))
            .unwrap(),
    }
}

/// In `tauri dev`, the desktop window loads Vite live assets, but `:11471`
/// previously only served Tauri's asset resolver (often stale). Proxy those
/// requests to the Vite dev server so phone `/remote` tracks HMR.
async fn proxy_dev_frontend(path_and_query: &str) -> Option<Response<Body>> {
    if !is_tauri_dev() {
        return None;
    }
    let url = format!("{DEV_FRONTEND}{path_and_query}");
    let client = reqwest::Client::new();
    let upstream = client.get(&url).send().await.ok()?;
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let headers = upstream.headers().clone();
    let bytes = upstream.bytes().await.ok()?;
    let mut builder = Response::builder().status(status);
    let mut out_headers = HeaderMap::new();
    for (name, value) in headers.iter() {
        let skip = matches!(
            name.as_str(),
            "transfer-encoding" | "content-length" | "connection" | "content-encoding"
        );
        if skip {
            continue;
        }
        if let Ok(n) = HeaderName::from_bytes(name.as_str().as_bytes()) {
            if let Ok(v) = HeaderValue::from_bytes(value.as_bytes()) {
                out_headers.insert(n, v);
            }
        }
    }
    out_headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    *builder.headers_mut().unwrap() = out_headers;
    builder.body(Body::from(bytes)).ok()
}

fn pct_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn pct_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (pct_hex(bytes[i + 1]), pct_hex(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn manga_img_target(query: Option<&str>) -> Option<reqwest::Url> {
    let raw = query?
        .split('&')
        .find_map(|pair| pair.strip_prefix("u=").map(pct_decode))?;
    let url = reqwest::Url::parse(&raw).ok()?;
    matches!(url.scheme(), "http" | "https").then_some(url)
}

const MANGA_IMG_MAX_REDIRECTS: usize = 5;

fn manga_img_redirect(
    current: &reqwest::Url,
    status: reqwest::StatusCode,
    location: Option<&str>,
) -> Option<reqwest::Url> {
    if !crate::http_fetch::is_followable_redirect(status) {
        return None;
    }
    let next = current.join(location?).ok()?;
    matches!(next.scheme(), "http" | "https").then_some(next)
}

fn empty_response(status: StatusCode) -> Response<Body> {
    Response::builder()
        .status(status)
        .body(Body::empty())
        .unwrap()
}

// Reachable from the LAN without the pairing key, so the target must resolve to a public address:
// a text check on the URL misses userinfo, IPv6 and numeric hosts, DNS names and redirects.
// The public client follows no redirects, so each hop is followed here and checked again.
async fn manga_img_proxy(uri: axum::http::Uri) -> Response<Body> {
    let Some(mut url) = manga_img_target(uri.query()) else {
        return empty_response(StatusCode::BAD_REQUEST);
    };
    let mut redirects = 0;
    let upstream = loop {
        let Ok(client) = crate::http_fetch::public_http_client(&url).await else {
            return empty_response(StatusCode::FORBIDDEN);
        };
        let Ok(response) = client
            .get(url.clone())
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            )
            .send()
            .await
        else {
            return empty_response(StatusCode::BAD_GATEWAY);
        };
        let location = response
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok());
        match manga_img_redirect(&url, response.status(), location) {
            Some(next) if redirects < MANGA_IMG_MAX_REDIRECTS => {
                redirects += 1;
                url = next;
            }
            _ => break response,
        }
    };
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let ctype = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();
    let Some(bytes) = read_capped(upstream, crate::http_fetch::MAX_CHAPTER_IMAGE_BYTES).await
    else {
        return empty_response(StatusCode::BAD_GATEWAY);
    };
    manga_img_response(status, &ctype, bytes)
}

// The caller needs no pairing key, so it must not make Harbor buffer a body of any size.
async fn read_capped(mut response: reqwest::Response, max: u64) -> Option<Vec<u8>> {
    if response.content_length().is_some_and(|size| size > max) {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if (bytes.len() as u64).saturating_add(chunk.len() as u64) > max {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    Some(bytes)
}

// This origin also serves the web UI, so a reply the remote host labels as HTML or script
// must not run here: no sniffing, and a sandbox without scripts or same-origin access.
fn manga_img_response(status: StatusCode, ctype: &str, bytes: Vec<u8>) -> Response<Body> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, ctype)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "sandbox; default-src 'none'",
        )
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "public, max-age=86400")
        .body(Body::from(bytes))
        .unwrap()
}

// Only desktop-produced PNG bytes may enter this store. The unguessable token
// is a capability distributed through the existing LAN remote session; no
// path, URL, or arbitrary filesystem access is accepted by the endpoint.
const MANGA_PAGE_LIMIT: usize = 32 * 1024 * 1024;
const MANGA_CACHE_LIMIT: usize = 192 * 1024 * 1024;
const MANGA_CACHE_ENTRIES: usize = 32;
const MANGA_PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";

#[derive(Default)]
struct RemoteMangaPages {
    bytes: usize,
    pages: HashMap<String, Bytes>,
}

impl RemoteMangaPages {
    fn insert(&mut self, png: &[u8]) -> Result<String, String> {
        if png.len() > MANGA_PAGE_LIMIT || !png.starts_with(MANGA_PNG_MAGIC) {
            return Err("Invalid or oversized upscaled manga PNG".into());
        }
        if self.bytes + png.len() > MANGA_CACHE_LIMIT || self.pages.len() >= MANGA_CACHE_ENTRIES {
            return Err("Remote manga image cache is full".into());
        }
        let token = uuid::Uuid::new_v4().simple().to_string();
        self.pages.insert(token.clone(), Bytes::copy_from_slice(png));
        self.bytes += png.len();
        Ok(format!("/manga-upscaled/{token}"))
    }

    fn release(&mut self, urls: &[String]) {
        for url in urls {
            if let Some(token) = url.strip_prefix("/manga-upscaled/") {
                if let Some(bytes) = self.pages.remove(token) {
                    self.bytes -= bytes.len();
                }
            }
        }
    }
}

async fn remote_manga_page(
    State(state): State<ServeState>,
    axum::extract::Path(token): axum::extract::Path<String>,
) -> Response<Body> {
    let png = state.manga_pages.lock().unwrap().pages.get(&token).cloned();
    match png {
        Some(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "image/png")
            .header(header::CACHE_CONTROL, "private, max-age=300")
            .header("X-Content-Type-Options", "nosniff")
            .body(Body::from(bytes))
            .unwrap(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

#[tauri::command]
pub fn remote_manga_publish_page(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let guard = serve_state_slot().lock().unwrap();
    let state = guard.as_ref().ok_or("Remote server is not running")?;
    let mut store = state.manga_pages.lock().unwrap();
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => store.insert(bytes),
        // Some WebViews transport typed arrays as JSON instead of raw IPC.
        tauri::ipc::InvokeBody::Json(value) => {
            let values = value.as_array().ok_or("Expected PNG bytes")?;
            if values.len() > MANGA_PAGE_LIMIT {
                return Err("Oversized manga PNG".into());
            }
            let bytes: Result<Vec<u8>, _> = values.iter()
                .map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()).ok_or("Invalid PNG byte"))
                .collect();
            store.insert(&bytes?)
        }
    }
}

#[tauri::command]
pub fn remote_manga_release_pages(urls: Vec<String>) {
    if let Some(state) = serve_state_slot().lock().unwrap().as_ref() {
        state.manga_pages.lock().unwrap().release(&urls);
    }
}

async fn serve_http(State(state): State<ServeState>, uri: axum::http::Uri) -> Response<Body> {
    if uri.path() == "/setup" || uri.path().starts_with("/setup/") {
        return StatusCode::NOT_FOUND.into_response();
    }
    let path_and_query = uri
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    let response = match proxy_dev_frontend(&path_and_query).await {
        Some(proxied) => proxied,
        None => serve_bundled_asset(&state.app, uri.path()),
    };
    if SERVE_WEB_APP.load(Ordering::SeqCst) {
        return response;
    }
    hide_web_app(uri.path(), response)
}

const TOKEN_FILE: &str = "web-remote-token.txt";
const TOKEN_HEX_LEN: usize = 64;
// Broadcast frames a socket without the pairing key may still receive: probes only.
const UNAUTHED_OUTBOUND: [&str; 3] = ["hello", "pong", "error"];
// Frames remote_ws_send may address to one unauthed socket: the broadcast set plus its own acks.
const UNAUTHED_DIRECT: [&str; 4] = ["hello", "pong", "error", "ack"];
const UNAUTHORIZED_FRAME: &str = r#"{"t":"error","code":"unauthorized","message":"Scan the QR code in Harbor again to pair this remote."}"#;

fn token_slot() -> &'static Mutex<Option<String>> {
    static S: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

// Two v4 UUIDs give 244 random bits from the OS generator without another dependency.
fn generate_token() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}

fn is_valid_token(token: &str) -> bool {
    token.len() == TOKEN_HEX_LEN
        && token
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn token_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(TOKEN_FILE))
}

// Flushed before the rename, so a crash leaves the old token or the new one, never a torn file.
fn write_token_file(path: &std::path::Path, token: &str) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_extension("txt.tmp");
    let mut file = std::fs::File::create(&tmp)?;
    file.write_all(token.as_bytes())?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(&tmp, path)
}

/// The pairing token, loaded from disk once, created on first use; an unwritable disk keeps it in memory.
fn remote_token(app: &AppHandle) -> String {
    let mut slot = token_slot().lock().unwrap();
    if let Some(token) = slot.as_ref() {
        return token.clone();
    }
    let path = token_path(app);
    let stored = path
        .as_ref()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| is_valid_token(s));
    let token = match stored {
        Some(token) => token,
        None => {
            let token = generate_token();
            if let Some(p) = path.as_ref() {
                if let Err(e) = write_token_file(p, &token) {
                    eprintln!("[web-serve] could not save the remote pairing token: {e}");
                }
            }
            token
        }
    };
    *slot = Some(token.clone());
    token
}

fn query_key(query: Option<&str>) -> Option<String> {
    query?
        .split('&')
        .find_map(|pair| pair.strip_prefix("k=").map(pct_decode))
        .filter(|k| !k.is_empty())
}

fn key_matches(provided: Option<&str>, expected: &str) -> bool {
    let Some(provided) = provided else {
        return false;
    };
    if expected.is_empty() || provided.len() != expected.len() {
        return false;
    }
    provided
        .bytes()
        .zip(expected.bytes())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b))
        == 0
}

fn frame_type(frame: &str) -> Option<String> {
    serde_json::from_str::<serde_json::Value>(frame)
        .ok()
        .and_then(|v| v.get("t").and_then(|t| t.as_str()).map(str::to_string))
}

fn outbound_allowed_unauthed(frame: &str) -> bool {
    frame_type(frame).is_some_and(|t| UNAUTHED_OUTBOUND.contains(&t.as_str()))
}

fn direct_allowed_unauthed(frame: &str) -> bool {
    frame_type(frame).is_some_and(|t| UNAUTHED_DIRECT.contains(&t.as_str()))
}

#[tauri::command]
pub fn web_remote_token(app: AppHandle) -> String {
    remote_token(&app)
}

async fn remote_ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<ServeState>,
    RawQuery(query): RawQuery,
) -> Response<Body> {
    if *state.stopped.borrow() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let expected = remote_token(&state.app);
    let authed = key_matches(query_key(query.as_deref()).as_deref(), &expected);
    ws.on_upgrade(move |socket| handle_remote_socket(socket, state, authed))
        .into_response()
}

async fn handle_remote_socket(socket: WebSocket, state: ServeState, authed: bool) {
    let client_id = NEXT_CLIENT_ID.fetch_add(1, Ordering::SeqCst);
    let mut stopped = state.stopped.subscribe();
    if *stopped.borrow() { return; }
    let mut direct_rx = state.clients.register(client_id, authed);

    let (mut sender, mut receiver) = socket.split();
    if !authed {
        let _ = sender
            .send(Message::Text(UNAUTHORIZED_FRAME.to_string().into()))
            .await;
    }
    let mut outbound_rx = state.outbound.subscribe();
    let clients = state.clients.clone();
    let _ = state.app.emit(
        "remote://client",
        serde_json::json!({ "action": "join", "clientId": client_id, "authed": authed }),
    );

    let send_task = tauri::async_runtime::spawn(async move {
        loop {
            let msg = tokio::select! {
                direct = direct_rx.recv() => match direct {
                    Some(msg) => msg,
                    None => break,
                },
                shared = outbound_rx.recv() => match shared {
                    Ok(msg) if !clients.update_required(client_id) && (authed || outbound_allowed_unauthed(&msg)) => msg,
                    Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                },
            };
            if sender.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    loop {
        let msg = tokio::select! {
            _ = stopped.changed() => break,
            msg = receiver.next() => match msg {
                Some(Ok(msg)) => msg,
                _ => break,
            },
        };
        match msg {
            Message::Text(text) => {
                if state.clients.update_required(client_id) { continue; }
                let _ = state.app.emit(
                    "remote://cmd",
                    serde_json::json!({
                        "clientId": client_id,
                        "raw": text.to_string(),
                        "authed": authed,
                    }),
                );
            }
            Message::Close(_) => break,
            Message::Ping(_) | Message::Pong(_) | Message::Binary(_) => {}
        }
    }

    send_task.abort();
    state.clients.remove(client_id);
    let _ = state.app.emit(
        "remote://client",
        serde_json::json!({ "action": "leave", "clientId": client_id, "authed": authed }),
    );
}

/// Closes every open socket when remote access turns off; an unchanged value leaves them connected.
fn set_remote_access(stopped: &watch::Sender<bool>, allowed: bool) {
    stopped.send_if_modified(|value| std::mem::replace(value, !allowed) == allowed);
}

/// `web_app` serves Harbor as a page for browsers; `remote` accepts paired devices and remotes.
#[tauri::command]
pub async fn web_serve_start(app: AppHandle, web_app: bool, remote: bool) -> Result<u16, String> {
    SERVE_WEB_APP.store(web_app, Ordering::SeqCst);
    if RUNNING.load(Ordering::SeqCst) {
        if let Some(state) = serve_state_slot().lock().unwrap().as_ref() {
            set_remote_access(&state.stopped, remote);
        }
        return Ok(WEB_PORT);
    }
    let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], WEB_PORT)))
        .await
        .map_err(|e| format!("port {} unavailable: {}", WEB_PORT, e))?;
    let (tx, rx) = oneshot::channel::<()>();
    *shutdown_slot().lock().unwrap() = Some(tx);

    let (outbound, _) = broadcast::channel::<String>(256);
    let generation = NEXT_SERVER_GENERATION.fetch_add(1, Ordering::SeqCst);
    let state = ServeState {
        generation,
        stopped: watch::channel(!remote).0,
        app: app.clone(),
        outbound,
        clients: Arc::new(ClientRegistry::default()),
        manga_pages: Arc::new(Mutex::new(RemoteMangaPages::default())),
    };
    *serve_state_slot().lock().unwrap() = Some(state.clone());
    RUNNING.store(true, Ordering::SeqCst);

    let router = axum::Router::new()
        .route("/api/remote", get(remote_ws_handler))
        .route("/manga-img", get(manga_img_proxy))
        .route("/manga-upscaled/{token}", get(remote_manga_page))
        .fallback(serve_http)
        .with_state(state)
        .merge(crate::torrent_engine::paired::router(app.clone()))
        .merge(crate::cast_hls::router(crate::processor::sessions()));

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
        // A stopped older server may finish draining after a new one starts.
        // Its completion must not clear the replacement server's state.
        let mut slot = serve_state_slot().lock().unwrap();
        if slot.as_ref().is_some_and(|state| state.generation == generation) {
            *slot = None;
            RUNNING.store(false, Ordering::SeqCst);
        }
    });
    if is_tauri_dev() {
        eprintln!(
            "[web-serve] Harbor remote WS on 0.0.0.0:{} (UI proxied from {})",
            WEB_PORT, DEV_FRONTEND
        );
    } else {
        eprintln!(
            "[web-serve] listening on 0.0.0.0:{} (web app: {web_app}, remote: {remote})",
            WEB_PORT
        );
    }
    Ok(WEB_PORT)
}

#[tauri::command]
pub fn web_serve_stop() {
    if let Some(tx) = shutdown_slot().lock().unwrap().take() {
        let _ = tx.send(());
    }
    if let Some(state) = serve_state_slot().lock().unwrap().take() {
        state.stopped.send_replace(true);
    }
    RUNNING.store(false, Ordering::SeqCst);
}

#[tauri::command]
pub fn web_serve_status() -> bool {
    RUNNING.load(Ordering::SeqCst)
}

/// Push a JSON text frame to every connected remote client.
#[tauri::command]
pub fn remote_ws_broadcast(payload: String) -> Result<(), String> {
    let guard = serve_state_slot().lock().unwrap();
    let Some(state) = guard.as_ref() else {
        return Ok(());
    };
    let _ = state.outbound.send(payload);
    Ok(())
}

/// Push a JSON text frame to one remote client; false when it has disconnected or may not receive that frame.
#[tauri::command]
pub fn remote_ws_send(client_id: u64, payload: String) -> Result<bool, String> {
    let guard = serve_state_slot().lock().unwrap();
    let Some(state) = guard.as_ref() else {
        return Ok(false);
    };
    Ok(state.clients.send(client_id, payload))
}

#[tauri::command]
pub async fn remote_ws_client_count() -> Result<usize, String> {
    let guard = serve_state_slot().lock().unwrap();
    Ok(guard.as_ref().map_or(0, |state| state.clients.len()))
}

#[tauri::command]
pub fn remote_manga_server_state() -> (u64, usize) {
    let guard = serve_state_slot().lock().unwrap();
    guard.as_ref().map_or((0, 0), |state| (state.generation, state.clients.authenticated_count()))
}

#[tauri::command]
pub fn remote_ws_require_update(client_id: u64) -> bool {
    let guard = serve_state_slot().lock().unwrap();
    guard.as_ref().is_some_and(|state| state.clients.require_update(client_id))
}

#[cfg(test)]
mod tests {
    use super::{
        direct_allowed_unauthed, generate_token, hide_web_app, is_valid_token, key_matches, manga_img_proxy,
        manga_img_redirect, manga_img_response, manga_img_target, outbound_allowed_unauthed,
        query_key, read_capped, set_remote_access, ClientRegistry,
    };
    use axum::http::StatusCode;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn manga_image_target_takes_only_an_http_url_from_u() {
        assert_eq!(
            manga_img_target(Some("x=1&u=https%3A%2F%2Fcdn.example%2Fp%2F1.jpg")).map(String::from),
            Some("https://cdn.example/p/1.jpg".to_string())
        );
        assert!(manga_img_target(Some("u=file%3A%2F%2F%2Fetc%2Fpasswd")).is_none());
        assert!(manga_img_target(Some("u=not%20a%20url")).is_none());
        assert!(manga_img_target(Some("x=1")).is_none());
        assert!(manga_img_target(None).is_none());
    }

    fn page(path: &str, mime: &str) -> StatusCode {
        let response = axum::response::Response::builder()
            .header("content-type", mime)
            .body(axum::body::Body::from("x"))
            .unwrap();
        hide_web_app(path, response).status()
    }

    #[test]
    fn with_the_web_app_off_only_companion_pages_and_their_files_are_served() {
        for path in ["/remote", "/remote/", "/reader"] {
            assert_eq!(page(path, "text/html"), StatusCode::OK, "{path}");
        }
        assert_eq!(page("/assets/index-abc.js", "text/javascript"), StatusCode::OK);
        for path in ["/", "", "/index.html", "/%69ndex.html", "/remote/x", "/tray.html", "/setup", "/unknown"] {
            assert_eq!(page(path, "text/html; charset=utf-8"), StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[test]
    fn remote_access_only_signals_sockets_when_it_changes() {
        let (stopped, mut socket) = tokio::sync::watch::channel(false);
        set_remote_access(&stopped, true);
        assert!(!socket.has_changed().unwrap());
        set_remote_access(&stopped, false);
        assert!(socket.has_changed().unwrap());
        assert!(*socket.borrow_and_update());
        set_remote_access(&stopped, true);
        assert!(!*socket.borrow_and_update());
    }

    // The first three slipped past the old text check on the host and were fetched.
    #[tokio::test]
    async fn manga_image_proxy_refuses_targets_on_this_machine_or_network() {
        for target in [
            "http://a@127.0.0.1:1/",
            "http://2130706433:1/",
            "http://%5B::ffff:127.0.0.1%5D:1/",
            "http://%5B::1%5D:1/",
            "http://localhost:1/",
            "http://192.168.1.1:1/",
        ] {
            let uri: axum::http::Uri = format!("/manga-img?u={target}").parse().unwrap();
            let response = manga_img_proxy(uri).await;
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{target}");
        }
    }

    #[test]
    fn manga_image_redirects_are_followed_only_to_web_addresses() {
        let page = reqwest::Url::parse("https://cdn.example/p/1.jpg").unwrap();
        let found = reqwest::StatusCode::FOUND;
        let next = |location| manga_img_redirect(&page, found, Some(location)).map(String::from);
        assert_eq!(
            next("/p/2.jpg"),
            Some("https://cdn.example/p/2.jpg".to_string())
        );
        assert_eq!(
            next("http://127.0.0.1/x"),
            Some("http://127.0.0.1/x".to_string()),
            "the next hop goes through the public-address check again"
        );
        assert_eq!(next("file:///etc/passwd"), None);
        assert_eq!(manga_img_redirect(&page, found, None), None);
        for status in [
            reqwest::StatusCode::OK,
            reqwest::StatusCode::MULTIPLE_CHOICES,
            reqwest::StatusCode::NOT_MODIFIED,
        ] {
            assert_eq!(
                manga_img_redirect(&page, status, Some("/p/2.jpg")),
                None,
                "{status}"
            );
        }
    }

    #[tokio::test]
    async fn manga_image_bodies_over_the_cap_are_refused() {
        let reply = |body: &'static str| reqwest::Response::from(axum::http::Response::new(body));
        assert_eq!(
            read_capped(reply("0123456789"), 10).await,
            Some(b"0123456789".to_vec())
        );
        assert_eq!(read_capped(reply("0123456789"), 9).await, None);
    }

    #[test]
    fn a_proxied_page_cannot_run_as_the_web_ui() {
        let response = manga_img_response(StatusCode::OK, "text/html", b"<script>".to_vec());
        let headers = response.headers();
        assert_eq!(headers["x-content-type-options"], "nosniff");
        let csp = headers["content-security-policy"].to_str().unwrap();
        assert!(csp.starts_with("sandbox;"), "{csp}");
        assert!(csp.contains("default-src 'none'"), "{csp}");
    }

    #[test]
    fn query_key_reads_k_among_other_params() {
        assert_eq!(query_key(Some("k=abc")), Some("abc".to_string()));
        assert_eq!(query_key(Some("x=1&k=a%62c&y=2")), Some("abc".to_string()));
        assert_eq!(query_key(Some("kk=abc&key=1")), None);
        assert_eq!(query_key(Some("")), None);
        assert_eq!(query_key(None), None);
    }

    #[test]
    fn key_matches_only_the_exact_token() {
        assert!(key_matches(Some(TOKEN), TOKEN));
        assert!(!key_matches(None, TOKEN));
        assert!(!key_matches(Some(""), TOKEN));
        assert!(!key_matches(Some(&TOKEN[..63]), TOKEN));
        let mut wrong = TOKEN.to_string();
        wrong.replace_range(63..64, "0");
        assert!(!key_matches(Some(&wrong), TOKEN));
        assert!(!key_matches(Some(TOKEN), ""));
    }

    #[test]
    fn missing_or_wrong_k_in_the_upgrade_query_is_unauthed() {
        let authed = |q: Option<&str>| key_matches(query_key(q).as_deref(), TOKEN);
        assert!(authed(Some(&format!("k={TOKEN}"))));
        assert!(!authed(None));
        assert!(!authed(Some("k=")));
        assert!(!authed(Some("k=deadbeef")));
        assert!(!authed(Some(&format!("key={TOKEN}"))));
    }

    #[test]
    fn generated_tokens_are_64_hex_and_distinct() {
        let a = generate_token();
        let b = generate_token();
        assert!(is_valid_token(&a));
        assert!(is_valid_token(&b));
        assert_ne!(a, b);
        assert!(!is_valid_token("xyz"));
        assert!(!is_valid_token(&TOKEN.to_uppercase()));
    }

    #[test]
    fn manga_client_count_excludes_probes_and_outdated_clients() {
        let registry = ClientRegistry::default();
        let _probe = registry.register(1, false);
        let mut legacy = registry.register(2, true);
        let _current = registry.register(3, true);
        assert_eq!(registry.authenticated_count(), 2);
        assert!(!registry.require_update(1));
        assert!(registry.require_update(2));
        assert!(legacy.try_recv().unwrap().contains("unauthorized"));
        assert!(registry.update_required(2));
        assert!(!registry.send(2, r#"{"t":"snapshot"}"#.to_string()));
        assert_eq!(registry.authenticated_count(), 1);
        registry.remove(3);
        assert_eq!(registry.authenticated_count(), 0);
    }

    #[test]
    fn unauthed_sockets_get_no_snapshots() {
        assert!(!outbound_allowed_unauthed(r#"{"t":"snapshot","snapshot":{"tmdbKey":"x"}}"#));
        assert!(outbound_allowed_unauthed(r#"{"t":"hello","proto":1,"server":"harbor-remote"}"#));
        assert!(outbound_allowed_unauthed(r#"{"t":"pong","at":1}"#));
        assert!(!outbound_allowed_unauthed(r#"{"t":"harborSetup","proto":1,"offer":null}"#));
        assert!(!outbound_allowed_unauthed("not json"));
    }

    #[test]
    fn broadcast_acks_never_reach_unauthed_sockets() {
        assert!(!outbound_allowed_unauthed(r#"{"t":"ack","id":"c1","ok":true,"token":"x"}"#));
    }

    #[test]
    fn direct_sends_to_unauthed_sockets_allow_acks_but_not_snapshots() {
        assert!(direct_allowed_unauthed(r#"{"t":"ack","id":"c1","ok":true}"#));
        assert!(direct_allowed_unauthed(r#"{"t":"hello","proto":1}"#));
        assert!(!direct_allowed_unauthed(r#"{"t":"snapshot","snapshot":{}}"#));
    }

    #[test]
    fn per_client_send_reaches_only_the_target_client() {
        let registry = ClientRegistry::default();
        let mut a = registry.register(1, true);
        let mut b = registry.register(2, true);
        assert!(registry.send(2, r#"{"t":"ack","id":"x","ok":true}"#.to_string()));
        assert_eq!(b.try_recv().unwrap(), r#"{"t":"ack","id":"x","ok":true}"#);
        assert!(a.try_recv().is_err());
        assert_eq!(registry.len(), 2);
    }

    #[test]
    fn per_client_send_to_an_unknown_or_removed_client_returns_false() {
        let registry = ClientRegistry::default();
        assert!(!registry.send(9, "{}".to_string()));
        let _rx = registry.register(3, true);
        registry.remove(3);
        assert!(!registry.send(3, r#"{"t":"ack","id":"x","ok":true}"#.to_string()));
        assert_eq!(registry.len(), 0);
    }

    #[test]
    fn per_client_send_to_an_unauthed_client_drops_frames_outside_the_allowlist() {
        let registry = ClientRegistry::default();
        let mut rx = registry.register(4, false);
        assert!(!registry.send(4, r#"{"t":"snapshot","snapshot":{}}"#.to_string()));
        assert!(rx.try_recv().is_err());
        assert!(registry.send(4, r#"{"t":"ack","id":"p","ok":true}"#.to_string()));
        assert!(rx.try_recv().is_ok());
    }

    #[test]
    fn per_client_send_to_a_closed_socket_returns_false() {
        let registry = ClientRegistry::default();
        drop(registry.register(5, true));
        assert!(!registry.send(5, r#"{"t":"ack","id":"x","ok":true}"#.to_string()));
    }
}

#[cfg(test)]
mod remote_manga_tests {
    use super::*;

    #[test]
    fn remote_manga_capabilities_are_unique_bounded_and_revocable() {
        let mut cache = RemoteMangaPages::default();
        assert!(cache.insert(b"not a PNG").is_err());
        let a = cache.insert(MANGA_PNG_MAGIC).unwrap();
        let b = cache.insert(MANGA_PNG_MAGIC).unwrap();
        assert_ne!(a, b);
        assert_eq!(cache.bytes, MANGA_PNG_MAGIC.len() * 2);
        assert_eq!(cache.pages.len(), 2);
        cache.release(&[a.clone(), a.clone(), "/unrelated/path".into()]);
        assert!(!cache.pages.contains_key(a.strip_prefix("/manga-upscaled/").unwrap()));
        assert_eq!(cache.bytes, MANGA_PNG_MAGIC.len());
        for _ in 1..MANGA_CACHE_ENTRIES {
            cache.insert(MANGA_PNG_MAGIC).unwrap();
        }
        assert!(cache.insert(MANGA_PNG_MAGIC).is_err());
        cache.release(&[b]);
        assert!(cache.insert(MANGA_PNG_MAGIC).is_ok());
    }
}
