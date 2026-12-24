//! User-initiated, bounded device discovery. Candidates are observations only: this module never
//! sends a print job, pairs a Bluetooth device, writes a serial command, or trusts a device.
use std::{
    collections::{HashMap, HashSet},
    io::ErrorKind,
    net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket},
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use btleplug::{api::{Central, Manager as _, Peripheral as _, ScanFilter}, platform::Manager};
use if_addrs::{get_if_addrs, IfAddr};
use rusb::{Context, UsbContext};
use serde::{Deserialize, Serialize};
use crate::{
    error::{AgentError, Result},
    printers::{self, Connection},
};

pub const MAX_SCAN_HOSTS: usize = 512;
const TCP_TIMEOUT: Duration = Duration::from_millis(160);
const TCP_RATE_INTERVAL: Duration = Duration::from_millis(8);
const SCAN_DEADLINE: Duration = Duration::from_secs(35);
const TCP_WORKERS: usize = 24;
const TCP_SERVICES: &[(u16, &str, &str, &str)] = &[
    (9100, "RAW print", "printer", "candidate"),
    (631, "IPP", "printer", "unsupported"),
    (515, "LPD", "printer", "unsupported"),
    (502, "Modbus TCP", "industrial", "candidate"),
    (80, "HTTP device service", "gateway", "unsupported"),
    (443, "HTTPS device service", "gateway", "unsupported"),
    (1883, "MQTT broker", "gateway", "unsupported"),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkInterfaceInfo {
    pub id: String,
    pub name: String,
    pub local_ip: String,
    pub subnet: String,
    pub prefix_length: u8,
    pub default_gateway: Option<String>,
    pub status: String,
    pub scan_allowed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCandidate {
    pub id: String,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub ip_address: Option<String>,
    pub mac_address: Option<String>,
    pub detected_service: Option<String>,
    pub port: Option<u16>,
    pub transport: String,
    pub category: String,
    /// `unknown`, `candidate`, `identified`, `unsupported`, or `compatible` (operations are supported).
    pub compatibility_status: String,
    pub discovery_method: String,
    /// `detected`, `reachable`, `permission-required`, or `unknown`; this is not operational status.
    pub connection_status: String,
    pub connection: Option<Connection>,
    pub hardware_id: Option<String>,
    pub serial_port: Option<String>,
    pub services: Vec<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveryProgress {
    pub phase: String,
    pub completed: usize,
    pub total: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredDevice {
    pub id: String,
    pub name: String,
    pub category: String,
    pub transport: String,
    pub address: Option<String>,
    pub detected_service: Option<String>,
    pub port: Option<u16>,
    pub compatibility_status: String,
    pub connection_status: String,
    pub discovery_method: String,
    pub configured_at: u64,
    pub connection: Option<Connection>,
    pub notes: Option<String>,
}

pub type CandidateSink = Arc<dyn Fn(DeviceCandidate) + Send + Sync + 'static>;
pub type ProgressSink = Arc<dyn Fn(DiscoveryProgress) + Send + Sync + 'static>;

#[derive(Clone, Default)]
pub struct DiscoverySession {
    active: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    candidates: Arc<Mutex<HashMap<String, DeviceCandidate>>>,
    tested: Arc<Mutex<HashSet<String>>>,
    test_results: Arc<Mutex<HashMap<String, DeviceTestResult>>>,
}
impl DiscoverySession {
    pub fn begin(&self) -> Result<Arc<AtomicBool>> {
        let mut active = self.active.lock().map_err(|_| error("DISCOVERY_BUSY", "وضعیت جستجو در دسترس نیست."))?;
        if active.is_some() {
            return Err(error("DISCOVERY_ALREADY_RUNNING", "جستجوی تجهیزات در حال اجراست."));
        }
        let token = Arc::new(AtomicBool::new(false));
        *active = Some(token.clone());
        self.candidates.lock().map_err(|_| error("DISCOVERY_BUSY", "فهرست جستجو در دسترس نیست."))?.clear();
        self.tested.lock().map_err(|_| error("DISCOVERY_BUSY", "وضعیت آزمایش در دسترس نیست."))?.clear();
        self.test_results.lock().map_err(|_| error("DISCOVERY_BUSY", "نتیجهٔ آزمایش در دسترس نیست."))?.clear();
        Ok(token)
    }
    pub fn cancel(&self) -> bool {
        if let Ok(active) = self.active.lock() {
            if let Some(token) = active.as_ref() { token.store(true, Ordering::Relaxed); return true; }
        }
        false
    }
    pub fn finish(&self, token: &Arc<AtomicBool>) {
        if let Ok(mut active) = self.active.lock() {
            if active.as_ref().is_some_and(|current| Arc::ptr_eq(current, token)) { *active = None; }
        }
    }
    pub fn record(&self, candidate: DeviceCandidate) {
        if let Ok(mut candidates) = self.candidates.lock() { candidates.insert(candidate.id.clone(), candidate); }
    }
    pub fn candidate(&self, id: &str) -> Result<DeviceCandidate> {
        self.candidates.lock().map_err(|_| error("DISCOVERY_STATE_ERROR", "نتیجهٔ جستجو در دسترس نیست."))?
            .get(id).cloned().ok_or_else(|| error("DEVICE_NOT_DISCOVERED", "این دستگاه در جستجوی اخیر پیدا نشده است؛ دوباره جستجو کنید."))
    }
    pub fn candidate_count(&self) -> usize { self.candidates.lock().map(|items| items.len()).unwrap_or(0) }
    pub fn mark_tested(&self, result: DeviceTestResult) -> Result<()> {
        let id = result.candidate_id.clone();
        self.tested.lock().map_err(|_| error("DISCOVERY_STATE_ERROR", "وضعیت آزمایش ذخیره نشد."))?.insert(id.clone());
        self.test_results.lock().map_err(|_| error("DISCOVERY_STATE_ERROR", "نتیجهٔ آزمایش ذخیره نشد."))?.insert(id, result);
        Ok(())
    }
    pub fn was_tested(&self, id: &str) -> bool { self.tested.lock().map(|items| items.contains(id)).unwrap_or(false) }
    pub fn test_result(&self, id: &str) -> Option<DeviceTestResult> { self.test_results.lock().ok()?.get(id).cloned() }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceTestResult {
    pub candidate_id: String,
    pub reached: bool,
    pub identity_verified: bool,
    pub operational: bool,
    pub message: String,
}

fn error(code: &str, message: impl Into<String>) -> AgentError {
    AgentError::new(code, &message.into())
}

fn mask_for(prefix: u8) -> u32 {
    if prefix == 0 { 0 } else { u32::MAX << (32 - prefix) }
}

fn prefix_from_mask(mask: Ipv4Addr) -> Option<u8> {
    let value = u32::from(mask);
    let prefix = value.leading_ones() as u8;
    (value == mask_for(prefix)).then_some(prefix)
}

fn ipv4_in_range(ip: Ipv4Addr, network: Ipv4Addr, prefix: u8) -> bool {
    u32::from(ip) & mask_for(prefix) == u32::from(network) & mask_for(prefix)
}

fn default_gateway(interface: &str, local_ip: Ipv4Addr) -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        let output = Command::new("ip").args(["-4", "route", "show", "default"]).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let fields: Vec<_> = line.split_whitespace().collect();
            if fields.first() != Some(&"default") { continue; }
            let dev = fields.windows(2).find(|pair| pair[0] == "dev").map(|pair| pair[1]);
            if dev != Some(interface) { continue; }
            let via = fields.windows(2).find(|pair| pair[0] == "via").map(|pair| pair[1]);
            if let Some(gateway) = via.and_then(|s| s.parse::<Ipv4Addr>().ok()) {
                return Some(gateway.to_string());
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("route").args(["-n", "get", "default"]).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        let route_interface = text.lines().find_map(|line| {
            let (key, value) = line.trim().split_once(':')?;
            (key.trim() == "interface").then(|| value.trim())
        });
        if route_interface != Some(interface) { return None; }
        return text.lines().find_map(|line| {
            let (key, value) = line.trim().split_once(':')?;
            if key.trim() != "gateway" { return None; }
            value.trim().parse::<Ipv4Addr>().ok().map(|ip| ip.to_string())
        });
    }
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("route").args(["print", "-4"]).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let fields: Vec<_> = line.split_whitespace().collect();
            if fields.len() < 4 || fields[0] != "0.0.0.0" || fields[1] != "0.0.0.0" { continue; }
            let gateway = fields[2].parse::<Ipv4Addr>().ok()?;
            let source = fields[3].parse::<Ipv4Addr>().ok()?;
            if source == local_ip { return Some(gateway.to_string()); }
        }
    }
    #[allow(unreachable_code)]
    let _ = (interface, local_ip);
    None
}

/// Enumerate configured IPv4 adapters. Scanning is offered only for RFC1918 IPv4 ranges.
pub fn network_interfaces() -> Result<Vec<NetworkInterfaceInfo>> {
    let interfaces = get_if_addrs().map_err(|_| error("NETWORK_INTERFACE_ERROR", "فهرست رابط‌های شبکه خوانده نشد."))?;
    let mut out = Vec::new();
    for iface in interfaces {
        if iface.is_loopback() { continue; }
        let IfAddr::V4(v4) = iface.addr else { continue; };
        let ip = v4.ip;
        if ip.is_loopback() || ip.is_unspecified() { continue; }
        let Some(prefix) = prefix_from_mask(v4.netmask) else { continue; };
        let network = Ipv4Addr::from(u32::from(ip) & mask_for(prefix));
        let allowed = ip.is_private() && prefix <= 30 && prefix >= 16;
        let id = format!("{}|{}", iface.name, ip);
        out.push(NetworkInterfaceInfo {
            id,
            name: iface.name.clone(),
            local_ip: ip.to_string(),
            subnet: format!("{network}/{prefix}"),
            prefix_length: prefix,
            default_gateway: default_gateway(&iface.name, ip),
            status: if allowed { "connected".into() } else { "limited".into() },
            scan_allowed: allowed,
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name).then(a.local_ip.cmp(&b.local_ip)));
    Ok(out)
}

/// Validate the requested range against a currently configured private interface. A scan can be
/// narrower than the adapter's subnet, never broader, and is capped to 512 usable hosts.
pub fn validate_scan_range(interface_id: &str, requested_subnet: Option<&str>) -> Result<(NetworkInterfaceInfo, Vec<Ipv4Addr>, Ipv4Addr, u8)> {
    let value = requested_subnet.ok_or_else(|| {
        error(
            "DISCOVERY_REQUIRES_SELECTION",
            "Select both a local network interface and subnet before scanning.",
        )
    })?;
    let iface = network_interfaces()?
        .into_iter()
        .find(|item| item.id == interface_id)
        .ok_or_else(|| error("NETWORK_INTERFACE_NOT_FOUND", "رابط شبکه انتخاب‌شده دیگر در دسترس نیست."))?;
    if !iface.scan_allowed {
        return Err(error("NETWORK_SCAN_NOT_ALLOWED", "برای ایمنی، فقط شبکهٔ خصوصیِ متصل به همین دستگاه قابل جستجو است."));
    }
    let local_ip = iface.local_ip.parse::<Ipv4Addr>().map_err(|_| error("NETWORK_INTERFACE_ERROR", "نشانی رابط شبکه معتبر نیست."))?;
    let interface_base: Ipv4Addr = iface.subnet.split('/').next().unwrap().parse().unwrap();
    let interface_prefix = iface.prefix_length;
    let (ip, prefix) = value.split_once('/').ok_or_else(|| error("INVALID_SUBNET", "زیرشبکه باید به‌شکل CIDR مانند 192.168.1.0/24 باشد."))?;
    let selected_ip = ip.parse::<Ipv4Addr>().map_err(|_| error("INVALID_SUBNET", "نشانی زیرشبکه معتبر نیست."))?;
    let selected_prefix = prefix.parse::<u8>().map_err(|_| error("INVALID_SUBNET", "طول پیشوند زیرشبکه معتبر نیست."))?;
    if !(16..=30).contains(&selected_prefix) { return Err(error("INVALID_SUBNET", "اندازهٔ زیرشبکه باید بین /16 و /30 باشد.")); }
    let selected_mask = mask_for(selected_prefix);
    let selected_base = Ipv4Addr::from(u32::from(selected_ip) & selected_mask);
    if selected_ip != selected_base {
        return Err(error("INVALID_SUBNET", "نشانی واردشده باید آدرس شبکه باشد، نه آدرس یک دستگاه."));
    }
    if selected_prefix < interface_prefix || !ipv4_in_range(selected_base, interface_base, interface_prefix) {
        return Err(error("NETWORK_SCAN_NOT_ALLOWED", "زیرشبکهٔ انتخاب‌شده خارج از شبکهٔ رابط فعال است."));
    }
    let selected_end = Ipv4Addr::from(u32::from(selected_base) | !selected_mask);
    let interface_end = Ipv4Addr::from(u32::from(interface_base) | !mask_for(interface_prefix));
    if u32::from(selected_end) > u32::from(interface_end) || !selected_ip.is_private() {
        return Err(error("NETWORK_SCAN_NOT_ALLOWED", "بازهٔ اسکن باید داخل زیرشبکهٔ خصوصی همین رابط باشد."));
    }
    let total = (u32::from(selected_end) - u32::from(selected_base)).saturating_sub(1) as usize;
    if total == 0 || total > MAX_SCAN_HOSTS {
        return Err(error("NETWORK_SCAN_TOO_LARGE", "برای محدود ماندن جستجو، یک زیرشبکه با حداکثر ۵۱۲ دستگاه انتخاب کنید."));
    }
    let hosts = ((u32::from(selected_base) + 1)..u32::from(selected_end))
        .map(Ipv4Addr::from)
        .filter(|ip| *ip != local_ip && ip.is_private())
        .collect();
    Ok((iface, hosts, selected_base, selected_prefix))
}

fn base_candidate(id: String, name: String, transport: &str, category: &str, method: &str) -> DeviceCandidate {
    DeviceCandidate {
        id, name, manufacturer: None, model: None, ip_address: None, mac_address: None,
        detected_service: None, port: None, transport: transport.into(), category: category.into(),
        compatibility_status: "unknown".into(), discovery_method: method.into(),
        connection_status: "detected".into(), connection: None, hardware_id: None,
        serial_port: None, services: Vec::new(), notes: None,
    }
}

pub fn discover_usb_devices() -> Result<Vec<DeviceCandidate>> {
    use rusb::{Direction, TransferType};
    let context = Context::new().map_err(|_| error("USB_DEVICE_ERROR", "فهرست USB در دسترس نیست."))?;
    let devices = context.devices().map_err(|_| error("USB_DEVICE_ERROR", "دستگاه‌های USB خوانده نشدند."))?;
    let mut results = Vec::new();
    for device in devices.iter() {
        let Ok(desc) = device.device_descriptor() else { continue; };
        let opened = device.open().ok();
        let manufacturer = opened.as_ref().and_then(|h| h.read_manufacturer_string_ascii(&desc).ok());
        let product = opened.as_ref().and_then(|h| h.read_product_string_ascii(&desc).ok());
        let serial = opened.as_ref().and_then(|h| h.read_serial_number_string_ascii(&desc).ok()).filter(|s| !s.trim().is_empty());
        let mut classes = HashSet::new();
        let mut printer_connection = None;
        if let Ok(config) = device.active_config_descriptor() {
            for interface in config.interfaces() {
                for alt in interface.descriptors() {
                    classes.insert(alt.class_code());
                    if alt.class_code() == 7 {
                        for endpoint in alt.endpoint_descriptors() {
                            if endpoint.direction() == Direction::Out && endpoint.transfer_type() == TransferType::Bulk {
                                printer_connection = Some(Connection::Usb {
                                    vendor_id: desc.vendor_id(), product_id: desc.product_id(), serial: serial.clone(),
                                    bus: device.bus_number(), ports: device.port_numbers().unwrap_or_default(),
                                    interface: alt.interface_number(), endpoint: endpoint.address(), alternate: alt.setting_number(),
                                });
                                break;
                            }
                        }
                    }
                }
            }
        }
        let (category, service) = if classes.contains(&7) { ("printer", "USB Printer Class") }
            else if classes.contains(&3) { ("hid", "USB HID") }
            else if classes.contains(&2) || classes.contains(&10) { ("serial", "USB serial interface") }
            else { ("unknown", "USB device") };
        let hardware_id = format!("{:04x}:{:04x}", desc.vendor_id(), desc.product_id());
        let ports = device.port_numbers().unwrap_or_default().iter().map(u8::to_string).collect::<Vec<_>>().join(".");
        let id = format!("usb:{}:{}:{}", device.bus_number(), ports, hardware_id);
        let mut candidate = base_candidate(
            id,
            product.clone().unwrap_or_else(|| format!("USB {hardware_id}")),
            "usb", category, "usb-enumeration",
        );
        candidate.manufacturer = manufacturer;
        candidate.model = product;
        candidate.detected_service = Some(service.into());
        candidate.hardware_id = Some(hardware_id);
        candidate.services = classes.iter().map(|class| format!("USB class {class:02x}")).collect();
        candidate.connection_status = if opened.is_some() { "detected".into() } else { "permission-required".into() };
        candidate.compatibility_status = if category == "printer" { "candidate".into() } else { "unknown".into() };
        candidate.connection = printer_connection;
        candidate.notes = Some("USB descriptor only; compatibility and operation are not proven until a device-specific test.".into());
        results.push(candidate);
    }
    Ok(results)
}

pub fn discover_serial_ports() -> Result<Vec<DeviceCandidate>> {
    let ports = serialport::available_ports().map_err(|_| error("SERIAL_DISCOVERY_ERROR", "درگاه‌های سریال در دسترس نیستند."))?;
    let mut results = Vec::new();
    for port in ports {
        let mut candidate = base_candidate(
            format!("serial:{}", port.port_name),
            port.port_name.clone(), "serial", "serial", "serial-enumeration",
        );
        candidate.serial_port = Some(port.port_name.clone());
        candidate.detected_service = Some("Serial / COM port".into());
        candidate.compatibility_status = "candidate".into();
        match port.port_type {
            serialport::SerialPortType::UsbPort(info) => {
                candidate.manufacturer = info.manufacturer;
                candidate.model = info.product;
                candidate.hardware_id = Some(format!("{:04x}:{:04x}", info.vid, info.pid));
                candidate.notes = info.serial_number.map(|s| format!("شناسهٔ سریال USB: {s}"));
            }
            serialport::SerialPortType::PciPort(info) => candidate.notes = Some(format!("رابط PCI: {}", info.name)),
            serialport::SerialPortType::BluetoothPort(info) => candidate.notes = Some(format!("درگاه سریال بلوتوث: {}", info.address)),
            serialport::SerialPortType::Unknown => {}
        }
        results.push(candidate);
    }
    Ok(results)
}

pub fn discover_spooler_queues() -> Result<Vec<DeviceCandidate>> {
    Ok(printers::spooler::list()?.into_iter().map(|queue| {
        let mut candidate = base_candidate(
            format!("spooler:{}", queue.queue_name), queue.queue_name.clone(),
            "spooler", "printer", "operating-system-queue",
        );
        candidate.detected_service = Some("OS print queue".into());
        candidate.compatibility_status = "candidate".into();
        candidate.connection = Some(Connection::Spooler { queue_name: queue.queue_name });
        candidate.notes = Some("صف چاپ سیستم‌عامل شناسایی شد؛ این مورد یک دستگاه USB مستقیم نیست.".into());
        candidate
    }).collect())
}

fn service_candidate(ip: Ipv4Addr, port: u16, service: &str, category: &str, compatibility: &str) -> DeviceCandidate {
    let mut candidate = base_candidate(
        format!("network:{ip}:{port}"), format!("دستگاه شبکه · {ip}"),
        "network", category, "tcp-service-check",
    );
    candidate.ip_address = Some(ip.to_string());
    candidate.port = Some(port);
    candidate.detected_service = Some(service.into());
    candidate.compatibility_status = compatibility.into();
    candidate.connection_status = "reachable".into();
    if port == 9100 { candidate.connection = Some(Connection::Network { host: ip.to_string(), port }); }
    candidate.notes = Some("اتصال TCP فقط وجود سرویس را نشان می‌دهد؛ هویت یا سازگاری دستگاه هنوز تأیید نشده است.".into());
    candidate
}

fn wait_for_tcp_slot(rate_gate: &Mutex<Instant>, cancel: &AtomicBool, deadline: Instant) -> bool {
    loop {
        if cancel.load(Ordering::Relaxed) || Instant::now() >= deadline { return false; }
        let Ok(mut next_slot) = rate_gate.lock() else { return false; };
        let now = Instant::now();
        if now >= *next_slot {
            *next_slot = now + TCP_RATE_INTERVAL;
            return true;
        }
        let wait = (*next_slot - now).min(Duration::from_millis(10));
        drop(next_slot);
        thread::sleep(wait);
    }
}

fn scan_tcp_hosts(
    hosts: &[Ipv4Addr],
    cancel: Arc<AtomicBool>,
    on_candidate: CandidateSink,
    on_progress: ProgressSink,
) -> Vec<DeviceCandidate> {
    if hosts.is_empty() { return Vec::new(); }
    let next = AtomicUsize::new(0);
    let next = &next;
    let completed = Arc::new(AtomicUsize::new(0));
    let found = Arc::new(Mutex::new(Vec::new()));
    let rate_gate = Arc::new(Mutex::new(Instant::now()));
    let deadline = Instant::now() + SCAN_DEADLINE;
    thread::scope(|scope| {
        for _ in 0..TCP_WORKERS.min(hosts.len()) {
            let completed = completed.clone();
            let found = found.clone();
            let cancel = cancel.clone();
            let rate_gate = rate_gate.clone();
            let on_candidate = on_candidate.clone();
            let on_progress = on_progress.clone();
            scope.spawn(move || loop {
                if cancel.load(Ordering::Relaxed) || Instant::now() >= deadline { break; }
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(ip) = hosts.get(index).copied() else { break; };
                for &(port, label, category, compatibility) in TCP_SERVICES {
                    if !wait_for_tcp_slot(&rate_gate, &cancel, deadline) { break; }
                    let address = SocketAddr::from((ip, port));
                    if TcpStream::connect_timeout(&address, TCP_TIMEOUT).is_ok() {
                        let candidate = service_candidate(ip, port, label, category, compatibility);
                        found.lock().unwrap().push(candidate.clone());
                        on_candidate(candidate);
                    }
                }
                let done = completed.fetch_add(1, Ordering::Relaxed) + 1;
                if done % 12 == 0 || done == hosts.len() {
                    on_progress(DiscoveryProgress {
                        phase: "network".into(), completed: done, total: hosts.len(),
                        message: format!("بررسی ایمن {done} از {} نشانی شبکه", hosts.len()),
                    });
                }
            });
        }
    });
    let mut results = found.lock().unwrap().clone();
    results.sort_by(|a, b| a.id.cmp(&b.id));
    results
}

fn command_output(command: &str, args: &[&str]) -> Option<String> {
    let output = Command::new(command).args(args).output().ok()?;
    output.status.success().then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

fn parse_mac(text: &str) -> Option<String> {
    let clean = text.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != ':' && c != '-');
    let separators: Vec<char> = clean.chars().filter(|c| *c == ':' || *c == '-').collect();
    if clean.len() == 17 && separators.len() == 5 && clean.chars().filter(|c| c.is_ascii_hexdigit()).count() == 12 {
        Some(clean.replace('-', ":").to_ascii_lowercase())
    } else { None }
}

fn neighbor_cache() -> HashMap<Ipv4Addr, String> {
    #[cfg(target_os = "linux")]
    let text = command_output("ip", &["neigh"]).or_else(|| command_output("arp", &["-a"]));
    #[cfg(target_os = "macos")]
    let text = command_output("arp", &["-an"]);
    #[cfg(target_os = "windows")]
    let text = command_output("arp", &["-a"]);
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    let text: Option<String> = None;
    let mut out = HashMap::new();
    for line in text.unwrap_or_default().lines() {
        let fields: Vec<_> = line.split_whitespace().collect();
        let mac = fields.iter().find_map(|part| parse_mac(part));
        let ip = fields.iter().find_map(|part| {
            let clean = part.trim_matches(|c: char| !c.is_ascii_digit() && c != '.');
            clean.parse::<Ipv4Addr>().ok()
        });
        if let (Some(ip), Some(mac)) = (ip, mac) { out.insert(ip, mac); }
    }
    out
}

fn within_subnet(ip: Ipv4Addr, subnet: Ipv4Addr, prefix: u8) -> bool {
    ip.is_private() && ipv4_in_range(ip, subnet, prefix)
}

fn ssdp_candidates(
    iface: &NetworkInterfaceInfo,
    subnet: Ipv4Addr,
    prefix: u8,
    cancel: &AtomicBool,
) -> Vec<DeviceCandidate> {
    let Ok(local) = iface.local_ip.parse::<Ipv4Addr>() else { return Vec::new(); };
    let Ok(socket) = UdpSocket::bind((local, 0)) else { return Vec::new(); };
    let _ = socket.set_read_timeout(Some(Duration::from_millis(100)));
    let query = concat!(
        "M-SEARCH * HTTP/1.1\r\n",
        "HOST: 239.255.255.250:1900\r\n",
        "MAN: \"ssdp:discover\"\r\n",
        "MX: 1\r\n",
        "ST: ssdp:all\r\n\r\n"
    );
    if socket.send_to(query.as_bytes(), (Ipv4Addr::new(239, 255, 255, 250), 1900)).is_err() { return Vec::new(); }
    let until = Instant::now() + Duration::from_millis(1100);
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut buffer = [0u8; 4096];
    while Instant::now() < until && !cancel.load(Ordering::Relaxed) {
        match socket.recv_from(&mut buffer) {
            Ok((size, _)) => {
                let response = String::from_utf8_lossy(&buffer[..size]);
                let location = response.lines().find_map(|line| {
                    let (key, value) = line.split_once(':')?;
                    key.eq_ignore_ascii_case("location").then(|| value.trim())
                });
                let server = response.lines().find_map(|line| {
                    let (key, value) = line.split_once(':')?;
                    key.eq_ignore_ascii_case("server").then(|| value.trim().to_string())
                });
                let service = response.lines().find_map(|line| {
                    let (key, value) = line.split_once(':')?;
                    key.eq_ignore_ascii_case("st").then(|| value.trim().to_string())
                });
                let Some((ip, port)) = location.and_then(parse_local_url).filter(|(ip, _)| within_subnet(*ip, subnet, prefix)) else { continue; };
                let id = format!("ssdp:{ip}:{port}");
                if !seen.insert(id.clone()) { continue; }
                let mut candidate = base_candidate(id, server.clone().unwrap_or_else(|| format!("دستگاه UPnP · {ip}")), "network", "gateway", "ssdp");
                candidate.ip_address = Some(ip.to_string());
                candidate.port = Some(port);
                candidate.detected_service = service.or_else(|| Some("UPnP / SSDP".into()));
                candidate.discovery_method = "ssdp-multicast".into();
                candidate.compatibility_status = "unknown".into();
                candidate.connection_status = "detected".into();
                candidate.notes = Some("پاسخ SSDP دریافت شد؛ فقط شناسایی اولیه است و اتصال یا سازگاری را تأیید نمی‌کند.".into());
                out.push(candidate);
            }
            Err(ref e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => continue,
            Err(_) => break,
        }
    }
    out
}

fn parse_local_url(url: &str) -> Option<(Ipv4Addr, u16)> {
    let rest = url.strip_prefix("http://").or_else(|| url.strip_prefix("https://"))?;
    let authority = rest.split('/').next()?;
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) => (host, port.parse::<u16>().ok()?),
        None => (authority, if url.starts_with("https://") { 443 } else { 80 }),
    };
    Some((host.parse().ok()?, port))
}

fn encode_dns_query(service: &str) -> Vec<u8> {
    let mut out = vec![0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    for label in service.trim_end_matches('.').split('.') {
        out.push(label.len() as u8);
        out.extend_from_slice(label.as_bytes());
    }
    out.push(0);
    out.extend_from_slice(&[0, 12, 0, 1]); // PTR, IN
    out
}

fn read_dns_name(packet: &[u8], offset: &mut usize) -> Option<String> {
    let mut labels = Vec::new();
    let mut pos = *offset;
    let mut jumped = false;
    let mut jumps = 0;
    loop {
        let len = *packet.get(pos)?;
        if len == 0 {
            pos += 1;
            if !jumped { *offset = pos; }
            break;
        }
        if len & 0xc0 == 0xc0 {
            let next = *packet.get(pos + 1)?;
            let pointer = (((len & 0x3f) as usize) << 8) | next as usize;
            if !jumped { *offset = pos + 2; jumped = true; }
            pos = pointer;
            jumps += 1;
            if jumps > 24 { return None; }
        } else {
            let size = len as usize;
            pos += 1;
            let bytes = packet.get(pos..pos + size)?;
            labels.push(String::from_utf8_lossy(bytes).to_ascii_lowercase());
            pos += size;
        }
    }
    Some(labels.join("."))
}

#[derive(Default)]
struct MdnsRecords {
    ptrs: Vec<(String, String)>,
    srvs: HashMap<String, (u16, String)>,
    addresses: HashMap<String, Ipv4Addr>,
}

fn parse_mdns_response(packet: &[u8], records: &mut MdnsRecords) {
    if packet.len() < 12 { return; }
    let read_u16 = |at: usize| -> Option<u16> { Some(u16::from_be_bytes([*packet.get(at)?, *packet.get(at + 1)?])) };
    let questions = read_u16(4).unwrap_or(0) as usize;
    let answer_count = read_u16(6).unwrap_or(0) as usize;
    let authority_count = read_u16(8).unwrap_or(0) as usize;
    let additional_count = read_u16(10).unwrap_or(0) as usize;
    let mut offset = 12;
    for _ in 0..questions {
        if read_dns_name(packet, &mut offset).is_none() { return; }
        offset = offset.saturating_add(4);
        if offset > packet.len() { return; }
    }
    for _ in 0..answer_count.saturating_add(authority_count).saturating_add(additional_count) {
        let Some(owner) = read_dns_name(packet, &mut offset) else { return; };
        let Some(kind) = read_u16(offset) else { return; };
        let Some(class) = read_u16(offset + 2) else { return; };
        let Some(length) = read_u16(offset + 8).map(usize::from) else { return; };
        offset = offset.saturating_add(10);
        let Some(end) = offset.checked_add(length).filter(|end| *end <= packet.len()) else { return; };
        let rdata = offset;
        match kind {
            12 => {
                let mut cursor = rdata;
                if let Some(target) = read_dns_name(packet, &mut cursor) {
                    if owner.contains("_ipp._tcp") || owner.contains("_printer._tcp") || owner.contains("_scanner._tcp") {
                        records.ptrs.push((owner, target));
                    }
                }
            }
            33 if length >= 7 => {
                let port = u16::from_be_bytes([packet[rdata + 4], packet[rdata + 5]]);
                let mut cursor = rdata + 6;
                if let Some(target) = read_dns_name(packet, &mut cursor) { records.srvs.insert(owner, (port, target)); }
            }
            1 if length == 4 && class & 0x7fff == 1 => {
                records.addresses.insert(owner, Ipv4Addr::new(packet[rdata], packet[rdata + 1], packet[rdata + 2], packet[rdata + 3]));
            }
            _ => {}
        }
        offset = end;
    }
}

fn mdns_socket(local: Ipv4Addr) -> Option<UdpSocket> {
    use socket2::{Domain, Protocol, Socket, Type};
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).ok()?;
    socket.set_reuse_address(true).ok()?;
    let address = SocketAddr::from((Ipv4Addr::UNSPECIFIED, 5353));
    socket.bind(&address.into()).ok()?;
    socket.join_multicast_v4(&Ipv4Addr::new(224, 0, 0, 251), &local).ok()?;
    socket.set_multicast_loop_v4(false).ok()?;
    socket.set_multicast_ttl_v4(255).ok()?;
    socket.set_read_timeout(Some(Duration::from_millis(100))).ok()?;
    Some(socket.into())
}

fn mdns_candidates(iface: &NetworkInterfaceInfo, subnet: Ipv4Addr, prefix: u8, cancel: &AtomicBool) -> Vec<DeviceCandidate> {
    let Ok(local) = iface.local_ip.parse::<Ipv4Addr>() else { return Vec::new(); };
    let Some(socket) = mdns_socket(local) else { return Vec::new(); };
    for service in ["_ipp._tcp.local.", "_printer._tcp.local.", "_scanner._tcp.local."] {
        let _ = socket.send_to(&encode_dns_query(service), (Ipv4Addr::new(224, 0, 0, 251), 5353));
    }
    let until = Instant::now() + Duration::from_millis(950);
    let mut records = MdnsRecords::default();
    let mut buffer = [0u8; 9000];
    while Instant::now() < until && !cancel.load(Ordering::Relaxed) {
        match socket.recv_from(&mut buffer) {
            Ok((size, source)) => {
                let source_ip = match source.ip() { std::net::IpAddr::V4(value) => value, _ => continue };
                if !within_subnet(source_ip, subnet, prefix) { continue; }
                parse_mdns_response(&buffer[..size], &mut records);
            }
            Err(ref e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => continue,
            Err(_) => break,
        }
    }
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for (service, instance) in records.ptrs {
        let srv = records.srvs.get(&instance);
        let (port, target) = srv.cloned().unwrap_or((0, instance.clone()));
        let ip = records.addresses.get(&target).copied();
        if ip.is_some_and(|value| !within_subnet(value, subnet, prefix)) { continue; }
        let category = if service.contains("_scanner") { "scanner" } else { "printer" };
        let id = format!("mdns:{}:{}", service, instance);
        if !seen.insert(id.clone()) { continue; }
        let short_name = instance.split('.').next().unwrap_or("دستگاه mDNS").replace('-', " ");
        let mut candidate = base_candidate(id, short_name, "network", category, "mdns-ptr-srv");
        candidate.ip_address = ip.map(|addr| addr.to_string());
        candidate.port = (port != 0).then_some(port);
        candidate.detected_service = Some(service.clone());
        candidate.services.push(service.clone());
        candidate.compatibility_status = "candidate".into();
        candidate.connection_status = if ip.is_some() { "detected".into() } else { "unknown".into() };
        if category == "printer" && port == 9100 {
            if let Some(addr) = ip { candidate.connection = Some(Connection::Network { host: addr.to_string(), port }); }
        } else if category == "printer" {
            candidate.compatibility_status = "unsupported".into();
        }
        candidate.notes = Some("سرویس mDNS شناسایی شد؛ پروتکل آن باید پیش از استفاده آزمایش شود.".into());
        out.push(candidate);
    }
    out
}

/// Run bounded scans against one active private adapter. No network command is sent to targets;
/// the TCP phase performs only connection handshakes, while SSDP/mDNS use discovery queries.
pub fn discover_on_network(
    interface_id: &str,
    requested_subnet: Option<&str>,
    cancel: Arc<AtomicBool>,
    on_candidate: CandidateSink,
    on_progress: ProgressSink,
) -> Result<Vec<DeviceCandidate>> {
    let (iface, hosts, base, prefix) = validate_scan_range(interface_id, requested_subnet)?;
    on_progress(DiscoveryProgress { phase: "network".into(), completed: 0, total: hosts.len(), message: format!("جستجو فقط در {} روی {} آغاز شد", iface.subnet, iface.name) });
    let mut results = scan_tcp_hosts(&hosts, cancel.clone(), on_candidate.clone(), on_progress.clone());
    if cancel.load(Ordering::Relaxed) { return Ok(results); }
    on_progress(DiscoveryProgress { phase: "neighbors".into(), completed: 0, total: 1, message: "تکمیل شناسه‌های MAC از جدول همسایه‌های شبکه".into() });
    let neighbors = neighbor_cache();
    for candidate in &mut results {
        if let Some(ip) = candidate.ip_address.as_deref().and_then(|s| s.parse::<Ipv4Addr>().ok()) {
            candidate.mac_address = neighbors.get(&ip).cloned();
        }
    }
    for (ip, mac) in neighbors {
        if !within_subnet(ip, base, prefix) || results.iter().any(|device| device.ip_address.as_deref().and_then(|value| value.parse::<Ipv4Addr>().ok()) == Some(ip)) { continue; }
        let mut candidate = base_candidate(format!("network:{ip}:arp"), format!("دستگاه محلی · {ip}"), "network", "unknown", "arp-neighbor-cache");
        candidate.ip_address = Some(ip.to_string());
        candidate.mac_address = Some(mac);
        candidate.detected_service = Some("ARP / neighbor cache".into());
        candidate.notes = Some("نشانی MAC از جدول محلی شبکه خوانده شد؛ پروتکل و سازگاری هنوز شناسایی نشده است.".into());
        on_candidate(candidate.clone());
        results.push(candidate);
    }
    for candidate in &results {
        if cancel.load(Ordering::Relaxed) { break; }
        if candidate.mac_address.is_some() { on_candidate(candidate.clone()); }
    }
    on_progress(DiscoveryProgress { phase: "neighbors".into(), completed: 1, total: 1, message: "شناسه‌های MAC از جدول محلی بررسی شدند".into() });
    on_progress(DiscoveryProgress { phase: "ssdp".into(), completed: 0, total: 1, message: "جستجوی سرویس‌های UPnP/SSDP در شبکهٔ انتخاب‌شده".into() });
    for candidate in ssdp_candidates(&iface, base, prefix, &cancel) {
        on_candidate(candidate.clone());
        results.push(candidate);
    }
    on_progress(DiscoveryProgress { phase: "ssdp".into(), completed: 1, total: 1, message: "جستجوی UPnP/SSDP تمام شد".into() });
    if !cancel.load(Ordering::Relaxed) {
        on_progress(DiscoveryProgress { phase: "mdns".into(), completed: 0, total: 1, message: "جستجوی سرویس‌های چاپ و اسکنر با mDNS".into() });
        for candidate in mdns_candidates(&iface, base, prefix, &cancel) {
            on_candidate(candidate.clone());
            results.push(candidate);
        }
        on_progress(DiscoveryProgress { phase: "mdns".into(), completed: 1, total: 1, message: "جستجوی mDNS تمام شد".into() });
    }
    Ok(results)
}

/// Enumerate USB, serial and OS print queues without sending commands or opening a print job.
pub fn discover_local_devices() -> Vec<DeviceCandidate> {
    let mut results = Vec::new();
    for result in [discover_usb_devices(), discover_serial_ports(), discover_spooler_queues()] {
        match result { Ok(items) => results.extend(items), Err(e) => tracing::warn!("local discovery source unavailable: {}", e.code) }
    }
    results
}

pub fn test_network_candidate(candidate: &DeviceCandidate) -> Result<String> {
    let ip: Ipv4Addr = candidate.ip_address.as_deref().ok_or_else(|| error("DEVICE_NOT_TESTABLE", "این دستگاه نشانی IPv4 قابل آزمایش ندارد."))?
        .parse().map_err(|_| error("INVALID_DEVICE_ADDRESS", "نشانی دستگاه معتبر نیست."))?;
    let on_local_interface = network_interfaces()?.iter().any(|iface| {
        if !iface.scan_allowed { return false; }
        let Some((base, prefix)) = iface.subnet.split_once('/') else { return false; };
        match (base.parse::<Ipv4Addr>(), prefix.parse::<u8>()) {
            (Ok(base), Ok(prefix)) => ipv4_in_range(ip, base, prefix),
            _ => false,
        }
    });
    if !ip.is_private() || !on_local_interface { return Err(error("NETWORK_SCAN_NOT_ALLOWED", "فقط دستگاهی روی زیرشبکهٔ خصوصیِ متصل به این دستگاه قابل آزمایش است.")); }
    let port = candidate.port.ok_or_else(|| error("DEVICE_NOT_TESTABLE", "پورت سرویس شناسایی نشده است."))?;
    if !TCP_SERVICES.iter().any(|(allowed, ..)| *allowed == port) { return Err(error("PORT_NOT_ALLOWED", "این پورت جزو سرویس‌های محدود و پشتیبانی‌شدهٔ جستجو نیست.")); }
    if port == 502 { return test_modbus_identity(ip, port); }
    let mut stream = TcpStream::connect_timeout(&SocketAddr::from((ip, port)), Duration::from_millis(700))
        .map_err(|_| error("DEVICE_UNREACHABLE", "اتصال به دستگاه برقرار نشد."))?;
    if port == 9100 {
        // Only after the user presses Test: ESC/POS DLE EOT is a read-only real-time status query.
        use std::io::{Read, Write};
        stream.set_read_timeout(Some(Duration::from_millis(700))).ok();
        stream.set_write_timeout(Some(Duration::from_millis(400))).ok();
        stream.write_all(&[0x10, 0x04, 0x01]).map_err(|_| error("PRINTER_IDENTITY_UNVERIFIED", "فرمان وضعیت ESC/POS ارسال نشد."))?;
        let mut status = [0u8; 1];
        stream.read_exact(&mut status).map_err(|_| error("PRINTER_IDENTITY_UNVERIFIED", "پورت پاسخ داد، اما وضعیت ESC/POS را تأیید نکرد. دستگاه را دستی پیکربندی و جداگانه آزمایش کنید."))?;
        return Ok(format!("پاسخ وضعیت ESC/POS دریافت شد (0x{:02x})؛ سازگاری پروتکل شناسایی شد.", status[0]));
    }
    Ok(format!("پاسخ TCP از {ip}:{port} دریافت شد؛ هویت پروتکل هنوز تأیید نشده است."))
}

/// Explicit, user-initiated Modbus/TCP Read Device Identification (function 43/14). Discovery
/// never invokes this function. The request is read-only and bounded to one 900 ms exchange.
pub fn test_modbus_identity(ip: Ipv4Addr, port: u16) -> Result<String> {
    if !ip.is_private() || port != 502 { return Err(error("NETWORK_SCAN_NOT_ALLOWED", "آزمایش Modbus فقط روی درگاه ۵۰۲ شبکهٔ خصوصی مجاز است.")); }
    let mut stream = TcpStream::connect_timeout(&SocketAddr::from((ip, port)), Duration::from_millis(700))
        .map_err(|_| error("DEVICE_UNREACHABLE", "Modbus TCP پاسخ نمی‌دهد."))?;
    stream.set_read_timeout(Some(Duration::from_millis(900))).ok();
    stream.set_write_timeout(Some(Duration::from_millis(500))).ok();
    // Transaction 1, protocol 0, length 5, unit 0xff, MEI 0x0e, read basic identity.
    let request = [0x00, 0x01, 0x00, 0x00, 0x00, 0x05, 0x01, 0x2b, 0x0e, 0x01, 0x00];
    use std::io::{Read, Write};
    stream.write_all(&request).map_err(|_| error("MODBUS_TEST_FAILED", "درخواست شناسایی Modbus ارسال نشد."))?;
    let mut header = [0u8; 7];
    stream.read_exact(&mut header).map_err(|_| error("MODBUS_NOT_IDENTIFIED", "دستگاه به درخواست شناسایی Modbus پاسخ نداد."))?;
    let length = u16::from_be_bytes([header[4], header[5]]) as usize;
    if header[0] != 0 || header[1] != 1 || header[2] != 0 || header[3] != 0 || header[6] != 1 || !(3..=254).contains(&length) { return Err(error("MODBUS_INVALID_RESPONSE", "پاسخ Modbus معتبر نبود.")); }
    let mut body = vec![0u8; length - 1];
    stream.read_exact(&mut body).map_err(|_| error("MODBUS_INVALID_RESPONSE", "پاسخ شناسایی Modbus ناقص بود."))?;
    if body.len() < 7 || body[0] != 0x2b || body[1] != 0x0e { return Err(error("MODBUS_NOT_IDENTIFIED", "دستگاه پروتکل شناسایی Modbus را تأیید نکرد.")); }
    let objects = *body.get(6).ok_or_else(|| error("MODBUS_INVALID_RESPONSE", "فهرست شناسه‌های Modbus ناقص بود."))? as usize;
    let mut offset = 7;
    let mut identity = Vec::new();
    for _ in 0..objects {
        if offset + 2 > body.len() { break; }
        let object_id = body[offset];
        let size = body[offset + 1] as usize;
        offset += 2;
        let Some(value) = body.get(offset..offset + size) else { break; };
        if [0, 1, 2, 3, 4, 5, 6, 7].contains(&object_id) {
            let text = String::from_utf8_lossy(value).trim().to_string();
            if !text.is_empty() { identity.push(text); }
        }
        offset += size;
    }
    if identity.is_empty() { Ok("پاسخ معتبر شناسایی Modbus دریافت شد؛ سازنده/مدل اعلام نشد.".into()) }
    else { Ok(format!("دستگاه Modbus شناسایی شد: {}", identity.join(" · "))) }
}

pub fn test_usb_candidate(candidate: &DeviceCandidate) -> Result<String> {
    let current = discover_usb_devices()?;
    if current.iter().any(|item| item.id == candidate.id) {
        Ok("دستگاه USB هنوز متصل است؛ کلاس و سازگاری عملیاتی باید جداگانه تأیید شود.".into())
    } else { Err(error("DEVICE_DISCONNECTED", "دستگاه USB دیگر متصل نیست.")) }
}

pub fn test_serial_candidate(candidate: &DeviceCandidate) -> Result<String> {
    let port = candidate.serial_port.as_deref().ok_or_else(|| error("DEVICE_NOT_TESTABLE", "درگاه سریال شناسایی نشده است."))?;
    if !serialport::available_ports().map_err(|_| error("SERIAL_DISCOVERY_ERROR", "فهرست درگاه‌های سریال خوانده نشد."))?.iter().any(|item| item.port_name == port) {
        return Err(error("DEVICE_DISCONNECTED", "درگاه سریال دیگر در دسترس نیست."));
    }
    serialport::new(port, 9600).timeout(Duration::from_millis(250)).open()
        .map(|_| "درگاه باز شد؛ هیچ داده یا فرمانی ارسال نشد و پروتکل ترازو هنوز تأیید نشده است.".into())
        .map_err(|_| error("SERIAL_PORT_BUSY", "درگاه سریال باز نشد؛ ممکن است برنامهٔ دیگری از آن استفاده کند."))
}

pub async fn discover_bluetooth(cancel: Arc<AtomicBool>, on_candidate: CandidateSink, on_progress: ProgressSink) -> Result<usize> {
    let manager = Manager::new().await.map_err(|_| error("BLUETOOTH_UNAVAILABLE", "مدیر بلوتوث در این سیستم‌عامل در دسترس نیست."))?;
    let adapters = manager.adapters().await.map_err(|_| error("BLUETOOTH_UNAVAILABLE", "آداپتر بلوتوث خوانده نشد."))?;
    if adapters.is_empty() { return Err(error("BLUETOOTH_ADAPTER_NOT_FOUND", "آداپتر بلوتوث پیدا نشد.")); }
    let mut active = Vec::new();
    for adapter in adapters {
        if adapter.start_scan(ScanFilter::default()).await.is_ok() { active.push(adapter); }
    }
    if active.is_empty() { return Err(error("BLUETOOTH_SCAN_FAILED", "اسکن BLE شروع نشد؛ وضعیت آداپتر و مجوزهای سیستم را بررسی کنید.")); }
    on_progress(DiscoveryProgress { phase: "bluetooth".into(), completed: 0, total: 5, message: "جستجوی Bluetooth Low Energy؛ هنوز به دستگاهی متصل نمی‌شویم".into() });
    for second in 1..=5 {
        if cancel.load(Ordering::Relaxed) { break; }
        tokio::time::sleep(Duration::from_secs(1)).await;
        on_progress(DiscoveryProgress { phase: "bluetooth".into(), completed: second, total: 5, message: format!("جستجوی BLE · {second} از ۵ ثانیه") });
    }
    let mut seen = HashSet::new();
    let mut count = 0;
    for adapter in &active {
        if let Ok(peripherals) = adapter.peripherals().await {
            for peripheral in peripherals {
                let address = peripheral.address().to_string();
                if !seen.insert(address.clone()) { continue; }
                let properties = peripheral.properties().await.ok().flatten();
                let name = properties.as_ref().and_then(|p| p.local_name.clone()).unwrap_or_else(|| "دستگاه Bluetooth LE".into());
                let services = properties.as_ref().map(|p| p.services.iter().map(ToString::to_string).collect()).unwrap_or_default();
                let mut candidate = base_candidate(format!("ble:{address}"), name, "bluetooth-le", "unknown", "ble-advertisement");
                candidate.mac_address = Some(address.clone());
                candidate.detected_service = services.first().cloned().or_else(|| Some("Bluetooth LE advertisement".into()));
                candidate.services = services;
                candidate.connection_status = "detected".into();
                candidate.notes = Some("فقط اعلان BLE دیده شده است؛ جفت‌سازی، اتصال و عملیات دستگاه نیاز به تأیید جداگانه دارد. اسکن Bluetooth Classic در این نسخه فعال نیست.".into());
                on_candidate(candidate);
                count += 1;
            }
        }
    }
    for adapter in active { let _ = adapter.stop_scan().await; }
    Ok(count)
}

pub async fn test_bluetooth_candidate(candidate: &DeviceCandidate) -> Result<String> {
    let expected = candidate.mac_address.as_deref().ok_or_else(|| error("DEVICE_NOT_TESTABLE", "شناسهٔ BLE موجود نیست."))?;
    let manager = Manager::new().await.map_err(|_| error("BLUETOOTH_UNAVAILABLE", "مدیر بلوتوث در دسترس نیست."))?;
    for adapter in manager.adapters().await.map_err(|_| error("BLUETOOTH_UNAVAILABLE", "آداپتر بلوتوث خوانده نشد."))? {
        if let Ok(peripherals) = adapter.peripherals().await {
            for peripheral in peripherals {
                if peripheral.address().to_string() != expected { continue; }
                peripheral.connect().await.map_err(|_| error("BLUETOOTH_CONNECT_FAILED", "اتصال BLE برقرار نشد."))?;
                let service_count = if peripheral.discover_services().await.is_ok() { peripheral.services().len() } else { 0 };
                let _ = peripheral.disconnect().await;
                return Ok(format!("اتصال BLE و کشف {service_count} سرویس انجام شد؛ هیچ characteristic خوانده یا نوشته نشد."));
            }
        }
    }
    Err(error("DEVICE_DISCONNECTED", "دستگاه BLE دیگر در دسترس نیست؛ دوباره اسکن کنید."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn network_discovery_requires_an_explicit_subnet() {
        let error = validate_scan_range("unused|192.168.1.2", None).unwrap_err();
        assert_eq!(error.code, "DISCOVERY_REQUIRES_SELECTION");
    }

    #[test]
    fn subnet_masks_are_contiguous_and_correct() {
        assert_eq!(prefix_from_mask(Ipv4Addr::new(255, 255, 255, 0)), Some(24));
        assert_eq!(prefix_from_mask(Ipv4Addr::new(255, 255, 254, 0)), Some(23));
        assert_eq!(prefix_from_mask(Ipv4Addr::new(255, 0, 255, 0)), None);
    }

    #[test]
    fn dns_names_follow_compression_pointers() {
        let mut packet = vec![0u8; 24];
        packet[12..22].copy_from_slice(&[3, b'f', b'o', b'o', 4, b't', b'e', b's', b't', 0]);
        packet[22..24].copy_from_slice(&[0xc0, 12]);
        let mut cursor = 22;
        assert_eq!(read_dns_name(&packet, &mut cursor).as_deref(), Some("foo.test"));
        assert_eq!(cursor, 24);
    }

    #[test]
    fn local_urls_reject_non_literal_hosts() {
        assert_eq!(parse_local_url("http://192.168.1.10:8080/desc"), Some((Ipv4Addr::new(192, 168, 1, 10), 8080)));
        assert_eq!(parse_local_url("http://example.com/desc"), None);
    }

    #[test]
    fn modbus_query_is_scoped_to_private_port_502() {
        assert!(test_modbus_identity(Ipv4Addr::new(8, 8, 8, 8), 502).is_err());
        assert!(test_modbus_identity(Ipv4Addr::new(192, 168, 1, 2), 80).is_err());
    }
}
