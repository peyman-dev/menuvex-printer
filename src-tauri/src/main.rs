#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{
    sync::{Arc, atomic::Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{ Manager, Emitter, menu::{ Menu, MenuItem }, tray::TrayIconBuilder };
use tauri_plugin_autostart::ManagerExt;
use menuvex_hub::{
    state::{ self, State },
    config::{ Config, storage::Storage },
    security::Secret,
    printers::{ self, Connection, HardwareTransport, Printer },
    protocol,
    discovery::{self, CandidateSink, DeviceCandidate, DeviceTestResult, DiscoveryProgress, DiscoverySession, ProgressSink, RegisteredDevice},
    error::{ AgentError, Result },
};
#[tauri::command]
async fn local_command(
    state: tauri::State<'_, Arc<State>>,
    request: String
) -> Result<serde_json::Value> {
    let s = state.inner().clone();
    let req = protocol::parse(&request)?;
    tauri::async_runtime
        ::spawn_blocking(move || s.dispatch(req.command)).await
        .map_err(|_| AgentError::new("AGENT_NOT_READY", "Task failed"))?
}
/// Convert what a same-origin MenuVex page (or a WebView window showing it) captured to the exact
/// dot grid of one printer profile. The page itself decides the design; this only applies the
/// printer's own width rule: the image must be exactly `widthDots` wide and is never rescaled.
/// Other formats are passed through so the caller can send them to the Android or Legacy agent.
#[tauri::command]
fn page_image_for_printer(
    state: tauri::State<'_, Arc<State>>,
    printer_id: String,
    mime: String,
    data: Vec<u8>
) -> Result<Vec<u8>> {
    if !matches!(
        mime.as_str(),
        "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/bmp"
    ) {
        return Err(AgentError::new("INVALID_JOB", "Unsupported page image type"));
    }
    let config = state.config()?;
    let printer = config
        .printers
        .iter()
        .find(|p| p.id == printer_id)
        .ok_or_else(|| AgentError::new("PRINTER_NOT_FOUND", "Printer not configured"))?;
    if mime != "image/png" || data.len() > protocol::MAX_PAGE_PNG {
        return Ok(data);
    }
    let image = png
        ::Decoder::new(std::io::Cursor::new(&data))
        .read_info()
        .map_err(|_| AgentError::new("PAGE_IMAGE_UNREADABLE", "Cannot decode the page image"))?;
    if image.info().width == printer.width_dots as u32 {
        return Ok(data);
    }
    Err(
        AgentError::new(
            "PAGE_SIZE_MISMATCH",
            &format!(
                "Render the page at the printer's exact dot width ({}); the agent refuses to rescale it",
                printer.width_dots
            )
        )
    )
}
#[tauri::command]
async fn discover_usb() -> Result<Vec<printers::discovery::DiscoveredUsb>> {
    tauri::async_runtime
        ::spawn_blocking(printers::discovery::discover).await
        .map_err(|_| AgentError::new("USB_DEVICE_ERROR", "Discovery failed"))?
}
#[tauri::command]
fn network_interfaces() -> Result<Vec<discovery::NetworkInterfaceInfo>> {
    discovery::network_interfaces()
}
fn emit_hub_discovery(app: &tauri::AppHandle, event: serde_json::Value) {
    let _ = app.emit("hub-discovery", event);
}
#[tauri::command]
fn start_device_discovery(
    app: tauri::AppHandle,
    session: tauri::State<'_, DiscoverySession>,
    state: tauri::State<'_, Arc<State>>,
    interface_id: Option<String>,
    subnet: Option<String>,
) -> Result<()> {
    match (interface_id.as_deref(), subnet.as_deref()) {
        (Some(id), Some(selected_subnet)) => {
            discovery::validate_scan_range(id, Some(selected_subnet))?;
        }
        (Some(_), None) | (None, Some(_)) => {
            return Err(AgentError::new(
                "DISCOVERY_REQUIRES_SELECTION",
                "Select both a local network interface and subnet before scanning.",
            ));
        }
        (None, None) => {}
    }
    let ignored = state.inner().store.lock()
        .map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات در دسترس نیست."))?
        .ignored_device_ids()?;
    let session = session.inner().clone();
    let token = session.begin()?;
    let ignored = Arc::new(ignored);
    let candidate_session = session.clone();
    let candidate_app = app.clone();
    let on_candidate: CandidateSink = Arc::new(move |candidate: DeviceCandidate| {
        if ignored.contains(&candidate.id) { return; }
        candidate_session.record(candidate.clone());
        emit_hub_discovery(&candidate_app, serde_json::json!({"type":"device","device":candidate}));
    });
    let progress_app = app.clone();
    let on_progress: ProgressSink = Arc::new(move |progress: DiscoveryProgress| {
        emit_hub_discovery(&progress_app, serde_json::json!({"type":"progress","progress":progress}));
    });
    emit_hub_discovery(&app, serde_json::json!({"type":"started"}));
    let finish_app = app.clone();
    let finish_session = session.clone();
    let finish_token = token.clone();
    let worker_token = token.clone();
    tauri::async_runtime::spawn(async move {
        let local_candidates = on_candidate.clone();
        let local_progress = on_progress.clone();
        let network_token = worker_token.clone();
        let selected_interface = interface_id.clone();
        let selected_subnet = subnet.clone();
        let network_task = tauri::async_runtime::spawn_blocking(move || {
            local_progress(DiscoveryProgress {
                phase: "local".into(), completed: 0, total: 3,
                message: "بررسی USB، HID، درگاه‌های سریال و صف‌های چاپ سیستم‌عامل".into(),
            });
            for candidate in discovery::discover_local_devices() {
                if network_token.load(Ordering::Relaxed) { break; }
                local_candidates(candidate);
            }
            local_progress(DiscoveryProgress {
                phase: "local".into(), completed: 3, total: 3,
                message: "بررسی منابع USB، سریال و صف‌های چاپ سیستم‌عامل تمام شد".into(),
            });
            if let Some(interface) = selected_interface {
                discovery::discover_on_network(
                    &interface,
                    selected_subnet.as_deref(),
                    network_token,
                    local_candidates,
                    local_progress,
                )
            } else {
                Ok(Vec::new())
            }
        });
        let bluetooth_result = discovery::discover_bluetooth(worker_token.clone(), on_candidate, on_progress).await;
        match network_task.await {
            Ok(Ok(_)) => {}
            Ok(Err(problem)) => emit_hub_discovery(&finish_app, serde_json::json!({"type":"sourceError","source":"network","code":problem.code,"message":problem.message})),
            Err(_) => emit_hub_discovery(&finish_app, serde_json::json!({"type":"sourceError","source":"local","code":"DISCOVERY_WORKER_FAILED","message":"جستجوی شبکه و تجهیزات محلی کامل نشد."})),
        }
        if let Err(problem) = bluetooth_result {
            emit_hub_discovery(&finish_app, serde_json::json!({"type":"sourceError","source":"bluetooth","code":problem.code,"message":problem.message}));
        }
        let stopped = finish_token.load(Ordering::Relaxed);
        let count = finish_session.candidate_count();
        finish_session.finish(&finish_token);
        emit_hub_discovery(&finish_app, serde_json::json!({"type":"complete","stopped":stopped,"count":count}));
    });
    Ok(())
}
#[tauri::command]
fn stop_device_discovery(session: tauri::State<'_, DiscoverySession>) -> bool {
    session.cancel()
}
#[tauri::command]
async fn test_discovered_device(
    session: tauri::State<'_, DiscoverySession>,
    candidate_id: String,
) -> Result<DeviceTestResult> {
    let candidate = session.candidate(&candidate_id)?;
    let result = match candidate.transport.as_str() {
        "network" => {
            let message = discovery::test_network_candidate(&candidate)?;
            DeviceTestResult {
                candidate_id: candidate.id.clone(), reached: true,
                identity_verified: candidate.port == Some(9100) || candidate.port == Some(502),
                operational: false, message,
            }
        }
        "usb" => DeviceTestResult {
            candidate_id: candidate.id.clone(), reached: true, identity_verified: false,
            operational: false, message: discovery::test_usb_candidate(&candidate)?,
        },
        "serial" => DeviceTestResult {
            candidate_id: candidate.id.clone(), reached: true, identity_verified: false,
            operational: false, message: discovery::test_serial_candidate(&candidate)?,
        },
        "bluetooth-le" => DeviceTestResult {
            candidate_id: candidate.id.clone(), reached: true, identity_verified: false,
            operational: false, message: discovery::test_bluetooth_candidate(&candidate).await?,
        },
        "spooler" => {
            let Some(Connection::Spooler { queue_name }) = candidate.connection.as_ref() else {
                return Err(AgentError::new("DEVICE_NOT_TESTABLE", "صف چاپ معتبر نیست."));
            };
            let status = printers::spooler::status(queue_name);
            if status != "online" { return Err(AgentError::new("DEVICE_UNREACHABLE", "صف چاپ سیستم‌عامل در دسترس نیست.")); }
            DeviceTestResult { candidate_id: candidate.id.clone(), reached: true, identity_verified: false, operational: false, message: "صف چاپ سیستم‌عامل در دسترس است؛ توانایی چاپ دستگاه هنوز با چاپ آزمایشی تأیید نشده است.".into() }
        }
        _ => return Err(AgentError::new("DEVICE_NOT_TESTABLE", "برای این نوع دستگاه آزمون امنی تعریف نشده است.")),
    };
    session.mark_tested(result.clone())?;
    Ok(result)
}
fn stable_printer_id(candidate_id: &str) -> String {
    // Stable FNV-1a ID: user-visible names and adapter paths never enter the protocol identifier.
    let hash = candidate_id.as_bytes().iter().fold(0xcbf29ce484222325u64, |hash, byte| {
        (hash ^ (*byte as u64)).wrapping_mul(0x100000001b3)
    });
    format!("hub-device-{hash:016x}")
}
fn now_seconds() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|value| value.as_secs()).unwrap_or(0)
}
#[tauri::command]
fn register_discovered_device(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<State>>,
    session: tauri::State<'_, DiscoverySession>,
    candidate_id: String,
    name: String,
    confirmed_by_user: bool,
    paper_mm: Option<u16>,
    width_dots: Option<u16>,
) -> Result<RegisteredDevice> {
    if !confirmed_by_user { return Err(AgentError::new("USER_CONFIRMATION_REQUIRED", "ثبت دستگاه نیاز به تأیید صریح کاربر دارد.")); }
    if name.trim().is_empty() || name.trim().len() > 128 || !protocol::text_ok(&name, 128) {
        return Err(AgentError::new("INVALID_DEVICE_NAME", "نام دستگاه معتبر نیست."));
    }
    if !session.was_tested(&candidate_id) { return Err(AgentError::new("DEVICE_TEST_REQUIRED", "پیش از ثبت، آزمون اتصال این دستگاه را اجرا کنید.")); }
    let candidate = session.candidate(&candidate_id)?;
    let test = session.test_result(&candidate_id).ok_or_else(|| AgentError::new("DEVICE_TEST_REQUIRED", "نتیجهٔ آزمون دستگاه پیدا نشد."))?;
    let mut connection = None;
    let spooler_confirmed = candidate.transport == "spooler" && test.reached;
    let can_enable_printer = candidate.category == "printer" && candidate.connection.is_some() && (test.identity_verified || spooler_confirmed);
    if can_enable_printer {
        let connection_profile = candidate.connection.clone().unwrap();
        let printer_id = stable_printer_id(&candidate_id);
        let profile = Printer {
            id: printer_id.clone(), name: name.trim().to_string(), connection: connection_profile.clone(),
            paper_mm: paper_mm.unwrap_or(80), width_dots: width_dots.unwrap_or(576), copies: 1, cut: true,
            font_family: "Noto Sans Arabic".into(), font_size: 24,
        };
        profile.validate()?;
        let mut config = state.config()?;
        if !config.printers.iter().any(|existing| existing.id == printer_id) {
            if config.printers.len() >= 16 { return Err(AgentError::new("PRINTER_LIMIT_REACHED", "حداکثر ۱۶ پروفایل چاپگر قابل ثبت است.")); }
            config.printers.push(profile);
            config.validate()?;
            state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "تنظیمات در دسترس نیست."))?.save_config(&config)?;
            state.event(serde_json::json!({"type":"resync","version":1}));
        }
        connection = Some(connection_profile);
    }
    let registered = RegisteredDevice {
        id: candidate.id.clone(), name: name.trim().to_string(), category: candidate.category.clone(),
        transport: candidate.transport.clone(), address: candidate.ip_address.clone().or(candidate.serial_port.clone()).or(candidate.hardware_id.clone()),
        detected_service: candidate.detected_service.clone(), port: candidate.port,
        compatibility_status: if can_enable_printer && test.identity_verified { "compatible".into() }
            else if test.identity_verified || spooler_confirmed { "identified".into() }
            else { candidate.compatibility_status.clone() },
        connection_status: if test.reached { "tested".into() } else { candidate.connection_status.clone() },
        discovery_method: candidate.discovery_method.clone(), configured_at: now_seconds(), connection,
        notes: if can_enable_printer { Some("پروفایل به فهرست چاپگرهای فعال اضافه شد؛ چاپ واقعی هنوز با سخت‌افزار تأیید نشده است.".into()) }
            else { Some("ثبت شد، اما تا تکمیل پروتکل/درایور اختصاصی هیچ عملیات سخت‌افزاری روی آن فعال نیست.".into()) },
    };
    state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات در دسترس نیست."))?.save_device(&registered)?;
    let _ = app.emit("hub-devices-updated", ());
    Ok(registered)
}
#[tauri::command]
fn registered_devices(state: tauri::State<'_, Arc<State>>) -> Result<Vec<RegisteredDevice>> {
    state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات در دسترس نیست."))?.registered_devices()
}
#[tauri::command]
fn remove_registered_device(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<State>>,
    device_id: String,
) -> Result<()> {
    if device_id.trim().is_empty() || device_id.len() > 512 {
        return Err(AgentError::new("INVALID_DEVICE_ID", "شناسهٔ دستگاه معتبر نیست."));
    }
    let profile_id = stable_printer_id(&device_id);
    let removed = {
        let mut store = state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات در دسترس نیست."))?;
        store.remove_registered_device(&device_id, &profile_id)?
    };
    if !removed { return Err(AgentError::new("DEVICE_NOT_FOUND", "دستگاه ثبت‌شده پیدا نشد.")); }
    state.event(serde_json::json!({"type":"resync","version":1}));
    let _ = app.emit("hub-devices-updated", ());
    Ok(())
}
#[tauri::command]
fn ignored_devices(state: tauri::State<'_, Arc<State>>) -> Result<Vec<String>> {
    state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات نادیده‌گرفته‌شده در دسترس نیست."))?.ignored_devices()
}
#[tauri::command]
fn ignore_discovered_device(
    state: tauri::State<'_, Arc<State>>,
    session: tauri::State<'_, DiscoverySession>,
    candidate_id: String,
) -> Result<()> {
    let _ = session.candidate(&candidate_id)?;
    state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات در دسترس نیست."))?.ignore_device(&candidate_id, now_seconds())
}
#[tauri::command]
fn restore_ignored_device(state: tauri::State<'_, Arc<State>>, candidate_id: String) -> Result<()> {
    state.store.lock().map_err(|_| AgentError::new("AGENT_NOT_READY", "فهرست تجهیزات در دسترس نیست."))?.unignore_device(&candidate_id)
}
#[tauri::command]
fn get_config(state: tauri::State<'_, Arc<State>>) -> Result<Config> {
    state.config()
}
#[tauri::command]
fn save_config(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<State>>,
    config: Config
) -> Result<()> {
    config.validate()?;
    (if config.autostart { app.autolaunch().enable() } else { app.autolaunch().disable() }).map_err(
        |_| AgentError::new("AUTOSTART_ERROR", "OS login startup could not be changed")
    )?;
    state.store.lock().unwrap().save_config(&config)?;
    state.event(serde_json::json!({"type":"resync","version":1}));
    Ok(())
}
#[tauri::command]
fn pairing_secret(state: tauri::State<'_, Arc<State>>) -> String {
    state.secret.lock().unwrap().reveal()
}
#[tauri::command]
fn rotate_secret(state: tauri::State<'_, Arc<State>>) -> Result<()> {
    state.secret.lock().unwrap().rotate()?;
    state.epoch.fetch_add(1, Ordering::SeqCst);
    Ok(())
}
#[tauri::command]
async fn test_connection(
    state: tauri::State<'_, Arc<State>>,
    printer_id: String
) -> Result<String> {
    let p = state.printer(&printer_id)?;
    let s = state.inner().clone();
    tauri::async_runtime
        ::spawn_blocking(move || s.transport.status(&p)).await
        .map_err(|_| AgentError::new("AGENT_NOT_READY", "Probe failed"))
}
fn show(app: &tauri::AppHandle, tab: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("navigate", tab);
    }
}
fn stop(app: tauri::AppHandle, restart: bool) {
    let state = app.state::<Arc<State>>().inner().clone();
    if state.stopping.swap(true, Ordering::SeqCst) {
        return;
    }
    state.wake.notify_one();
    tauri::async_runtime::spawn(async move {
        while !state.worker_done.load(Ordering::SeqCst) {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        if restart {
            app.restart();
        } else {
            app.exit(0);
        }
    });
}
fn main() {
    let result = tauri::Builder
        ::default()
        .manage(DiscoverySession::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app, "home")))
        .plugin(
            tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                Some(vec!["--background"])
            )
        )
        .invoke_handler(
            tauri::generate_handler![
                local_command,
                page_image_for_printer,
                discover_usb,
                network_interfaces,
                start_device_discovery,
                stop_device_discovery,
                test_discovered_device,
                register_discovered_device,
                registered_devices,
                remove_registered_device,
                ignored_devices,
                ignore_discovered_device,
                restore_ignored_device,
                get_config,
                save_config,
                pairing_secret,
                rotate_secret,
                test_connection
            ]
        )
        .setup(|app| {
            #[cfg(unix)]
            if (unsafe { libc::geteuid() }) == 0 {
                return Err(
                    "MenuVex Hub must run as a normal desktop user".into()
                );
            }
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&data, std::fs::Permissions::from_mode(0o700))?;
            }
            let logs = app.path().app_log_dir()?;
            std::fs::create_dir_all(&logs)?;
            let file = tracing_appender::rolling::Builder
                ::new()
                .rotation(tracing_appender::rolling::Rotation::DAILY)
                .filename_prefix("agent")
                .max_log_files(7)
                .build(logs)?;
            tracing_subscriber
                ::fmt()
                .with_ansi(false)
                .with_max_level(tracing::Level::INFO)
                .with_writer(file)
                .init();
            let store = Storage::open(&data.join("agent.sqlite3"))?;
            let config = store.config()?;
            if config.autostart {
                if app.autolaunch().enable().is_err() {
                    tracing::warn!("autostart registration failed; use Settings to retry");
                }
            }
            let state = State::new(store, Secret::load()?, Arc::new(HardwareTransport));
            app.manage(state.clone());
            let menu = Menu::with_items(
                app,
                &[
                    &MenuItem::with_id(app, "open", "باز کردن MenuVex Hub", true, None::<&str>)?,
                    &MenuItem::with_id(app, "devices", "دستگاه‌های من", true, None::<&str>)?,
                    &MenuItem::with_id(app, "add", "افزودن دستگاه", true, None::<&str>)?,
                    &MenuItem::with_id(app, "events", "رویدادها و گزارش‌ها", true, None::<&str>)?,
                    &MenuItem::with_id(app, "settings", "تنظیمات", true, None::<&str>)?,
                    &MenuItem::with_id(app, "restart", "راه‌اندازی مجدد", true, None::<&str>)?,
                    &MenuItem::with_id(app, "quit", "خروج از برنامه", true, None::<&str>)?,
                ]
            )?;
            // Tray icon: the MenuVex Hub connectivity mark, pre-rendered as raw 32x32 RGBA.
            let rgba = include_bytes!("../icons/tray-32.rgba").to_vec();
            TrayIconBuilder::new()
                .icon(tauri::image::Image::new_owned(rgba, 32, 32))
                .tooltip("MenuVex Hub")
                .menu(&menu)
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
                        "quit" => stop(app.clone(), false),
                        "restart" => stop(app.clone(), true),
                        tab => show(app, tab),
                    }
                })
                .build(app)?;
            tauri::async_runtime::spawn(state::worker(state.clone()));
            tauri::async_runtime::spawn(state::monitor(state.clone()));
            tauri::async_runtime::spawn(menuvex_hub::server::run(state.clone()));
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut events = state.events.subscribe();
                loop {
                    match events.recv().await {
                        Ok(value) => {
                            let _ = handle.emit("agent-event", value);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                            let _ = handle.emit(
                                "agent-event",
                                serde_json::json!({"type":"resync","version":1})
                            );
                        }
                        Err(_) => {
                            break;
                        }
                    }
                }
            });
            if std::env::args().any(|s| s == "--background") {
                if let Some(w) = app.get_webview_window("main") {
                    w.hide()?;
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("MenuVex startup failed: {e}");
        std::process::exit(1);
    }
}
