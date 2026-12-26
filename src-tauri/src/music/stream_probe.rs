use super::{MusicStream, MusicVideoStream};
use std::sync::LazyLock;
use std::time::Duration;

const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
static PROBE_CLIENT: LazyLock<Result<reqwest::Client, reqwest::Error>> =
    LazyLock::new(|| reqwest::Client::builder().timeout(PROBE_TIMEOUT).build());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum StreamHealth {
    Usable,
    Expired,
}

pub(super) fn expiry_status(status: u16) -> bool {
    matches!(status, 401 | 403 | 410)
}

async fn stream_status(stream: &MusicStream) -> Result<reqwest::StatusCode, String> {
    let client = PROBE_CLIENT
        .as_ref()
        .map_err(|_| "Music stream verification is unavailable".to_string())?;
    let response = client
        .get(stream.url.trim())
        .headers(stream.request_headers()?)
        // Match mpv's opening range; a one-byte probe can pass for a URL
        // that rejects actual playback. Drop the response without reading audio.
        .header(reqwest::header::RANGE, "bytes=0-")
        .send()
        .await
        .map_err(|error| {
            let category = if error.is_timeout() { "timeout" } else if error.is_connect() { "connection" } else if error.is_builder() { "invalid-request" } else { "request" };
            crate::music::trace::log(format!("stream probe error category={category}"));
            "Music could not verify the stream. Please retry.".to_string()
        })?;
    crate::music::trace::log(format!("stream probe HTTP {}", response.status().as_u16()));
    Ok(response.status())
}

/// Preserve the cache's tolerant policy for rejected responses, but a URL this machine
/// cannot reach is not playable: re-resolve instead of handing mpv a source that may wait
/// forever with nothing to report.
pub(super) async fn probe_stream(stream: &MusicStream) -> StreamHealth {
    let url = stream.url.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return StreamHealth::Usable;
    }
    if stream.request_headers().is_err() {
        return StreamHealth::Expired;
    }
    match stream_status(stream).await {
        Ok(status) if expiry_status(status.as_u16()) => StreamHealth::Expired,
        Ok(_) => StreamHealth::Usable,
        Err(_) => StreamHealth::Expired,
    }
}

/// Fresh YouTube extraction must be playable before it reaches the stream cache.
pub(super) async fn validate_stream(stream: MusicStream) -> Result<MusicStream, String> {
    let status = stream_status(&stream).await?;
    if !matches!(status.as_u16(), 200 | 206) {
        return Err(format!(
            "YouTube rejected the audio stream (HTTP {}). Please retry or choose another source.",
            status.as_u16()
        ));
    }
    Ok(stream)
}

