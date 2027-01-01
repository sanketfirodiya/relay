use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

#[derive(Clone, Deserialize, Eq, Hash, PartialEq)]
pub struct CookieScope {
    pub user_id: String,
    pub workspace_id: String,
    pub environment_id: Option<String>,
}

#[derive(Default)]
pub struct CookieJars(Mutex<HashMap<CookieScope, Arc<CookieStoreMutex>>>);

impl CookieJars {
    pub fn jar(&self, scope: &CookieScope) -> Result<Arc<CookieStoreMutex>, String> {
        if scope.user_id.is_empty() || scope.workspace_id.is_empty() {
            return Err("A signed-in workspace is required for cookies".into());
        }
        let mut jars = self.0.lock().map_err(|_| "Cookie storage is unavailable")?;
        Ok(jars
            .entry(scope.clone())
            .or_insert_with(|| Arc::new(CookieStoreMutex::new(CookieStore::default())))
            .clone())
    }

    pub fn clear(&self, scope: &CookieScope) -> Result<(), String> {
        // Detach the jar so an older in-flight response cannot repopulate it.
        self.0
            .lock()
            .map_err(|_| "Cookie storage is unavailable")?
            .remove(scope);
        Ok(())
    }

    pub fn clear_all(&self) -> Result<(), String> {
        self.0
            .lock()
            .map_err(|_| "Cookie storage is unavailable")?
            .clear();
        Ok(())
    }
}

#[derive(Serialize)]
pub struct StoredCookie {
    name: String,
    value: String,
    domain: String,
    path: String,
    secure: bool,
    http_only: bool,
    host_only: bool,
    expires: Option<i64>,
}

pub fn list(jars: &CookieJars, scope: &CookieScope) -> Result<Vec<StoredCookie>, String> {
    let jar = jars.jar(scope)?;
    let store = jar.lock().map_err(|_| "Cookie storage is unavailable")?;
    let mut result = Vec::new();
    for cookie in store.iter_unexpired() {
        use cookie_store::CookieDomain;
        let (domain, host_only) = match &cookie.domain {
            CookieDomain::HostOnly(domain) => (domain.clone(), true),
            CookieDomain::Suffix(domain) => (domain.clone(), false),
            _ => continue,
        };
        let expires = match &cookie.expires {
            cookie_store::CookieExpiration::AtUtc(time) => Some(time.unix_timestamp()),
            _ => None,
        };
        result.push(StoredCookie {
            name: cookie.name().into(),
            value: cookie.value().into(),
            domain,
            path: cookie.path.to_string(),
            secure: cookie.secure().unwrap_or(false),
            http_only: cookie.http_only().unwrap_or(false),
            host_only,
            expires,
        });
    }
    result.sort_by(|a, b| (&a.domain, &a.path, &a.name).cmp(&(&b.domain, &b.path, &b.name)));
    Ok(result)
}

pub fn remove(
    jars: &CookieJars,
    scope: &CookieScope,
    domain: &str,
    path: &str,
    name: &str,
) -> Result<(), String> {
    let jar = jars.jar(scope)?;
    jar.lock()
        .map_err(|_| "Cookie storage is unavailable")?
        .remove(domain, path, name);
    Ok(())
}
