use std::sync::OnceLock;

use regex::Regex;

const REDACTED: &str = "[REDACTED]";
const RANGE_PREFIX: &str = "content-range: bytes ";

struct ScrubRules {
    network_url: Regex,
    request_target: Regex,
    private_header: Regex,
    curl_cookie: Regex,
    bearer: Regex,
    authorization: Regex,
    storage_key: Regex,
    key_value: Regex,
    email: Regex,
    user_folders: [Regex; 4],
    user_path: Regex,
    encoded_user_path: Regex,
    ip_addr: Regex,
    ipv6_candidate: Regex,
    ipv6_run: Regex,
    path_seg: Regex,
    base64_token: Regex,
    long_token: Regex,
}

/// Words after a space join the name only if `end` follows them, so `/Users/alex to docs/x` reads as one name.
fn user_folder(root: &str, end: &str) -> Regex {
    let part = r#"[^\\/\s"':;,=<>|()\[\]{}]+"#;
    let word = format!("{part}(?:'{part})*");
    Regex::new(&format!("(?i)({root}){word}(?: +{word}){{0,4}}({end})")).unwrap()
}

fn rules() -> &'static ScrubRules {
    static RULES: OnceLock<ScrubRules> = OnceLock::new();
    RULES.get_or_init(|| ScrubRules {
        network_url: Regex::new(r#"(?i)\b(?:https?|ftp|rtsp|rtmp|smb|wss?|tauri|asset)://[^\s\"'<>]+"#).unwrap(),
        request_target: Regex::new(
            r"(?i)\b(GET|POST|HEAD|PUT|PATCH|DELETE|OPTIONS)\s+\S+(\s+HTTP/\d(?:\.\d)?)",
        )
        .unwrap(),
        private_header: Regex::new(
            r"(?im)\b(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|api-key|location|referer|path)\s*:\s*[^\r\n]*",
        )
        .unwrap(),
        curl_cookie: Regex::new(r"(?im)\b(?:Added|Replaced) cookie[^\r\n]*").unwrap(),
        bearer: Regex::new(r"(?i)bearer\s+[A-Za-z0-9._~+/=\-]{8,}").unwrap(),
        authorization: Regex::new(
            r#"(?i)(authorization"?\s*[:=]\s*"?)(bearer\s+|basic\s+)?([^"'\s,;&}\)]+)"#,
        )
        .unwrap(),
        storage_key: Regex::new(
            r#"(?i)(harbor\.(?:theme-session|session\.token|auth(?:\.[A-Za-z0-9_.-]+)?))("?\s*[:=]\s*"?)([^"'\s,;&}\)]+)"#,
        )
        .unwrap(),
        key_value: Regex::new(
            r#"(?i)(auth[_-]?key|api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|client[_-]?secret|secret|token|password|passwd|pwd)("?\s*[:=]\s*"?)([^"'\s,;&}\)]+)"#,
        )
        .unwrap(),
        email: Regex::new(r"(?i)[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}").unwrap(),
        // `/Users/` also covers `C:/Users/`; Linux user names have no spaces, so `/home/` needs only `user_path`.
        user_folders: [
            user_folder(r"[A-Za-z]:\\+Users\\+", r"\\"),
            user_folder("/Users/+", "/"),
            user_folder(r#""(?:[A-Za-z]:[\\/]+Users[\\/]+|/Users/+)"#, "\""),
            user_folder(r"'(?:[A-Za-z]:[\\/]+Users[\\/]+|/Users/+)", "'"),
        ],
        user_path: Regex::new(r#"(?i)([A-Za-z]:[\\/]+Users[\\/]+|/Users/+|/home/+)([^\\/\s"']+)"#)
            .unwrap(),
        encoded_user_path: Regex::new(
            r#"(?i)([A-Za-z]%3A(?:%5C|%2F)+Users(?:%5C|%2F)+|%2FUsers%2F|%2Fhome%2F)([^\\/\s"']+)"#,
        )
        .unwrap(),
        ip_addr: Regex::new(r"\b(?:\d{1,3}\.){3}\d{1,3}\b").unwrap(),
        // Validate candidates with Ipv6Addr so timestamps and module paths survive.
        ipv6_candidate: Regex::new(r"[0-9A-Za-z_]*(?::[0-9A-Za-z_]*){2,8}(?:\.\d{1,3}){0,3}")
            .unwrap(),
        // Any run with 3+ colons; hide_ipv6 replaces only the parts that parse as an address.
        ipv6_run: Regex::new(r"[0-9A-Za-z_]*(?::[0-9A-Za-z_]*){3,}").unwrap(),
        path_seg: Regex::new(r"(/)([A-Za-z0-9_+=\-]{12,})").unwrap(),
        base64_token: Regex::new(r"[A-Za-z0-9+/]{32,}={0,2}").unwrap(),
        long_token: Regex::new(r"[A-Za-z0-9_\-]{20,}").unwrap(),
    })
}

/// Replaces each address in a colon run, so a label before it (`peer:2001:db8::1`) or a colon after it stays.
fn hide_ipv6(run: &str) -> String {
    let groups: Vec<&str> = run.split(':').collect();
    let mut out: Vec<&str> = Vec::new();
    let mut at = 0;
    while at < groups.len() {
        // An address splits into at most 9 groups; fewer than 4 could be a time or a module path.
        let longest = (groups.len() - at).min(9);
        let size = (4..=longest).rev().find(|size| {
            groups[at..at + size]
                .join(":")
                .parse::<std::net::Ipv6Addr>()
                .is_ok()
        });
        out.push(if size.is_some() { "<ip>" } else { groups[at] });
        at += size.unwrap_or(1);
    }
    out.join(":")
}

pub fn scrub(text: &str) -> String {
    let r = rules();
    // A playback URL's path can be the credential itself, even without a named token parameter.
    let urls =
        r.network_url
            .replace_all(text, |c: &regex::Captures| match url::Url::parse(&c[0]) {
                Ok(url) if url.host_str().is_some() => {
                    let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
                    format!(
                        "{}://{}{port}/{REDACTED}",
                        url.scheme(),
                        url.host_str().unwrap()
                    )
                }
                _ => REDACTED.to_string(),
            });
    let requests = r.request_target.replace_all(&urls, |c: &regex::Captures| {
        format!("{} {REDACTED}{}", &c[1], &c[2])
    });
    let headers = r
        .private_header
        .replace_all(&requests, |c: &regex::Captures| {
            let bearer = if c[0].to_ascii_lowercase().contains(": bearer ") {
                "Bearer "
            } else {
                ""
            };
            format!("{}: {bearer}{REDACTED}", &c[1])
        });
    let headers = r.curl_cookie.replace_all(&headers, "cookie [REDACTED]");
    let step1 = r
        .bearer
        .replace_all(&headers, |_: &regex::Captures| format!("Bearer {REDACTED}"));
    let step2 = r.authorization.replace_all(&step1, |c: &regex::Captures| {
        // The scheme group is optional; indexing it would panic when absent.
        format!(
            "{}{}{}",
            &c[1],
            c.get(2).map_or("", |m| m.as_str()),
            REDACTED
        )
    });
    let step3 = r.storage_key.replace_all(&step2, |c: &regex::Captures| {
        format!("{}{}{}", &c[1], &c[2], REDACTED)
    });
    let step4 = r.key_value.replace_all(&step3, |c: &regex::Captures| {
        format!("{}{}{}", &c[1], &c[2], REDACTED)
    });
    let mut step5 = r.email.replace_all(&step4, "<email>").into_owned();
    for folder in &r.user_folders {
        step5 = folder
            .replace_all(&step5, |c: &regex::Captures| {
                format!("{}<user>{}", &c[1], &c[2])
            })
            .into_owned();
    }
    let step6 = r
        .user_path
        .replace_all(&step5, |c: &regex::Captures| format!("{}<user>", &c[1]));
    let step6 = r
        .encoded_user_path
        .replace_all(&step6, |c: &regex::Captures| {
            // The folder name ends at the next encoded separator; the rest of the path stays.
            let name = &c[2];
            let lower = name.to_ascii_lowercase();
            let end = [lower.find("%2f"), lower.find("%5c")]
                .into_iter()
                .flatten()
                .min()
                .unwrap_or(name.len());
            format!("{}<user>{}", &c[1], &name[end..])
        });
    let step7 = r.ipv6_candidate.replace_all(&step6, |c: &regex::Captures| {
        let value = &c[0];
        if value.parse::<std::net::Ipv6Addr>().is_ok() {
            "<ip>".to_owned()
        } else {
            value.to_owned()
        }
    });
    let step7 = r.ip_addr.replace_all(&step7, "<ip>");
    let step7 = r
        .ipv6_run
        .replace_all(&step7, |c: &regex::Captures| hide_ipv6(&c[0]));
    let step8 = r.path_seg.replace_all(&step7, |c: &regex::Captures| {
        format!("{}{}", &c[1], REDACTED)
    });
    let step9 = r.base64_token.replace_all(&step8, REDACTED);
    r.long_token
        .replace_all(&step9, |c: &regex::Captures| {
            let value = c.get(0).unwrap();
            // Large byte ranges can resemble tokens; retain only this HTTP field, comparing just the bytes before the match.
            let before = &step9.as_bytes()[..value.start()];
            let is_range = before.len() >= RANGE_PREFIX.len()
                && before[before.len() - RANGE_PREFIX.len()..]
                    .eq_ignore_ascii_case(RANGE_PREFIX.as_bytes())
                && value.as_str().split_once('-').is_some_and(|(start, end)| {
                    start.parse::<u64>().is_ok() && end.parse::<u64>().is_ok()
                });
            if is_range { value.as_str() } else { REDACTED }.to_owned()
        })
        .into_owned()
}

pub fn start_log(path: &std::path::Path) -> std::io::Result<std::sync::mpsc::SyncSender<String>> {
    use std::io::Write;

    // Only this worker writes the log; mpv's raw log-file output bypasses redaction.
    let mut file = std::fs::File::create(path)?;
    let (send, receive) = std::sync::mpsc::sync_channel::<String>(256);
    std::thread::Builder::new()
        .name("mpv-log".into())
        .spawn(move || {
            for message in receive {
                if writeln!(file, "{}", scrub(&message)).is_err() {
                    break;
                }
            }
        })?;
    Ok(send)
}

#[cfg(test)]
mod tests {
    use super::scrub;

    #[test]
    fn hides_torbox_and_other_provider_urls_without_changing_the_input() {
        for input in [
            "Opening https://cdn.torbox.app/download/short-key/file.mkv?token=other-key",
            "https://api.torbox.app/v1/api/torrents/requestdl?token=short&file_id=1",
            "https://user:pass@host.example:8443/d/short/file.mkv#secret",
            "https://real-debrid.example/d/short/file.mkv",
            "https://host.example/%73ecret/file.mkv?api_key=short",
        ] {
            let original = input.to_owned();
            let out = scrub(input);
            assert!(out.contains("[REDACTED]"));
            for secret in ["short", "other-key", "user:pass", "%73ecret", "file.mkv"] {
                assert!(!out.contains(secret), "{out}");
            }
            assert_eq!(input, original);
        }
    }

    #[test]
    fn hides_relative_http_targets_and_private_headers() {
        let out = scrub("GET /download/short?token=key HTTP/1.1\r\nAuthorization: Bearer tiny\r\nCookie: session=small; other=secret\r\nX-Api-Key: key\r\nHTTP/1.1 403 Forbidden");
        assert!(out.contains("GET [REDACTED] HTTP/1.1"));
        assert!(out.contains("HTTP/1.1 403 Forbidden"));
        for secret in ["short", "tiny", "small", "secret", ": key"] {
            assert!(!out.contains(secret), "{out}");
        }
    }

    #[test]
    fn scrubs_curl_trace_secrets_but_preserves_network_timing_and_ranges() {
        let input = "[wall_ms=1794176866229] [curl] trace: > GET /short/key HTTP/1.1\n\
                     [curl] trace: [HTTP/2] [1] [:path: /short/key]\n\
                     [curl] trace: < Location: /short/redirect\n\
                     [curl] trace: > Authorization: Bearer tiny\n\
                     [curl] trace: * Added cookie sid=\"small\" for domain example.test\n\
                     [curl] trace: < HTTP/2 206\n\
                     [curl] trace: > Range: bytes=5199796854-\n\
                     [curl] trace: < Content-Range: bytes 5199796854-21513062332/21513062333";
        let out = scrub(input);
        for secret in ["/short", "tiny", "small"] {
            assert!(!out.contains(secret), "{out}");
        }
        for diagnostic in [
            "wall_ms=1794176866229",
            "HTTP/2 206",
            "Range: bytes=5199796854-",
            "Content-Range: bytes 5199796854-21513062332/21513062333",
        ] {
            assert!(out.contains(diagnostic), "{out}");
        }
        assert_eq!(scrub(&out), out);
    }

    #[test]
    fn long_token_rule_work_grows_linearly() {
        let line = "{\"infoHash\":\"aaaaaaaaaaaaaaaaaaaa0123456789abcdef0123\",\"note\":\"x.\"}\n";
        // Best of three per size; 8x the input stays near 8x the time when linear, nears 64x when quadratic.
        let time_of = |input: &str| {
            (0..3)
                .map(|_| {
                    let started = std::time::Instant::now();
                    assert!(!scrub(input).contains("0123456789abcdef0123"));
                    started.elapsed().as_secs_f64()
                })
                .fold(f64::MAX, f64::min)
        };
        let small = time_of(&line.repeat(1000));
        let large = time_of(&line.repeat(8000));
        assert!(
            large / small.max(1e-4) < 24.0,
            "8x input took {:.1}x longer",
            large / small
        );
    }

    #[test]
    fn hides_ipv6_encoded_user_folders_and_socket_urls_like_the_frontend() {
        let cases: Vec<(String, String)> =
            serde_json::from_str(include_str!("../../tests/fixtures/diagnostic-ipv6.json"))
                .unwrap();
        for (input, expected) in cases {
            assert_eq!(scrub(&input), expected, "{input}");
        }
        for (input, expected) in [
            (
                "http://[fe80::1c2b:3cff:fe4d:5e6f]:8096/Videos/abc/stream",
                "http://[<ip>]:8096/[REDACTED]",
            ),
            (
                "tcp: Connection to tcp://[2001:db8:85a3::8a2e:370:7334]:8096 failed",
                "tcp: Connection to tcp://[<ip>]:8096 failed",
            ),
            (
                "connect to [fe80::1c2b:3cff:fe4d:5e6f]:8080 failed",
                "connect to [<ip>]:8080 failed",
            ),
            (
                "peer 2001:db8:85a3::8a2e:370:7334 refused",
                "peer <ip> refused",
            ),
            (
                "asset://localhost/%2FUsers%2Falex%2FMovies%2Ffam.mkv",
                "asset://localhost/[REDACTED]",
            ),
            (
                "C%3A%5CUsers%5Calex%5CVideos%5Cx.mkv",
                "C%3A%5CUsers%5C<user>%5CVideos%5Cx.mkv",
            ),
            (
                "open %2Fhome%2Falex%2FMusic failed",
                "open %2Fhome%2F<user>%2FMusic failed",
            ),
            (
                "ws://192.168.1.5:9000/socket?token=abc",
                "ws://<ip>:9000/[REDACTED]",
            ),
        ] {
            assert_eq!(scrub(input), expected, "{input}");
        }
        for kept in [
            "[12:34:56] [harbor::cast] renderer ready",
            "harbor::player::start",
            "dropped frames: 3",
        ] {
            assert_eq!(scrub(kept), kept);
        }
    }

    #[test]
    fn finds_every_ipv6_form_and_user_folders_with_spaces_like_the_frontend() {
        for (input, expected) in [
            (
                "http://[::ffff:192.0.2.128]:8080/api",
                "http://[<ip>]:8080/[REDACTED]",
            ),
            (
                "connect to [::ffff:c000:280]:8080 failed",
                "connect to [<ip>]:8080 failed",
            ),
            ("peer 2001:db8:: refused", "peer <ip> refused"),
            ("peer ::1:2:3:4 refused", "peer <ip> refused"),
            (
                "peer:2001:db8:85a3::8a2e:370:7334 refused",
                "peer:<ip> refused",
            ),
            ("connect 2001:db8::1: refused", "connect <ip>: refused"),
            ("peer 2001:db8:1:2:3:4:5:6 refused", "peer <ip> refused"),
            ("peer ::2:3:4:5:6:7:8 refused", "peer <ip> refused"),
            ("peer 2001:db8::1:2:3:4:5:6 refused", "peer <ip>:6 refused"),
        ] {
            assert_eq!(scrub(input), expected, "{input}");
        }
        for (input, expected) in [
            (
                r"open C:\Users\John Doe\AppData\x.log",
                r"open C:\Users\<user>\AppData\x.log",
            ),
            (
                "open /Users/Mary Ann Smith/Movies/a.mkv",
                "open /Users/<user>/Movies/a.mkv",
            ),
            (
                r"copy C:\Users\alex to D:\backup",
                r"copy C:\Users\<user> to D:\backup",
            ),
            (
                "from /home/alex and /home/sam",
                "from /home/<user> and /home/<user>",
            ),
            (
                r"open c:\users\Ana Maria de Souza\x.log",
                r"open c:\users\<user>\x.log",
            ),
            (
                r"open C:\Users\John  Doe\x.log",
                r"open C:\Users\<user>\x.log",
            ),
            (
                r#"open "C:\Users\John Doe" failed"#,
                r#"open "C:\Users\<user>" failed"#,
            ),
            (
                r"open 'C:\Users\John Doe' failed",
                r"open 'C:\Users\<user>' failed",
            ),
            (
                r#"user=/home/alex status="ok""#,
                r#"user=/home/<user> status="ok""#,
            ),
            (
                r#"{"msg":"open /home/alex failed"}"#,
                r#"{"msg":"open /home/<user> failed"}"#,
            ),
            (
                "path=/home/alex, other=/home/bob",
                "path=/home/<user> other=/home/<user>",
            ),
            (
                "path=/home/alex; other=/home/bob",
                "path=/home/<user> other=/home/<user>",
            ),
            (
                "read /home/alex: Input/output error",
                "read /home/<user> Input/output error",
            ),
            (
                "read /home/alex, see docs/x",
                "read /home/<user> see docs/x",
            ),
            ("[/home/alex] loading a/b", "[/home/<user> loading a/b"),
            (
                r"open C:\Users\Pat O'Brien\x.log",
                r"open C:\Users\<user>\x.log",
            ),
            (
                r"open C:\Users\O'Brien\x.log",
                r"open C:\Users\<user>\x.log",
            ),
            (
                r"open C:\Users\One Two Three Four Five\x.log",
                r"open C:\Users\<user>\x.log",
            ),
            (
                r#"dir=C:\Users\alex mode="rw""#,
                r#"dir=C:\Users\<user> mode="rw""#,
            ),
            (
                "dir=/Users/alex other=/Users/sam",
                "dir=/Users/<user> other=/Users/<user>",
            ),
            (
                r"copy C:\Users\alex from docs/x",
                r"copy C:\Users\<user> from docs/x",
            ),
            (
                "read /home/alex Input/output error",
                "read /home/<user> Input/output error",
            ),
            (
                "read /Users/alex: Input/output error",
                "read /Users/<user> Input/output error",
            ),
            ("[/Users/alex] loading a/b", "[/Users/<user> loading a/b"),
            (
                "read /Users/alex, see docs/x",
                "read /Users/<user> see docs/x",
            ),
            (
                "read /Users/alex; see docs/x",
                "read /Users/<user> see docs/x",
            ),
            (
                "read /Users/alex| see docs/x",
                "read /Users/<user> see docs/x",
            ),
            (
                r#"open "C:\Users\Pat O'Brien failed"#,
                r#"open "C:\Users\<user> O'Brien failed"#,
            ),
            (
                r#"open "C:\Users\Pat O'Brien" failed"#,
                r#"open "C:\Users\<user>" failed"#,
            ),
            (
                r#"open "/Users/Mary Ann" failed"#,
                r#"open "/Users/<user>" failed"#,
            ),
            (
                "open '/Users//Mary Ann' failed",
                "open '/Users//<user>' failed",
            ),
            ("open /Users//Mary Ann/x.log", "open /Users//<user>/x.log"),
            ("open /Users//alex failed", "open /Users//<user> failed"),
            ("open /home//alex failed", "open /home//<user> failed"),
            ("'/Users/alex' to 'docs/x'", "'/Users/<user>' to 'docs/x'"),
            ("'/Users/alex' to docs/x", "'/Users/<user>' to docs/x"),
        ] {
            assert_eq!(scrub(input), expected, "{input}");
            assert_eq!(scrub(expected), expected, "{expected}");
        }
        for kept in [
            "harbor::add:12:5 and std::fmt::Debug",
            "cast::add::12 done",
            "abc::def::add done",
            "mac aa:bb:cc:dd:ee:ff",
            "took 1:02:03:04",
            "span ab:cd::12345 done",
        ] {
            assert_eq!(scrub(kept), kept);
        }
    }

    #[test]
    fn redacts_authorization_headers_without_a_scheme() {
        for (input, secret) in [
            ("Authorization: Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"),
            (
                "Authorization: Digest username=\"u\", response=\"digest-secret\"",
                "digest-secret",
            ),
            ("Authorization:Bearer tight-secret", "tight-secret"),
            ("authorization=bare-secret", "bare-secret"),
            (r#"{"authorization":"json-secret"}"#, "json-secret"),
            ("Proxy-Authorization: Basic proxy-secret", "proxy-secret"),
        ] {
            let out = scrub(input);
            assert!(out.contains("[REDACTED]"), "{input} -> {out}");
            assert!(!out.contains(secret), "{input} -> {out}");
        }
    }

    #[test]
    fn preserves_playback_diagnostics_and_scrubs_legacy_log_exports() {
        assert_eq!(
            scrub("[vo/gpu] Vulkan initialized; dropped frames: 3"),
            "[vo/gpu] Vulkan initialized; dropped frames: 3"
        );
        let out = scrub("[ffmpeg] https://cdn.torbox.app/tiny/file: HTTP error 403");
        assert!(out.contains("cdn.torbox.app"));
        assert!(out.contains("HTTP error 403"));
        assert!(!out.contains("tiny"));
        assert_eq!(scrub(&out), out);
    }

    #[test]
    fn log_worker_replaces_old_raw_logs_and_writes_only_scrubbed_messages() {
        let path = std::env::temp_dir().join(format!(
            "harbor-log-privacy-{}-{}.log",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::write(&path, "old-api-key").unwrap();
        let send = super::start_log(&path).unwrap();
        send.send("[ffmpeg] https://cdn.torbox.app/private-api-key/movie.mkv".into())
            .unwrap();
        send.send("HTTP error 403".into()).unwrap();
        drop(send);
        let mut output = String::new();
        for _ in 0..100 {
            output = std::fs::read_to_string(&path).unwrap();
            if output.contains("HTTP error 403") {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert!(output.contains("HTTP error 403"));
        assert!(output.contains("[REDACTED]"));
        assert!(!output.contains("private-api-key"));
        assert!(!output.contains("old-api-key"));
        std::fs::remove_file(path).unwrap();
    }
}
