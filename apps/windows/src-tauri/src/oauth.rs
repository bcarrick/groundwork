// Google sign-in for the desktop app (OAuth for installed apps, RFC 8252). Google blocks its sign-in page inside
// embedded browsers, so it opens in the default browser instead, which then redirects to a one-time listener on a
// free loopback port here. The app checks `state` and exchanges the code (src/cloud/desktopSignIn.ts).
use serde::Serialize;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// The port of the sign-in waiting for its redirect, so it can be cancelled.
static ACTIVE_PORT: Mutex<Option<u16>> = Mutex::new(None);

#[derive(Serialize)]
pub struct OAuthRedirect {
    redirect_uri: String,
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

const PAGE_DONE: &str = "<!doctype html><meta charset=\"utf-8\"><title>Landscape Logics</title>\
<body style=\"font-family:system-ui,sans-serif;text-align:center;padding:4em;color:#1f2a1f\">\
<h2>Back to Landscape Logics</h2><p>You can close this tab and return to the app.</p></body>";

/// Opens Google's sign-in page in the default browser and waits for its redirect. `auth_url` contains
/// `{redirect_uri}`, which is replaced with this listener's address.
#[tauri::command]
pub async fn oauth_loopback(auth_url: String, timeout_secs: Option<u64>) -> Result<OAuthRedirect, String> {
    tauri::async_runtime::spawn_blocking(move || run(auth_url, timeout_secs.unwrap_or(300)))
        .await
        .map_err(|e| format!("Sign-in failed: {e}"))?
}

/// Ends a sign-in that is waiting for the browser (the user pressed Cancel in the app).
#[tauri::command]
pub fn cancel_oauth_loopback() {
    let port = ACTIVE_PORT.lock().ok().and_then(|g| *g);
    if let Some(port) = port {
        if let Ok(mut s) = TcpStream::connect(("127.0.0.1", port)) {
            let _ = s.write_all(b"GET /?error=cancelled HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
        }
    }
}

fn run(auth_url: String, timeout_secs: u64) -> Result<OAuthRedirect, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Couldn't start sign-in: {e}"))?;
    let port = listener.local_addr().map_err(|e| format!("Couldn't start sign-in: {e}"))?.port();
    listener.set_nonblocking(true).map_err(|e| format!("Couldn't start sign-in: {e}"))?;
    let redirect_uri = format!("http://127.0.0.1:{port}");
    if let Ok(mut g) = ACTIVE_PORT.lock() {
        *g = Some(port);
    }
    let result = wait_for_redirect(&listener, &auth_url, &redirect_uri, timeout_secs);
    if let Ok(mut g) = ACTIVE_PORT.lock() {
        *g = None;
    }
    result
}

fn wait_for_redirect(listener: &TcpListener, auth_url: &str, redirect_uri: &str, timeout_secs: u64) -> Result<OAuthRedirect, String> {
    open_url(&auth_url.replace("{redirect_uri}", &percent_encode(redirect_uri)))?;
    let deadline = Instant::now() + Duration::from_secs(timeout_secs.clamp(30, 1800));
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let target = match read_request_target(&mut stream) {
                    Some(t) => t,
                    None => continue,
                };
                let query = target.split_once('?').map(|(_, q)| q).unwrap_or("");
                let mut out = OAuthRedirect { redirect_uri: redirect_uri.to_string(), code: None, state: None, error: None };
                for pair in query.split('&') {
                    let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
                    let value = percent_decode(value);
                    match key {
                        "code" => out.code = Some(value),
                        "state" => out.state = Some(value),
                        "error" => out.error = Some(value),
                        _ => {}
                    }
                }
                if out.code.is_none() && out.error.is_none() {
                    // Something else (such as the browser asking for /favicon.ico): keep waiting.
                    respond(&mut stream, "404 Not Found", "");
                    continue;
                }
                respond(&mut stream, "200 OK", PAGE_DONE);
                return Ok(out);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(format!("Sign-in failed: {e}")),
        }
    }
    Err("Sign-in timed out. Try again.".to_string())
}

/// The target of an HTTP GET request ("/?code=..."), or None for anything else.
fn read_request_target(stream: &mut TcpStream) -> Option<String> {
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut buf = [0u8; 8192];
    let mut len = 0;
    while len < buf.len() {
        let n = stream.read(&mut buf[len..]).ok()?;
        if n == 0 {
            break;
        }
        len += n;
        if buf[..len].windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let text = String::from_utf8_lossy(&buf[..len]);
    let line = text.lines().next()?;
    let mut parts = line.split_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    Some(parts.next()?.to_string())
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

/// Opens a URL in the default browser without a shell, so `&` in the query isn't treated as a command separator.
fn open_url(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let spawned = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(target_os = "macos")]
    let spawned = std::process::Command::new("open").arg(url).spawn();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let spawned = std::process::Command::new("xdg-open").arg(url).spawn();
    spawned.map(|_| ()).map_err(|e| format!("Couldn't open the browser: {e}"))
}

fn percent_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn hex_value(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => match (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                (Some(hi), Some(lo)) => {
                    out.push(hi * 16 + lo);
                    i += 3;
                }
                _ => {
                    out.push(b'%');
                    i += 1;
                }
            },
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}
