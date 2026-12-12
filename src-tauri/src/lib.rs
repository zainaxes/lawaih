use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use souvlaki::{
    MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig,
};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

struct AppMediaState {
    controls: Mutex<Option<MediaControls>>,
    is_playing: AtomicBool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaCommandPayload {
    command: String,
    position_sec: Option<f64>,
}

fn emit_media_command(app: &AppHandle, command: &str, position_sec: Option<f64>) {
    let _ = app.emit(
        "lawaih://media-command",
        MediaCommandPayload {
            command: command.to_string(),
            position_sec,
        },
    );
}

#[tauri::command]
fn update_media_metadata(
    state: State<AppMediaState>,
    title: String,
    artist: String,
    album: String,
    cover_url: String,
    duration_sec: u64,
) {
    if let Ok(mut guard) = state.controls.lock() {
        if let Some(controls) = guard.as_mut() {
            let cover = if cover_url.trim().is_empty() {
                None
            } else {
                Some(cover_url.as_str())
            };
            let _ = controls.set_metadata(MediaMetadata {
                title: Some(title.as_str()),
                artist: Some(artist.as_str()),
                album: Some(album.as_str()),
                cover_url: cover,
                duration: if duration_sec > 0 {
                    Some(Duration::from_secs(duration_sec))
                } else {
                    None
                },
            });
        }
    }
}

#[tauri::command]
fn update_playback_state(
    state: State<AppMediaState>,
    is_playing: bool,
    position_sec: f64,
    _duration_sec: f64,
) {
    state.is_playing.store(is_playing, Ordering::Relaxed);
    if let Ok(mut guard) = state.controls.lock() {
        if let Some(controls) = guard.as_mut() {
            let progress = Some(MediaPosition(Duration::from_secs_f64(
                position_sec.max(0.0),
            )));
            let playback = if is_playing {
                MediaPlayback::Playing { progress }
            } else {
                MediaPlayback::Paused { progress }
            };
            let _ = controls.set_playback(playback);
        }
    }
}

fn setup_media_controls(app: &AppHandle) -> Option<MediaControls> {
    #[cfg(target_os = "windows")]
    let hwnd = {
        use raw_window_handle::{HasWindowHandle, RawWindowHandle};
        app.get_webview_window("main").and_then(|win| {
            let handle = win.window_handle().ok()?;
            match handle.as_raw() {
                RawWindowHandle::Win32(w) => Some(w.hwnd.get() as *mut std::ffi::c_void),
                _ => None,
            }
        })
    };

    #[cfg(not(target_os = "windows"))]
    let hwnd = None;

    let config = PlatformConfig {
        dbus_name: "com.zainaxes.lawaih",
        display_name: "Taffarus",
        hwnd,
    };

    let mut controls = MediaControls::new(config).ok()?;
    let handle = app.clone();
    let _ = controls.attach(move |event: MediaControlEvent| match event {
        MediaControlEvent::Play => emit_media_command(&handle, "play", None),
        MediaControlEvent::Pause => emit_media_command(&handle, "pause", None),
        MediaControlEvent::Toggle => {
            let playing = handle
                .state::<AppMediaState>()
                .is_playing
                .load(Ordering::Relaxed);
            emit_media_command(&handle, if playing { "pause" } else { "play" }, None);
        }
        MediaControlEvent::Next => emit_media_command(&handle, "next", None),
        MediaControlEvent::Previous => emit_media_command(&handle, "previous", None),
        MediaControlEvent::Stop => emit_media_command(&handle, "pause", None),
        MediaControlEvent::SetPosition(pos) => {
            emit_media_command(&handle, "seek", Some(pos.0.as_secs_f64()));
        }
        _ => {}
    });

    Some(controls)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .setup(|app| {
            #[cfg(desktop)]
            {
                let _ = app
                    .handle()
                    .plugin(tauri_plugin_updater::Builder::new().build());
            }

            let controls = setup_media_controls(app.handle());
            app.manage(AppMediaState {
                controls: Mutex::new(controls),
                is_playing: AtomicBool::new(false),
            });

            // Build system tray menu (Open / Play-Pause / Next / Quit)
            let open_i = MenuItem::with_id(app, "open", "Open Taffarus", true, None::<&str>)?;
            let toggle_i =
                MenuItem::with_id(app, "toggle", "Play / Pause", true, None::<&str>)?;
            let next_i = MenuItem::with_id(app, "next", "Next Track", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Taffarus", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_i, &toggle_i, &next_i, &quit_i])?;

            if let Ok(icon_bytes) = std::fs::read("icons/tray.png")
                .or_else(|_| std::fs::read("icons/32x32.png"))
                .or_else(|_| Ok::<Vec<u8>, std::io::Error>(include_bytes!("../icons/tray.png").to_vec()))
            {
                if let Ok(tray_img) = tauri::image::Image::from_bytes(&icon_bytes) {
                    let _ = TrayIconBuilder::with_id("lawaih-tray")
                        .icon(tray_img)
                        .tooltip("Taffarus")
                        .menu(&menu)
                        .show_menu_on_left_click(false)
                        .on_menu_event(|app, event| match event.id.as_ref() {
                            "open" => {
                                if let Some(win) = app.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                            "toggle" => {
                                let playing = app
                                    .state::<AppMediaState>()
                                    .is_playing
                                    .load(Ordering::Relaxed);
                                emit_media_command(
                                    app,
                                    if playing { "pause" } else { "play" },
                                    None,
                                );
                            }
                            "next" => emit_media_command(app, "next", None),
                            "quit" => app.exit(0),
                            _ => {}
                        })
                        .on_tray_icon_event(|tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            } = event
                            {
                                let app = tray.app_handle();
                                if let Some(win) = app.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                        })
                        .build(app);
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let is_playing = window
                    .app_handle()
                    .state::<AppMediaState>()
                    .is_playing
                    .load(Ordering::Relaxed);
                if is_playing {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            update_media_metadata,
            update_playback_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running Taffarus desktop application");
}
