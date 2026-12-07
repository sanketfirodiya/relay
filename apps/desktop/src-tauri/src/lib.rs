//! Native HTTP sender. Requests go out from Rust (not the webview), so there are
//! no CORS restrictions and localhost / self-signed dev servers just work.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

#[derive(Deserialize)]
pub struct HttpRequest {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
    timeout_ms: Option<u64>,
    #[serde(default)]
    insecure: bool,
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
async fn send_http(req: HttpRequest) -> Result<HttpResponse, String> {
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(req.insecure)
        .timeout(Duration::from_millis(req.timeout_ms.unwrap_or(30_000)))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| e.to_string())?;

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
        .map(|(k, v)| (k.to_string(), String::from_utf8_lossy(v.as_bytes()).into_owned()))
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
        .invoke_handler(tauri::generate_handler![send_http])
        .run(tauri::generate_context!())
        .expect("error while running Relay");
}
