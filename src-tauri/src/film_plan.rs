//! Windows-only ChatGPT plan connection. Tokens never cross the WebView bridge.
use crate::aiostreams::stored::crypt;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    time::timeout,
};
use uuid::Uuid;

const RESOURCE: &str = "https://api.openai.com/v1";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const NEW: &str = "dynamic_agent_client";
type R<T> = Result<T, &'static str>;
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Default, Serialize, Deserialize)]
struct Session {
    host: String,
    client: String,
    sub: String,
    email: String,
    id: String,
    access: String,
    refresh: String,
    expires: u64,
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn save(path: &Path, s: &Session) -> R<()> {
    let bytes =
        crypt(&serde_json::to_vec(s).map_err(|_| "storage")?, true).map_err(|_| "storage")?;
    let temp = path.with_extension(Uuid::new_v4().to_string());
    fs::write(&temp, bytes)
        .and_then(|_| fs::rename(&temp, path))
        .map_err(|_| "storage")
}
fn load(path: &Path) -> R<Session> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&crypt(&bytes, false).map_err(|_| "storage")?)
            .map_err(|_| "storage"),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Session {
            host: Uuid::new_v4().urn().to_string(),
            ..Default::default()
        }),
        _ => Err("storage"),
    }
}
fn field<'a>(v: &'a Value, key: &str) -> R<&'a str> {
    v[key].as_str().filter(|s| !s.is_empty()).ok_or("invalid")
}
async fn request(req: reqwest::RequestBuilder) -> R<reqwest::Response> {
    let r = req.send().await.map_err(|_| "network")?;
    match r.status().as_u16() {
        200..=299 => Ok(r),
        401 | 400 => Err("signin"),
        403 => Err("permission"),
        429 | 402 => Err("limit"),
        _ => Err("network"),
    }
}
async fn exchange(http: &Client, form: &[(&str, &str)]) -> R<Value> {
    request(http.post(TOKEN).form(form))
        .await?
        .json()
        .await
        .map_err(|_| "invalid")
}
fn install(s: &mut Session, t: &Value, initial: bool) -> R<()> {
    if initial || t.get("scope").is_some() {
        if !field(t, "scope")?
            .split_whitespace()
            .any(|p| p == "chatgpt.tokens.use.direct")
        {
            return Err("permission");
        }
    }
    s.access = field(t, "access_token")?.into();
    if initial || t.get("refresh_token").is_some() {
        s.refresh = field(t, "refresh_token")?.into();
    }
    s.expires = now() + t["expires_in"].as_u64().unwrap_or(300);
    Ok(())
}
async fn verify(http: &Client, id: &str, client: &str, nonce: &str) -> R<Value> {
    let header = decode_header(id).map_err(|_| "identity")?;
    let keys: JwkSet = request(http.get("https://auth.openai.com/.well-known/jwks.json"))
        .await?
        .json()
        .await
        .map_err(|_| "identity")?;
    let key = keys
        .find(&header.kid.ok_or("identity")?)
        .ok_or("identity")?;
    let mut checks = Validation::new(Algorithm::RS256);
    checks.set_audience(&[client]);
    checks.set_issuer(&["https://auth.openai.com"]);
    checks.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
    checks.leeway = 0;
    let claims = decode::<Value>(
        id,
        &DecodingKey::from_jwk(key).map_err(|_| "identity")?,
        &checks,
    )
    .map_err(|_| "identity")?
    .claims;
    if claims["nonce"] != nonce {
        return Err("identity");
    }
    Ok(claims)
}
fn callback(line: &str, state: &str, client: &str) -> Option<R<(String, String)>> {
    let target = line.strip_prefix("GET ")?.split_whitespace().next()?;
    if !target.starts_with("/auth/callback?") {
        return None;
    }
    let url = url::Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let get = |k: &str| {
        url.query_pairs()
            .find(|p| p.0 == k)
            .map(|p| p.1.into_owned())
            .filter(|v| !v.is_empty())
    };
    if get("state")? != state {
        return None;
    }
    if get("error").is_some() {
        return Some(Err("permission"));
    }
    let issued = get("client_id").unwrap_or_else(|| client.into());
    if issued.is_empty() || issued == NEW || (!client.is_empty() && client != issued) {
        return Some(Err("identity"));
    }
    Some(Ok((get("code")?, issued)))
}
async fn listen(listener: TcpListener, state: &str, client: &str) -> R<(String, String)> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(|_| "browser")?;
        let mut line = String::new();
        if !matches!(
            timeout(
                Duration::from_secs(2),
                BufReader::new((&mut stream).take(16384)).read_line(&mut line)
            )
            .await,
            Ok(Ok(_))
        ) {
            continue;
        }
        if let Some(result) = callback(&line, state, client) {
            let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nReturn to Harbor to check your connection. You can close this tab.").await;
            return result;
        }
    }
}
async fn login(http: &Client, path: &Path, s: &mut Session) -> R<()> {
    save(path, s)?;
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|_| "browser")?;
    let redirect = format!(
        "http://{}/auth/callback",
        listener.local_addr().map_err(|_| "browser")?
    );
    let state = Uuid::new_v4().to_string();
    let nonce = Uuid::new_v4().to_string();
    let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url =
        url::Url::parse("https://auth.openai.com/api/accounts/authorize").map_err(|_| "browser")?;
    url.query_pairs_mut().extend_pairs([
        ("response_type", "code"),
        ("redirect_uri", &redirect),
        ("resource", RESOURCE),
        (
            "scope",
            "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        ),
        ("ext_agent_host_id", &s.host),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge_method", "S256"),
        ("code_challenge", &challenge),
    ]);
    if s.client.is_empty() {
        url.query_pairs_mut()
            .append_pair("client_id", NEW)
            .append_pair("agent_name_hint", "Harbor");
    } else {
        url.query_pairs_mut().append_pair("client_id", &s.client);
        if !s.id.is_empty() {
            url.query_pairs_mut().append_pair("id_token_hint", &s.id);
        }
    }
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|_| "browser")?;
    let (code, issued) = timeout(
        Duration::from_secs(180),
        listen(listener, &state, &s.client),
    )
    .await
    .map_err(|_| "timeout")??;
    s.client = issued;
    save(path, s)?;
    let t = exchange(
        http,
        &[
            ("grant_type", "authorization_code"),
            ("client_id", &s.client),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &redirect),
            ("resource", RESOURCE),
        ],
    )
    .await?;
    let id = field(&t, "id_token")?;
    let claims = verify(http, id, &s.client, &nonce).await?;
    let sub = field(&claims, "sub")?;
    if !s.sub.is_empty() && s.sub != sub {
        return Err("identity");
    }
    s.sub = sub.into();
    s.email = claims["email"].as_str().unwrap_or("ChatGPT").into();
    s.id = id.into();
    install(s, &t, true)?;
    save(path, s)
}

