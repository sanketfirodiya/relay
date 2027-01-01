//! Native HTTP sender. Requests go out from Rust (not the webview), so there are
//! no CORS restrictions and localhost / self-signed dev servers just work.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
mod cookies;
use cookies::{CookieJars, CookieScope, StoredCookie};
#[cfg(test)]
mod tests;

#[derive(Deserialize)]
pub struct HttpRequest {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
    timeout_ms: Option<u64>,
    #[serde(default)]
    insecure: bool,
    cookie_scope: Option<CookieScope>,
}

#[derive(Serialize)]
pub struct HttpResponse {
    status: u16,
    status_text: String,
    headers: Vec<(String, String)>,
    body: String,
    is_binary: bool,
    size_bytes: usize,
    elapsed_ms: u128,
}

#[tauri::command]
async fn send_http(
    req: HttpRequest,
    jars: tauri::State<'_, CookieJars>,
) -> Result<HttpResponse, String> {
    execute_http(req, &jars).await
}

async fn execute_http(req: HttpRequest, jars: &CookieJars) -> Result<HttpResponse, String> {
    let mut client = reqwest::Client::builder()
        .danger_accept_invalid_certs(req.insecure)
        .timeout(Duration::from_millis(req.timeout_ms.unwrap_or(30_000)))
        .redirect(reqwest::redirect::Policy::limited(10));
    if let Some(scope) = &req.cookie_scope {
        client = client.cookie_provider(jars.jar(scope)?);
    }
    let client = client.build().map_err(|e| e.to_string())?;

    let method = reqwest::Method::from_bytes(req.method.to_uppercase().as_bytes())
        .map_err(|_| format!("Invalid HTTP method: {}", req.method))?;

    let mut builder = client.request(method, &req.url);
    for (k, v) in &req.headers {
        builder = builder.header(k, v);
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let started = Instant::now();
    let resp = builder.send().await.map_err(describe_error)?;
    let status = resp.status();
    let headers = resp
        .headers()
        .iter()
        .map(|(k, v)| {
            (
                k.to_string(),
                String::from_utf8_lossy(v.as_bytes()).into_owned(),
            )
        })
        .collect();
    let bytes = resp.bytes().await.map_err(describe_error)?;
    let elapsed_ms = started.elapsed().as_millis();

    let (body, is_binary) = match std::str::from_utf8(&bytes) {
        Ok(s) => (s.to_owned(), false),
        Err(_) => (format!("<{} bytes of binary data>", bytes.len()), true),
    };

    Ok(HttpResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers,
        body,
        is_binary,
        size_bytes: bytes.len(),
        elapsed_ms,
    })
}

#[tauri::command]
fn list_cookies(
    scope: CookieScope,
    jars: tauri::State<'_, CookieJars>,
) -> Result<Vec<StoredCookie>, String> {
    cookies::list(&jars, &scope)
}

#[tauri::command]
fn delete_cookie(
    scope: CookieScope,
    domain: String,
    path: String,
    name: String,
    jars: tauri::State<'_, CookieJars>,
) -> Result<(), String> {
    cookies::remove(&jars, &scope, &domain, &path, &name)
}

#[tauri::command]
fn clear_cookies(scope: CookieScope, jars: tauri::State<'_, CookieJars>) -> Result<(), String> {
    jars.clear(&scope)
}

#[tauri::command]
fn clear_cookie_jars(jars: tauri::State<'_, CookieJars>) -> Result<(), String> {
    jars.clear_all()
}

fn describe_error(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "Request timed out".into()
    } else if e.is_connect() {
        format!("Could not connect: {e}")
    } else {
        e.to_string()
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(CookieJars::default())
        .invoke_handler(tauri::generate_handler![
            send_http,
            list_cookies,
            delete_cookie,
            clear_cookies,
            clear_cookie_jars
        ])
        .run(tauri::generate_context!())
        .expect("error while running Relay");
}