/// An extracted URL is not evidence that the CDN will serve it. Validate
/// both split renditions using the same opening range as the player.
pub(super) async fn validate_video_stream(stream: MusicVideoStream) -> Result<MusicVideoStream, String> {
    let check = |url: String| MusicStream {
        url,
        mime_type: String::new(),
        bitrate: 0,
        http_headers: stream.http_headers.clone(),
    };
    let video = check(stream.url.clone());
    let audio = stream.audio_url.clone().map(check);
    let (picture_status, audio_status) = tokio::join!(
        stream_status(&video),
        async {
            match audio.as_ref() {
                Some(audio) => stream_status(audio).await.map(Some),
                None => Ok(None),
            }
        },
    );
    // Prefer reporting an explicit provider-wide restriction if either request
    // observed it, even when the other request failed with another error.
    if matches!(&picture_status, Ok(status) if status.as_u16() == 429)
        || matches!(&audio_status, Ok(Some(status)) if status.as_u16() == 429)
    {
        return Err("YouTube rejected the video stream (HTTP 429).".into());
    }
    for status in std::iter::once(picture_status?).chain(audio_status?) {
        if !matches!(status.as_u16(), 200 | 206) {
            return Err(format!(
                "YouTube rejected the video stream (HTTP {}). Please retry or choose another source.",
                status.as_u16()
            ));
        }
    }
    Ok(stream)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn fixture(status: &str) -> (MusicStream, tokio::task::JoinHandle<String>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let status = status.to_string();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            while !request.ends_with(b"\r\n\r\n") {
                let mut byte = [0];
                socket.read_exact(&mut byte).await.unwrap();
                request.push(byte[0]);
                assert!(request.len() < 8192);
            }
            socket
                .write_all(
                    format!("HTTP/1.1 {status}\r\nContent-Length: 1000000\r\n\r\n").as_bytes(),
                )
                .await
                .unwrap();
            // No audio body: validation must finish after reading the headers.
            if !status.starts_with("204") {
                let mut byte = [0];
                let _ = socket.read(&mut byte).await;
            }
            String::from_utf8(request).unwrap()
        });
        (
            MusicStream {
                url: format!("http://{address}/audio?token=fixture-secret"),
                mime_type: "audio/webm".into(),
                bitrate: 0,
                http_headers: [("User-Agent".into(), "fixture-player".into())].into(),
            },
            server,
        )
    }

    #[tokio::test]
    async fn fresh_stream_rejects_403_without_exposing_the_signed_url() {
        let (stream, server) = fixture("403 Forbidden").await;
        let error = tokio::time::timeout(Duration::from_secs(2), validate_stream(stream))
            .await
            .unwrap()
            .unwrap_err();
        assert!(error.contains("403"));
        assert!(!error.contains("fixture-secret"));
        let request = tokio::time::timeout(Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap()
            .to_ascii_lowercase();
        assert!(request.contains("range: bytes=0-\r\n"));
        assert!(request.contains("user-agent: fixture-player\r\n"));
    }

    #[tokio::test]
    async fn playable_stream_is_returned_unchanged_without_downloading_audio() {
        let (stream, server) = fixture("206 Partial Content").await;
        let url = stream.url.clone();
        let headers = stream.http_headers.clone();
        let validated = tokio::time::timeout(Duration::from_secs(2), validate_stream(stream))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(validated.url, url);
        assert_eq!(validated.http_headers, headers);
        tokio::time::timeout(Duration::from_secs(2), server)
            .await
            .unwrap()
            .unwrap();
    }

    #[tokio::test]
    async fn an_unreachable_cached_url_is_re_resolved_instead_of_reaching_the_player() {
        // Bind then drop: the port is closed, so the probe must fail fast rather than pass.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let stream = MusicStream {
            url: format!("http://{address}/audio"),
            mime_type: "audio/webm".into(),
            bitrate: 0,
            http_headers: Default::default(),
        };
        assert_eq!(probe_stream(&stream).await, StreamHealth::Expired);
    }

    #[tokio::test]
    async fn failed_http_responses_are_not_accepted_as_fresh_streams() {
        for status in [
            "204 No Content",
            "401 Unauthorized",
            "404 Not Found",
            "410 Gone",
            "429 Too Many Requests",
            "503 Service Unavailable",
        ] {
            let (stream, server) = fixture(status).await;
            assert!(validate_stream(stream).await.is_err());
            tokio::time::timeout(Duration::from_secs(2), server)
                .await
                .unwrap()
                .unwrap();
        }
    }

    #[tokio::test]
    async fn video_validation_requires_both_split_streams_to_be_playable() {
        let (video, video_server) = fixture("206 Partial Content").await;
        let (audio, audio_server) = fixture("403 Forbidden").await;
        let stream = MusicVideoStream {
            url: video.url,
            audio_url: Some(audio.url),
            http_headers: video.http_headers,
            available_heights: vec![1080],
        };
        let error = validate_video_stream(stream).await.err().expect("rejected stream");
        assert!(error.contains("HTTP 403"));
        for server in [video_server, audio_server] {
            let request = server.await.unwrap().to_ascii_lowercase();
            assert!(request.contains("range: bytes=0-"));
        }
    }

    #[tokio::test]
    async fn video_validation_accepts_a_playable_split_pair() {
        let (video, video_server) = fixture("206 Partial Content").await;
        let (audio, audio_server) = fixture("206 Partial Content").await;
        let stream = MusicVideoStream {
            url: video.url,
            audio_url: Some(audio.url),
            http_headers: video.http_headers,
            available_heights: vec![1080],
        };
        assert!(validate_video_stream(stream).await.is_ok());
        video_server.await.unwrap();
        audio_server.await.unwrap();
    }

}