#[derive(Default)]
struct FilmStream {
    pending: Vec<u8>,
    text: String,
}
impl FilmStream {
    fn push(&mut self, chunk: &[u8], mut preview: impl FnMut(&str)) -> R<bool> {
        // A network chunk can split a UTF-8 character or contain many SSE lines.
        self.pending.extend_from_slice(chunk);
        if self.pending.len() > 4_000_000 {
            return Err("invalid");
        }
        let mut offset = 0;
        while let Some(end) = self.pending[offset..].iter().position(|b| *b == b'\n') {
            let line = &self.pending[offset..offset + end];
            offset += end + 1;
            let Some(data) = line.strip_prefix(b"data:") else {
                continue;
            };
            let Ok(v) = serde_json::from_slice::<Value>(data) else {
                continue;
            };
            match v["type"].as_str() {
                Some("response.output_text.delta") => {
                    let delta = v["delta"].as_str().unwrap_or_default();
                    self.text.push_str(delta);
                    if self.text.len() > 64000 {
                        return Err("invalid");
                    }
                    if delta.contains('}') {
                        preview(&self.text)
                    }
                }
                Some("response.completed")
                    if v["response"]["status"] == "completed" && !self.text.trim().is_empty() =>
                {
                    return Ok(true)
                }
                Some("response.failed" | "response.incomplete" | "error") => {
                    return Err("incomplete")
                }
                _ => {}
            }
        }
        self.pending.drain(..offset);
        Ok(false)
    }
}
async fn models(http: &Client, s: &Session) -> R<String> {
    let catalog: Value = request(
        http.get(format!("{RESOURCE}/models"))
            .bearer_auth(&s.access),
    )
    .await?
    .json()
    .await
    .map_err(|_| "invalid")?;
    let models: Vec<_> = catalog["models"]
        .as_array()
        .ok_or("invalid")?
        .iter()
        .filter(|m| m["visibility"] == "list" && m["slug"].is_string())
        .map(|m| {
            let effort = m["supported_reasoning_levels"]
                .as_array()
                .and_then(|levels| {
                    ["none", "minimal", "low"].into_iter().find(|e| {
                        levels
                            .iter()
                            .any(|level| level["effort"].as_str() == Some(*e))
                    })
                });
            json!({"id":m["slug"],"name":m["display_name"],"effort":effort})
        })
        .collect();
    if models.is_empty() {
        return Err("permission");
    }
    Ok(json!(models).to_string())
}
async fn recommend(
    http: &Client,
    s: &Session,
    prompt: &str,
    model: &str,
    effort: Option<&str>,
    progress: Option<tauri::ipc::Channel<String>>,
) -> R<String> {
    let mut body = json!({"model":model,"input":[{"role":"user","content":prompt}],"store":false,"stream":true});
    if let Some(e @ ("none" | "minimal" | "low")) = effort {
        body["reasoning"] = json!({"effort":e})
    }
    let mut response = request(
        http.post(format!("{RESOURCE}/responses"))
            .bearer_auth(&s.access)
            .json(&body),
    )
    .await?;
    let mut stream = FilmStream::default();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if stream.push(&chunk, |text| {
            if let Some(channel) = &progress {
                let _ = channel.send(text.to_owned());
            }
        })? {
            return Ok(stream.text);
        }
    }
    if stream.push(b"\n", |_| {})? {
        Ok(stream.text)
    } else {
        Err("incomplete")
    }
}
#[tauri::command]
pub async fn film_plan(
    window: tauri::WebviewWindow,
    action: String,
    profile: String,
    prompt: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    progress: Option<tauri::ipc::JavaScriptChannelId>,
) -> R<String> {
    if window.label() != "main" || profile.is_empty() || profile.len() > 256 {
        return Err("window");
    }
    if action == "usage" {
        tauri_plugin_opener::open_url("https://chatgpt.com/settings/usage", None::<&str>)
            .map_err(|_| "browser")?;
        return Ok(String::new());
    }
    let _guard = LOCK.try_lock().map_err(|_| "busy")?;
    let root = window
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage")?
        .join("film-plan");
    fs::create_dir_all(&root).map_err(|_| "storage")?;
    let path = root.join(format!("{:x}.dpapi", Sha256::digest(profile.as_bytes())));
    let mut s = load(&path)?;
    static HTTP: std::sync::OnceLock<R<Client>> = std::sync::OnceLock::new();
    let http = HTTP
        .get_or_init(|| {
            Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(10))
                .timeout(Duration::from_secs(60))
                .build()
                .map_err(|_| "network")
        })
        .clone()?;
    match action.as_str() {
        "status" => {}
        "login" => login(&http, &path, &mut s).await?,
        "logout" => {
            let refresh = std::mem::take(&mut s.refresh);
            s.id.clear();
            s.access.clear();
            s.email.clear();
            s.expires = 0;
            save(&path, &s)?;
            if !refresh.is_empty() {
                request(
                    http.post("https://auth.openai.com/api/accounts/oauth/revoke")
                        .form(&[
                            ("token", refresh.as_str()),
                            ("token_type_hint", "refresh_token"),
                            ("client_id", &s.client),
                        ]),
                )
                .await
                .map_err(|_| "revoke")?;
            }
        }
        "recommend" | "models" => {
            if s.refresh.is_empty() {
                return Err("signin");
            }
            if s.expires <= now() + 90 {
                let t = exchange(
                    &http,
                    &[
                        ("grant_type", "refresh_token"),
                        ("client_id", &s.client),
                        ("refresh_token", &s.refresh),
                        ("resource", RESOURCE),
                    ],
                )
                .await?;
                install(&mut s, &t, false)?;
                save(&path, &s)?;
            }
            if action == "models" {
                return models(&http, &s).await;
            }
            let prompt = prompt.filter(|p| p.len() < 20000).ok_or("invalid")?;
            let model = model
                .filter(|m| !m.is_empty() && m.len() < 150)
                .ok_or("invalid")?;
            let channel = progress.map(|id| id.channel_on(window.as_ref().clone()));
            return recommend(&http, &s, &prompt, &model, effort.as_deref(), channel).await;
        }
        _ => return Err("invalid"),
    }
    Ok(s.email)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn binds_callback() {
        let line = "GET /auth/callback?state=abc&code=one&client_id=test HTTP/1.1";
        assert!(callback(line, "wrong", "").is_none());
        assert_eq!(callback(line, "abc", "other"), Some(Err("identity")));
        assert_eq!(
            callback(line, "abc", ""),
            Some(Ok(("one".into(), "test".into())))
        );
    }
    #[test]
    fn streams_split_events() {
        let mut stream = FilmStream::default();
        let first = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Café}\"}\r\n";
        let mut previews = vec![];
        for byte in first.as_bytes() {
            assert!(!stream
                .push(&[*byte], |p| previews.push(p.to_string()))
                .unwrap());
        }
        assert_eq!(previews, vec!["Café}"]);
        assert!(stream.push(b"data: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\"}}\n",|_|{}).unwrap());
        assert!(FilmStream::default()
            .push(b"data: {\"type\":\"response.failed\"}\n", |_| {})
            .is_err());
    }
}
