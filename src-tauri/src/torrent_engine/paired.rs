use super::stream_route::{h_create, h_remote_stream, h_settings, CreateBody};
use axum::{
    extract::{Json, Path, RawQuery, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Router,
};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use tauri::AppHandle;

// A ticket belongs to one authenticated socket. Never persist a pairing key in a media URL.
static TICKETS: LazyLock<Mutex<HashMap<String, Instant>>> = LazyLock::new(Default::default);
const TTL: Duration = Duration::from_secs(60);

#[tauri::command]
pub(crate) fn paired_engine_ticket(ticket: Option<String>, release: bool) -> Option<String> {
    let mut tickets = TICKETS.lock().ok()?;
    tickets.retain(|_, at| at.elapsed() < TTL);
    if let Some(ref key) = ticket {
        tickets.remove(key);
    }
    if release || !super::lifecycle().is_enabled() || !crate::web_server::web_serve_status() {
        return None;
    }
    let key = ticket
        .filter(|s| uuid::Uuid::parse_str(s).is_ok())
        .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string());
    tickets.insert(key.clone(), Instant::now());
    Some(key)
}

fn allowed(key: &str) -> bool {
    super::lifecycle().is_enabled()
        && TICKETS
            .lock()
            .is_ok_and(|tickets| tickets.get(key).is_some_and(|at| at.elapsed() < TTL))
}

// The processor may read a torrent it is serving to this same peer. Never
// pass a client-supplied LAN address or a bearer ticket on to mpv.
pub(crate) fn source(path: &str) -> Option<(String, usize)> {
    let mut parts = path.strip_prefix("/paired-engine/")?.split('/');
    let key = parts.next()?;
    let hash = parts.next()?;
    let index = parts.next()?.parse().ok()?;
    if parts.next().is_some()
        || hash.len() != 40
        || !hash.bytes().all(|b| b.is_ascii_hexdigit())
        || !allowed(key)
    {
        return None;
    }
    Some((hash.to_owned(), index))
}

pub(crate) async fn processed_file(hash: String, index: usize, headers: HeaderMap) -> Response {
    let Some(session) = super::current_session() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    super::stream_route::stream_file(&session, &hash, index, &headers, false).await
}

async fn settings(Path(key): Path<String>) -> Response {
    if !allowed(&key) {
        return StatusCode::FORBIDDEN.into_response();
    }
    h_settings().await
}
async fn create(
    State(app): State<AppHandle>,
    Path((key, hash)): Path<(String, String)>,
    body: Json<CreateBody>,
) -> Response {
    if !allowed(&key) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(session) = super::ensure_session(&app).await else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    h_create(State(session), Path(hash), body).await
}
async fn stream(
    State(app): State<AppHandle>,
    Path((key, hash, index)): Path<(String, String, usize)>,
    query: RawQuery,
    headers: HeaderMap,
    method: Method,
) -> Response {
    if !allowed(&key) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(session) = super::ensure_session(&app).await else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    h_remote_stream(State(session), Path((hash, index)), query, headers, method).await
}

pub(crate) fn router(app: AppHandle) -> Router {
    Router::new()
        .route("/paired-engine/{key}/settings", get(settings))
        .route(
            "/paired-engine/{key}/{hash}/create",
            post(create).options(|| async { StatusCode::NO_CONTENT }),
        )
        .route(
            "/paired-engine/{key}/{hash}/{index}",
            get(stream).options(|| async { StatusCode::NO_CONTENT }),
        )
        .layer(axum::middleware::map_response(
            |mut response: Response| async move {
                let h = response.headers_mut();
                h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
                h.insert(
                    header::ACCESS_CONTROL_ALLOW_METHODS,
                    "GET, POST, HEAD, OPTIONS".parse().unwrap(),
                );
                h.insert(
                    header::ACCESS_CONTROL_ALLOW_HEADERS,
                    "content-type, range".parse().unwrap(),
                );
                h.insert(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "content-range, accept-ranges, content-length"
                        .parse()
                        .unwrap(),
                );
                h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
                response
            },
        ))
        .with_state(app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn denied_or_expired_tickets_never_resolve_torrents() {
        let hash = "a".repeat(40);
        let key = uuid::Uuid::new_v4().simple().to_string();
        let path = format!("/paired-engine/{key}/{hash}/0");
        assert!(source(&path).is_none());
        TICKETS
            .lock()
            .unwrap()
            .insert(key.clone(), Instant::now() - TTL);
        assert!(source(&path).is_none());
        assert!(source(&format!("{path}/extra")).is_none());
        paired_engine_ticket(Some(key.clone()), true);
        assert!(!TICKETS.lock().unwrap().contains_key(&key));
    }
}
