//! Keep signed source URLs out of FFmpeg arguments. Pin DNS and validate every
//! redirect on the processor. Only expose a single byte-range resource on loopback.
use axum::{
    body::Body,
    http::{header, HeaderMap, StatusCode},
    response::Response,
    routing::get,
    Router,
};
use reqwest::Url;
use std::time::Duration;

pub(super) struct Input {
    pub url: String,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for Input {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn valid(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && !url.path().to_ascii_lowercase().ends_with(".m3u8")
        && !url.path().to_ascii_lowercase().ends_with(".mpd")
}

async fn serve(mut target: Url, headers: HeaderMap) -> Result<Response, StatusCode> {
    for _ in 0..6 {
        if !valid(&target) {
            return Err(StatusCode::FORBIDDEN);
        }
        let addresses = crate::http_fetch::resolve_public_target(&target)
            .await
            .map_err(|_| StatusCode::FORBIDDEN)?;
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .resolve_to_addrs(
                target.host_str().ok_or(StatusCode::BAD_REQUEST)?,
                &addresses,
            )
            .build()
            .map_err(|_| StatusCode::BAD_GATEWAY)?;
        let mut req = client
            .get(target.clone())
            .header(header::ACCEPT_ENCODING, "identity");
        if let Some(range) = headers.get(header::RANGE) {
            req = req.header(header::RANGE, range);
        }
        let reply = req.send().await.map_err(|_| StatusCode::BAD_GATEWAY)?;
        if reply.status().is_redirection() {
            let location = reply
                .headers()
                .get(header::LOCATION)
                .and_then(|h| h.to_str().ok())
                .ok_or(StatusCode::BAD_GATEWAY)?;
            target = target.join(location).map_err(|_| StatusCode::BAD_GATEWAY)?;
            continue;
        }
        if !reply.status().is_success() {
            return Err(reply.status());
        }
        let mut response = Response::builder().status(reply.status());
        for key in [
            header::CONTENT_TYPE,
            header::CONTENT_LENGTH,
            header::CONTENT_RANGE,
            header::ACCEPT_RANGES,
        ] {
            if let Some(value) = reply.headers().get(&key) {
                response = response.header(key, value);
            }
        }
        return response
            .body(Body::from_stream(reply.bytes_stream()))
            .map_err(|_| StatusCode::BAD_GATEWAY);
    }
    Err(StatusCode::BAD_GATEWAY)
}

pub(super) async fn open(source: &str) -> Result<Input, String> {
    if source.len() > 16384 {
        return Err("source".into());
    }
    let target = Url::parse(source).map_err(|_| "source")?;
    if !valid(&target) {
        return Err("source".into());
    }
    let torrent = crate::torrent_engine::paired::source(target.path());
    if torrent.is_none() {
        crate::http_fetch::resolve_public_target(&target)
            .await
            .map_err(|_| "source")?;
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|_| "bind")?;
    let path = format!("/{}", uuid::Uuid::new_v4());
    let url = format!(
        "http://{}{path}",
        listener.local_addr().map_err(|_| "bind")?
    );
    let router = if let Some((hash, index)) = torrent {
        Router::new().route(&path, get(move |headers: HeaderMap| {
            crate::torrent_engine::paired::processed_file(hash.clone(), index, headers)
        }))
    } else {
        Router::new().route(
            &path,
            get(move |headers: HeaderMap| serve(target.clone(), headers)),
        )
    };
    let task = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(Input { url, task })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn refuses_machine_local_and_playlist_inputs() {
        for source in [
            "file:///etc/passwd",
            "http://127.0.0.1/test",
            "http://10.0.0.1",
            "https://a:b@example.com",
            "https://example.com/film.m3u8?x=1",
            "http://[::1]/",
        ] {
            assert!(open(source).await.is_err());
        }
    }
}
