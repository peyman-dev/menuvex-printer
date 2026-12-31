#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::sync::{ Arc, atomic::Ordering };
use tauri::{ Manager, Emitter, menu::{ Menu, MenuItem }, tray::TrayIconBuilder };
use tauri_plugin_autostart::ManagerExt;
use menuvex_agent::{
    state::{ self, lock, State },
    config::{ Config, storage::Storage },
    security::Secret,
    printers::{ self, HardwareTransport },
    protocol,
    error::{ AgentError, Result },
};
#[tauri::command]
async fn local_command(
    state: tauri::State<'_, Arc<State>>,
    request: String
) -> Result<serde_json::Value> {
    let s = state.inner().clone();
    let req = protocol::parse(&request)?;
    // Same isolation as the WebSocket path: a panicking handler fails one request, it never
    // takes the desktop window or the loopback listener with it.
    tauri::async_runtime
        ::spawn_blocking(move || {
            match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| s.dispatch(req.command)))
            {
                Ok(result) => result,
                Err(_) => {
                    tracing::error!(
                        target: "desktop",
                        event = "COMMAND_PANIC",
                        backtrace = %std::backtrace::Backtrace::capture(),
                        "a local command handler panicked; only this request failed"
                    );
                    Err(AgentError::internal("command handler panicked"))
                }
            }
        })
        .await
        .unwrap_or_else(|_| Err(AgentError::internal("command task did not complete")))
}
/// Desktop-side bound for USB discovery. `printers::discovery::discover` already bounds itself;
/// this is the outer guard so the window's “جستجوی USB” button can never spin forever.
const DISCOVER_UI_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(40);
#[tauri::command]
async fn discover_usb() -> Result<Vec<printers::discovery::DiscoveredUsb>> {
    let found = tokio::time::timeout(
        DISCOVER_UI_TIMEOUT,
        tauri::async_runtime::spawn_blocking(printers::discovery::discover)
    ).await;
    match found {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => {
            tracing::error!(target: "usb", event = "PRINTER_DISCOVERY_FAILED", "discovery task did not return a result");
            Err(AgentError::new("USB_DEVICE_ERROR", "USB discovery failed; unplug the printer and retry"))
        }
        Err(_) => {
            tracing::error!(
                target: "usb",
                event = "PRINTER_DISCOVERY_TIMEOUT",
                limit_ms = DISCOVER_UI_TIMEOUT.as_millis() as u64,
                "USB discovery exceeded its deadline"
            );
            Err(
                AgentError::new(
                    "USB_TIMEOUT",
                    "USB discovery timed out; a device is not answering. Unplug it and retry."
                )
            )
        }
    }
}
/// Desktop-only Bluetooth discovery (Classic SPP serial ports + BLE scan). Deliberately
/// *not* a WebSocket command: a paired website must not be able to scan the operator's
/// radios. Bounded like USB discovery so the window can never spin forever.
#[tauri::command]
async fn discover_bluetooth() -> Result<Vec<menuvex_agent::bluetooth::DiscoveredBluetooth>> {
    let found = tokio::time::timeout(
        std::time::Duration::from_secs(30),
        tauri::async_runtime::spawn_blocking(menuvex_agent::bluetooth::discover),
    )
    .await;
    match found {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err(AgentError::new(
            "BLUETOOTH_DISCOVERY_FAILED",
            "Bluetooth discovery task did not complete",
        )),
        Err(_) => Err(AgentError::new(
            "BLUETOOTH_DISCOVERY_TIMEOUT",
            "Bluetooth discovery timed out; check that Bluetooth is on and retry",
        )),
    }
}
#[tauri::command]
fn bluetooth_status() -> menuvex_agent::bluetooth::platform::BluetoothSupport {
    menuvex_agent::bluetooth::platform::support()
}
/// USB subsystem status for Diagnostics: whether direct USB (libusb) is compiled into *this*
/// build. Since v2.0.5 it always is in production builds; reporting it honestly (instead of
/// failing discovery later) is what prevents a recurrence of LIBUSB_FEATURE_DISABLED reaching
/// a customer.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UsbSupport {
    compiled_in: bool,
    detail: String,
    os: &'static str,
}
#[tauri::command]
fn usb_status() -> UsbSupport {
    UsbSupport {
        compiled_in: cfg!(feature = "libusb"),
        detail: if cfg!(feature = "libusb") {
            "Direct USB (libusb) transport is compiled into this build: USB printer-class devices are enumerated, opened and written with bounded deadlines.".into()
        } else {
            "Direct USB (libusb) is NOT compiled into this build. On Linux the agent can still list USB printers via sysfs as detected-but-not-accessible; printing needs an OS print queue or a build compiled with --features libusb.".into()
        },
        os: menuvex_agent::platform::os_name(),
    }
}
/// Host facts (OS + architecture + Linux distro) for the Home/Diagnostics screens.
#[tauri::command]
fn host_info() -> menuvex_agent::platform::HostInfo {
    menuvex_agent::platform::host_info()
}
/// One parallel discovery sweep across USB, LAN, OS queues and Bluetooth for the Home
/// screen. Desktop-only (like Bluetooth discovery): a paired website must not be able to
/// scan the operator's radios, USB bus or LAN. Bounded so the window can never spin forever.
#[tauri::command]
async fn discover_all() -> Result<printers::discovery::UnifiedDiscovery> {
    let found = tokio::time::timeout(
        std::time::Duration::from_secs(75),
        tauri::async_runtime::spawn_blocking(printers::discovery::discover_all),
    )
    .await;
    match found {
        Ok(Ok(result)) => Ok(result),
        Ok(Err(_)) => Err(AgentError::internal("printer discovery did not complete")),
        Err(_) => Err(AgentError::new(
            "DISCOVERY_TIMEOUT",
            "Printer discovery timed out; unplug and reconnect USB devices, then retry",
        )),
    }
}
/// Local-window-only pairing information for the Home screen: connection URL + the pairing
/// key + whether this key was just generated (so the UI copies it to the clipboard exactly
/// once). This is a desktop command, never a WebSocket command — a website can never read
/// the secret. The secret is never logged.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PairingInfo {
    port: u16,
    secret: String,
    generated_new: bool,
    url: String,
}
#[tauri::command]
fn pairing_info(state: tauri::State<'_, Arc<State>>) -> Result<PairingInfo> {
    let config = state.config()?;
    let generated_new = state.pairing_key_new.swap(false, Ordering::SeqCst);
    Ok(PairingInfo {
        port: config.port,
        secret: lock(&state.secret, "secret").reveal(),
        generated_new,
        url: format!("ws://127.0.0.1:{}", config.port),
    })
}
/// Snapshot diagnostics for the Diagnostics page: live statuses + persisted job history,
/// classified by the shared Diagnostics Engine. Desktop-only (reads local state directly).
#[tauri::command]
fn diagnostics(
    state: tauri::State<'_, Arc<State>>,
) -> Result<Vec<menuvex_agent::diagnostics::DiagnosticIssue>> {
    let config = state.config()?;
    let statuses = lock(&state.statuses, "statuses").clone();
    let jobs = lock(&state.store, "store").queue()?;
    Ok(menuvex_agent::diagnostics::collect(
        &config.printers,
        &statuses,
        &jobs,
        cfg!(feature = "bluetooth"),
        cfg!(feature = "libusb"),
    ))
}
/// Retry a failed (but not uncertain) job; dispatch wakes the queue worker.
#[tauri::command]
fn retry_job(
    state: tauri::State<'_, Arc<State>>,
    job_id: String,
) -> Result<serde_json::Value> {
    let s = state.inner().clone();
    s.dispatch(protocol::Command::QueueRetry { job_id })
}
#[tauri::command]
fn get_config(state: tauri::State<'_, Arc<State>>) -> Result<Config> {
    state.config()
}
#[tauri::command]
fn save_config(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<State>>,
    config: serde_json::Value
) -> Result<()> {
    // Name the offending `connection.type` instead of serde's anonymous payload error.
    if let Some(printers) = config.get("printers").and_then(|p| p.as_array()) {
        for printer in printers {
            if let Some(connection) = printer.get("connection") {
                printers::check_connection_tag(connection)?;
            }
        }
    }
    let config: Config = serde_json::from_value(config)?;
    config.validate()?;
    (if config.autostart { app.autolaunch().enable() } else { app.autolaunch().disable() }).map_err(
        |_| AgentError::new("AUTOSTART_ERROR", "OS login startup could not be changed")
    )?;
    lock(&state.store, "store").save_config(&config)?;
    state.event(serde_json::json!({"type":"resync","version":1}));
    tracing::info!(
        target: "desktop",
        event = "CONFIG_SAVED",
        printers = config.printers.len(),
        raw_passthrough_enabled = config.raw_passthrough.enabled,
        raw_passthrough_max_bytes = config.raw_passthrough.max_bytes,
        raw_passthrough_printers = config
            .printers
            .iter()
            .filter(|p| p.raw_passthrough)
            .count(),
        "local configuration saved"
    );
    Ok(())
}
#[tauri::command]
fn pairing_secret(state: tauri::State<'_, Arc<State>>) -> String {
    lock(&state.secret, "secret").reveal()
}
#[tauri::command]
fn rotate_secret(state: tauri::State<'_, Arc<State>>) -> Result<()> {
    lock(&state.secret, "secret").rotate()?;
    state.epoch.fetch_add(1, Ordering::SeqCst);
    // The rotated key is new pairing material: flag it so the Home screen copies it once,
    // exactly like a first-launch key. The secret value itself is never logged.
    state.pairing_key_new.store(true, Ordering::SeqCst);
    tracing::info!(
        target: "security",
        event = "PAIRING_KEY_ROTATED",
        "pairing key rotated by the local operator; existing website sessions were disconnected"
    );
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
#[tauri::command]
fn raw_printer_platform() -> &'static str {
    printers::raw_printer::platform_name()
}
#[tauri::command]
async fn raw_printer_info(queue_name: String) -> Result<printers::raw_printer::RawPrinterInfo> {
    tauri::async_runtime
        ::spawn_blocking(move || printers::raw_printer::inspect_printer(&queue_name)).await
        .map_err(|_| AgentError::new("AGENT_NOT_READY", "Print queue inspection did not complete"))?
}
#[tauri::command]
async fn create_generic_raw_target(
    state: tauri::State<'_, Arc<State>>,
    printer_id: String,
    source_queue: String,
) -> Result<printers::raw_printer::RawTargetCreated> {
    let state = state.inner().clone();
    tauri::async_runtime
        ::spawn_blocking(move || {
            let profile = state.printer(&printer_id)?;
            let target = printers::raw_printer::create_generic_raw_target(&source_queue, &profile.name)?;
            let mut config = state.config()?;
            if !config.printers.iter().any(|p| p.id == printer_id) {
                return Err(AgentError::new("PRINTER_NOT_FOUND", "Printer is not configured"));
            }
            let settings = config.raw_passthrough.printers.entry(printer_id.clone()).or_default();
            settings.raw_target = Some(target.queue_name.clone());
            settings.created_generic |= target.created;
            config.validate()?;
            lock(&state.store, "store").save_config(&config)?;
            state.event(serde_json::json!({"type":"resync","version":1}));
            tracing::info!(
                target: "raw_print",
                event = "RAW_TARGET_CONFIGURED",
                printer = %profile.name,
                source_queue = %source_queue,
                raw_target = %target.queue_name,
                driver = %target.driver_name,
                port = %target.port_name,
                created = target.created,
                "local RAW target mapping saved"
            );
            Ok(target)
        })
        .await
        .map_err(|_| AgentError::new("AGENT_NOT_READY", "Raw target creation did not complete"))?
}
#[tauri::command]
async fn test_raw_print(
    state: tauri::State<'_, Arc<State>>,
    printer_id: String,
) -> Result<serde_json::Value> {
    let state = state.inner().clone();
    tauri::async_runtime
        ::spawn_blocking(move || {
            let job_id = format!(
                "raw-test:{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
            );
            let mut commands = vec![0x1b, 0x40];
            commands.extend_from_slice(b"MenuVex RAW test\r\n");
            state.dispatch(protocol::Command::Print {
                printer_id,
                job_id,
                document: protocol::Document::Escpos { commands, data: String::new() },
            })
        })
        .await
        .map_err(|_| AgentError::new("AGENT_NOT_READY", "Raw test print did not complete"))?
}
/// Log when a long-lived background task stops. Stopping is normal on quit; anything else has to
/// leave a line in the daily log so the failure is diagnosable from the field.
async fn log_task_end(name: &'static str, task: impl std::future::Future<Output = ()>) {
    task.await;
    tracing::warn!(target: "lifecycle", event = "TASK_STOPPED", task = name, "background task stopped");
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
    // `--capabilities` prints the compiled-in transports as JSON and exits. Support and CI
    // use it to prove a shipped binary really contains direct USB/Bluetooth (the v2.0.5
    // regression this guards: installers built without `--features libusb`).
    if std::env::args().any(|arg| arg == "--capabilities") {
        println!(
            "{}",
            serde_json::json!({
                "version": env!("CARGO_PKG_VERSION"),
                "desktop": true,
                "libusb": cfg!(feature = "libusb"),
                "bluetooth": cfg!(feature = "bluetooth"),
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "archDisplay": menuvex_agent::platform::arch_display_name(),
            })
        );
        return;
    }
    // Backtraces in the daily log are the only way to diagnose a field failure; opt in unless
    // the operator already set the variable.
    if std::env::var_os("RUST_BACKTRACE").is_none() {
        std::env::set_var("RUST_BACKTRACE", "1");
    }
    // Without a hook a panic in a spawned task is silent: the queue worker or the status monitor
    // could die and the operator would only see "the agent stopped responding".
    let previous_hook = std::panic::take_hook();
    std::panic::set_hook(
        Box::new(move |info| {
            tracing::error!(
                target: "panic",
                event = "PANIC",
                location = info.location().map(|l| l.to_string()).unwrap_or_default(),
                payload = info
                    .payload()
                    .downcast_ref::<String>()
                    .cloned()
                    .or_else(|| info.payload().downcast_ref::<&'static str>().map(|s| (*s).to_owned()))
                    .unwrap_or_else(|| "non-string panic payload".to_owned()),
                backtrace = %std::backtrace::Backtrace::capture(),
                "panic caught; the affected task is isolated, the agent keeps running"
            );
            previous_hook(info);
        })
    );
    let result = tauri::Builder
        ::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app, "printers")))
        .plugin(
            tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                Some(vec!["--background"])
            )
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(
            tauri::generate_handler![
                local_command,
                discover_usb,
                get_config,
                save_config,
                pairing_secret,
                rotate_secret,
                test_connection,
                raw_printer_platform,
                raw_printer_info,
                create_generic_raw_target,
                test_raw_print,
                discover_bluetooth,
                bluetooth_status,
                usb_status,
                host_info,
                discover_all,
                pairing_info,
                diagnostics,
                retry_job
            ]
        )
        .setup(|app| {
            #[cfg(unix)]
            if (unsafe { libc::geteuid() }) == 0 {
                return Err(
                    "Refusing to run the printer agent as root; use a normal desktop user".into()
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
            let (secret, pairing_generated_new) = Secret::load_with_status()?;
            let state = State::new(store, secret, Arc::new(HardwareTransport));
            if pairing_generated_new {
                state.pairing_key_new.store(true, Ordering::SeqCst);
                tracing::info!(
                    target: "security",
                    event = "PAIRING_KEY_GENERATED",
                    "a new pairing key was generated and stored in the OS credential store; the home screen will copy it once (existing keys are never regenerated)"
                );
            } else {
                tracing::info!(
                    target: "security",
                    event = "PAIRING_KEY_LOADED",
                    "existing pairing key loaded from secure storage (not regenerated)"
                );
            }
            app.manage(state.clone());
            let menu = Menu::with_items(
                app,
                &[
                    &MenuItem::with_id(app, "open", "باز کردن منووکس", true, None::<&str>)?,
                    &MenuItem::with_id(app, "printers", "پرینترها", true, None::<&str>)?,
                    &MenuItem::with_id(app, "queue", "صف چاپ", true, None::<&str>)?,
                    &MenuItem::with_id(app, "settings", "تنظیمات", true, None::<&str>)?,
                    &MenuItem::with_id(app, "restart", "راه‌اندازی مجدد", true, None::<&str>)?,
                    &MenuItem::with_id(app, "quit", "خروج از برنامه", true, None::<&str>)?,
                ]
            )?;
            // Tray icon: the MenuVex printer logo, pre-rendered as raw 32x32 RGBA
            // (`icons/tray-32.rgba`, regenerated alongside the other icon sizes).
            let rgba = include_bytes!("../icons/tray-32.rgba").to_vec();
            TrayIconBuilder::new()
                .icon(tauri::image::Image::new_owned(rgba, 32, 32))
                .tooltip("منووکس پرینتر")
                .menu(&menu)
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
                        "quit" => stop(app.clone(), false),
                        "restart" => stop(app.clone(), true),
                        tab => show(app, tab),
                    }
                })
                .build(app)?;
            // Each background task is logged if it ever returns: a silently dead worker or
            // listener is what made the agent look "unresponsive" with nothing in the log.
            tauri::async_runtime::spawn(log_task_end("queue-worker", state::worker(state.clone())));
            tauri::async_runtime::spawn(log_task_end("printer-monitor", state::monitor(state.clone())));
            tauri::async_runtime::spawn(
                log_task_end("websocket-server", menuvex_agent::server::run(state.clone()))
            );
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
