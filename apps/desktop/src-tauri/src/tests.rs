use super::*;
use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
};

fn scope() -> CookieScope {
    CookieScope {
        user_id: "user".into(),
        workspace_id: "workspace".into(),
        environment_id: Some("staging".into()),
    }
}

fn values(jars: &CookieJars, scope: &CookieScope, url: &str) -> Vec<(String, String)> {
    jars.jar(scope)
        .unwrap()
        .lock()
        .unwrap()
        .get_request_values(&url.parse().unwrap())
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect()
}

#[test]
fn matching_expiry_deletion_and_scope_isolation() {
    let jars = CookieJars::default();
    let s = scope();
    let url = "https://api.example.test/private/login".parse().unwrap();
    let jar = jars.jar(&s).unwrap();
    {
        let mut store = jar.lock().unwrap();
        store
            .parse("auth=first; Path=/private; Secure; HttpOnly", &url)
            .unwrap();
        store
            .parse("auth=rotated; Path=/private; Secure; HttpOnly", &url)
            .unwrap();
        store
            .parse("shared=yes; Domain=example.test; Path=/", &url)
            .unwrap();
        assert!(store
            .parse("bad=ignored; Domain=unrelated.test", &url)
            .is_err());
    }
    assert_eq!(
        values(&jars, &s, "https://api.example.test/private/me").len(),
        2
    );
    assert!(!values(&jars, &s, "http://api.example.test/private/me")
        .iter()
        .any(|(k, _)| k == "auth"));
    assert!(!values(&jars, &s, "https://api.example.test/public")
        .iter()
        .any(|(k, _)| k == "auth"));
    assert!(
        !values(&jars, &s, "https://sub.api.example.test/private/me")
            .iter()
            .any(|(k, _)| k == "auth")
    );
    assert!(values(&jars, &s, "https://unrelated.test/private/me").is_empty());
    let listed = cookies::list(&jars, &s).unwrap();
    let listed = serde_json::to_value(listed).unwrap();
    let auth = listed
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["name"] == "auth")
        .unwrap();
    assert_eq!(auth["value"], "rotated");
    assert_eq!(auth["host_only"], true);
    assert_eq!(auth["http_only"], true);
    assert_eq!(auth["expires"], serde_json::Value::Null);
    for other in [
        CookieScope {
            environment_id: None,
            ..s.clone()
        },
        CookieScope {
            environment_id: Some("production".into()),
            ..s.clone()
        },
        CookieScope {
            workspace_id: "other".into(),
            ..s.clone()
        },
        CookieScope {
            user_id: "other".into(),
            ..s.clone()
        },
    ] {
        assert!(cookies::list(&jars, &other).unwrap().is_empty());
    }
    cookies::remove(&jars, &s, "api.example.test", "/private", "auth").unwrap();
    assert_eq!(cookies::list(&jars, &s).unwrap().len(), 1);
    jar.lock()
        .unwrap()
        .parse("shared=gone; Domain=example.test; Path=/; Max-Age=0", &url)
        .unwrap();
    assert!(cookies::list(&jars, &s).unwrap().is_empty());
}

#[test]
fn clearing_detaches_in_flight_jars() {
    let jars = CookieJars::default();
    let s = scope();
    let old = jars.jar(&s).unwrap();
    jars.clear(&s).unwrap();
    old.lock()
        .unwrap()
        .parse(
            "late=response; Path=/",
            &"https://example.test".parse().unwrap(),
        )
        .unwrap();
    assert!(cookies::list(&jars, &s).unwrap().is_empty());
    let old = jars.jar(&s).unwrap();
    jars.clear_all().unwrap();
    old.lock()
        .unwrap()
        .parse(
            "late=response; Path=/",
            &"https://example.test".parse().unwrap(),
        )
        .unwrap();
    assert!(cookies::list(&jars, &s).unwrap().is_empty());
}

#[test]
fn native_transport_captures_reuses_rotates_and_overrides_cookies() {
    // A local fixture exercises real response headers, including redirects. No external API calls.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        for _ in 0..8 {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut bytes = Vec::new();
            let mut buffer = [0; 1024];
            while !bytes.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = socket.read(&mut buffer).unwrap();
                if n == 0 {
                    break;
                }
                bytes.extend_from_slice(&buffer[..n]);
            }
            let request = String::from_utf8(bytes).unwrap();
            let path = request.split_whitespace().nth(1).unwrap();
            let (status, headers) = match path {
                "/login" => ("200 OK", "Set-Cookie: auth=first; Path=/; HttpOnly\r\nSet-Cookie: preference=dark; Path=/\r\n"),
                "/rotate" => ("200 OK", "Set-Cookie: auth=second; Path=/; HttpOnly\r\n"),
                "/redirect" => ("302 Found", "Set-Cookie: auth=redirected; Path=/\r\nLocation: /me\r\n"),
                _ => ("200 OK", ""),
            };
            let cookie = request
                .lines()
                .find_map(|l| {
                    l.split_once(':')
                        .filter(|(k, _)| k.eq_ignore_ascii_case("cookie"))
                        .map(|(_, v)| v.trim())
                })
                .unwrap_or("");
            write!(socket, "HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{cookie}", cookie.len()).unwrap();
        }
    });
    tauri::async_runtime::block_on(async {
        let jars = CookieJars::default();
        let request = |path: &str, s, headers| HttpRequest {
            method: "GET".into(),
            url: format!("{base}{path}"),
            headers,
            body: None,
            timeout_ms: Some(5000),
            insecure: false,
            cookie_scope: s,
        };
        execute_http(request("/login", Some(scope()), vec![]), &jars)
            .await
            .unwrap();
        let me = execute_http(request("/me", Some(scope()), vec![]), &jars)
            .await
            .unwrap();
        assert!(me.body.contains("auth=first"));
        assert!(me.body.contains("preference=dark"));
        execute_http(request("/rotate", Some(scope()), vec![]), &jars)
            .await
            .unwrap();
        assert!(execute_http(request("/me", Some(scope()), vec![]), &jars)
            .await
            .unwrap()
            .body
            .contains("auth=second"));
        let manual = execute_http(
            request(
                "/me",
                Some(scope()),
                vec![("Cookie".into(), "auth=manual".into())],
            ),
            &jars,
        )
        .await
        .unwrap();
        assert_eq!(manual.body, "auth=manual");
        let isolated = CookieScope {
            environment_id: None,
            ..scope()
        };
        assert_eq!(
            execute_http(request("/me", Some(isolated), vec![]), &jars)
                .await
                .unwrap()
                .body,
            ""
        );
        assert!(
            execute_http(request("/redirect", Some(scope()), vec![]), &jars)
                .await
                .unwrap()
                .body
                .contains("auth=redirected")
        );
    });
    server.join().unwrap();
}
