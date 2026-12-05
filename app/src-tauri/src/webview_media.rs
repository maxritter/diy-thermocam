//! The webcam picture on Live needs the webview's camera. WebKitGTK (Linux) ships with media
//! streams off and refuses every camera request the app does not answer, so on Linux Studio
//! turns media streams on and lets its own page open the camera, and nothing else. macOS and
//! Windows ask the person themselves and keep their own answer.

#[cfg(any(target_os = "linux", test))]
use tauri::{
    webview::{PermissionKind, PermissionResponse},
    Url,
};

/// Adds the webview camera handling for this platform to the app.
#[cfg(target_os = "linux")]
pub fn install(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    use tauri::Manager;
    let media_stream: tauri::plugin::TauriPlugin<tauri::Wry> =
        tauri::plugin::Builder::new("webview-media")
            .on_webview_ready(|webview: tauri::Webview<tauri::Wry>| {
                let _ = webview.with_webview(|w| {
                    use webkit2gtk::{SettingsExt, WebViewExt};
                    if let Some(settings) = w.inner().settings() {
                        settings.set_enable_media_stream(true);
                    }
                });
            })
            .build();
    builder
        .plugin(media_stream)
        .on_permission_request(|webview, kind| {
            let page = webview.url().ok();
            let dev_url = webview.config().build.dev_url.clone();
            camera_permission(kind, page.as_ref(), dev_url.as_ref())
        })
}

/// Adds the webview camera handling for this platform to the app.
#[cfg(not(target_os = "linux"))]
pub fn install(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
}

/// Studio's own page may open the camera; every other request keeps the webview's own answer.
#[cfg(any(target_os = "linux", test))]
fn camera_permission(
    kind: PermissionKind,
    page: Option<&Url>,
    dev_url: Option<&Url>,
) -> PermissionResponse {
    if kind == PermissionKind::Camera && page.is_some_and(|p| is_own_page(p, dev_url)) {
        PermissionResponse::Allow
    } else {
        PermissionResponse::Default
    }
}

/// Studio's bundled page (`tauri://localhost`) or, in development, the dev server's page.
#[cfg(any(target_os = "linux", test))]
fn is_own_page(page: &Url, dev_url: Option<&Url>) -> bool {
    (page.scheme() == "tauri" && page.host_str() == Some("localhost"))
        || dev_url.is_some_and(|d| d.origin() == page.origin())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn studio_page_may_open_the_camera() {
        let page = url("tauri://localhost/index.html");
        assert_eq!(
            camera_permission(PermissionKind::Camera, Some(&page), None),
            PermissionResponse::Allow
        );
        let dev = url("http://localhost:1420/");
        let dev_page = url("http://localhost:1420/live");
        assert_eq!(
            camera_permission(PermissionKind::Camera, Some(&dev_page), Some(&dev)),
            PermissionResponse::Allow
        );
    }

    #[test]
    fn other_pages_and_other_permissions_keep_the_default() {
        let page = url("tauri://localhost/");
        for kind in [
            PermissionKind::Microphone,
            PermissionKind::DisplayCapture,
            PermissionKind::Geolocation,
            PermissionKind::Notifications,
        ] {
            assert_eq!(
                camera_permission(kind, Some(&page), None),
                PermissionResponse::Default
            );
        }
        let dev = url("http://localhost:1420/");
        for other in [
            "https://www.diy-thermocam.net/",
            "http://localhost:8080/",
            "tauri://example.com/",
        ] {
            assert_eq!(
                camera_permission(PermissionKind::Camera, Some(&url(other)), Some(&dev)),
                PermissionResponse::Default,
                "{other}"
            );
        }
        assert_eq!(
            camera_permission(PermissionKind::Camera, None, Some(&dev)),
            PermissionResponse::Default
        );
    }
}
