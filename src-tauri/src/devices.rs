//! Unified device model (Device Registry view).
//!
//! Every transport — USB, LAN/TCP, OS spooler, Bluetooth Classic, BLE — presents its printer
//! through the same `DeviceInfo` shape so the UI, diagnostics and future mobile clients never
//! branch on connection specifics. `DeviceInfo` is a *derived view* over the persisted
//! [`Printer`] profile plus its live status: the stored profile stays the single source of
//! truth (existing rows keep working unchanged), while identity/dedup rules live here.
//!
//! Dedup rule: a physical device is identified by its hardware identity, not by which
//! discovery mechanism found it. The same Bluetooth printer seen by a Classic scan and a BLE
//! scan, or the same network printer seen by subnet scan and manual entry, maps to one key.

use serde::Serialize;

use crate::{
    connection_manager::{classify_error_code, FailureKind},
    printers::{Connection, Printer},
};

/// The eight connection states every printer can be in. The legacy five-value wire `status`
/// (`online/offline/unknown/busy/error`) is still published for older clients; this richer
/// state is additive (`connectionState` in `printers.list`) and is what the desktop UI shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConnectionState {
    Connected,
    Disconnected,
    Connecting,
    PairingRequired,
    PermissionRequired,
    Unavailable,
    Error,
    Reconnecting,
}

impl ConnectionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Connected => "connected",
            Self::Disconnected => "disconnected",
            Self::Connecting => "connecting",
            Self::PairingRequired => "pairingRequired",
            Self::PermissionRequired => "permissionRequired",
            Self::Unavailable => "unavailable",
            Self::Error => "error",
            Self::Reconnecting => "reconnecting",
        }
    }

    /// Map a legacy transport status (and, when known, the last error code) to a state.
    /// A transport probe only ever says online/offline/unknown, and `busy` comes from the
    /// queue worker; pairing/permission detail comes from the last classified failure.
    pub fn from_status(status: &str, last_error_code: Option<&str>) -> Self {
        match status {
            "online" => Self::Connected,
            "busy" => Self::Connecting,
            "offline" => Self::Disconnected,
            "error" => match last_error_code.map(classify_error_code) {
                Some(FailureKind::PermissionRequired) => Self::PermissionRequired,
                Some(FailureKind::PairingRequired) => Self::PairingRequired,
                _ => Self::Error,
            },
            _ => Self::Unavailable,
        }
    }
}

/// Normalize a hardware identifier for comparison: `AA:BB:CC`, `AA-BB-CC` and `aabbcc`
/// all become `AABBCC`. Applied to Bluetooth addresses and similar identifiers everywhere,
/// including the frontend mirror of this rule.
pub fn normalize_hardware_id(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

/// Stable dedup key for a connection. Two profiles/discoveries with the same key are the
/// same physical device reached the same way; different keys may still be intentionally
/// different profiles (e.g. one printer available over both LAN and spooler).
pub fn hardware_key(connection: &Connection) -> String {
    match connection {
        Connection::Network { host, port } => format!("network:{host}:{port}"),
        Connection::Spooler { queue_name } => {
            format!("spooler:{}", normalize_hardware_id(queue_name))
        }
        Connection::Usb { vendor_id, product_id, serial, bus, ports, .. } => {
            let identity = match serial {
                Some(s) if !s.trim().is_empty() => normalize_hardware_id(s),
                _ => {
                    let path: Vec<String> = ports.iter().map(u8::to_string).collect();
                    format!("bus{bus}/{}", path.join("."))
                }
            };
            format!("usb:{vendor_id:04x}:{product_id:04x}:{identity}")
        }
        Connection::BluetoothClassic { address, device_path, .. } => {
            let normalized = normalize_hardware_id(address);
            if normalized.is_empty() {
                format!("bluetoothClassic:{}", device_path.trim().to_ascii_lowercase())
            } else {
                format!("bluetoothClassic:{normalized}")
            }
        }
        Connection::Ble { peripheral_id, address, .. } => {
            let identity = address
                .as_deref()
                .map(normalize_hardware_id)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| normalize_hardware_id(peripheral_id));
            format!("bluetoothLe:{identity}")
        }
    }
}

/// Heuristic only: does this discovered name/identifier look like a printer? Used to order
/// and badge discovery results. It never *filters* devices out and never claims a device is
/// a printer — final confirmation is always a verified test print.
pub fn looks_like_printer(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    const HINTS: [&str; 12] = [
        "printer", "print", "pos-", "pos_", "thermal", "receipt", "escpos", "xprinter",
        "sunmi", "dejiang", "rongta", "58mm",
    ];
    HINTS.iter().any(|h| lower.contains(h))
}

/// The unified, connection-agnostic device view published to clients.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    /// Transport kind: `network`, `spooler`, `usb`, `bluetoothClassic`, `bluetoothLe`.
    pub connection_type: &'static str,
    /// Platform identifier as the OS knows the device (queue name, host, USB path,
    /// serial device path, BLE peripheral id).
    pub platform_id: String,
    /// Normalized hardware identifier used for dedup (`hardware_key` without the kind prefix
    /// rules applied by callers that need raw identity).
    pub hardware_id: String,
    pub connection_state: &'static str,
    /// Command protocols this transport can carry. Rendering always produces ESC/POS bytes;
    /// raw passthrough additionally requires the local operator gates (enforced in `State`).
    pub supported_protocols: Vec<&'static str>,
}

/// Build the unified device view for a stored profile and its current legacy status.
pub fn device_info(printer: &Printer, status: &str) -> DeviceInfo {
    let (manufacturer, model, platform_id, protocols): (
        Option<String>,
        Option<String>,
        String,
        Vec<&'static str>,
    ) = match &printer.connection {
        Connection::Network { host, .. } => (
            None,
            None,
            host.clone(),
            vec!["escpos", "rawTcp9100"],
        ),
        Connection::Spooler { queue_name } => (
            None,
            None,
            queue_name.clone(),
            vec!["escpos", "osSpoolerRaw"],
        ),
        Connection::Usb { vendor_id, product_id, serial, .. } => (
            None,
            None,
            format!(
                "{vendor_id:04x}:{product_id:04x}{}",
                serial.as_deref().map(|s| format!(":{s}")).unwrap_or_default()
            ),
            vec!["escpos"],
        ),
        Connection::BluetoothClassic { name, device_path, .. } => (
            None,
            name.clone(),
            device_path.clone(),
            vec!["escpos"],
        ),
        Connection::Ble { peripheral_id, name, .. } => (
            None,
            name.clone(),
            peripheral_id.clone(),
            vec!["escpos"],
        ),
    };
    DeviceInfo {
        id: printer.id.clone(),
        name: printer.name.clone(),
        manufacturer,
        model,
        connection_type: printer.connection.kind(),
        platform_id,
        hardware_id: hardware_key(&printer.connection),
        connection_state: ConnectionState::from_status(status, None).as_str(),
        supported_protocols: protocols,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bluetooth_addresses_dedupe_across_formats() {
        let a = Connection::BluetoothClassic {
            address: "AA:BB:CC:DD:EE:FF".into(),
            name: None,
            device_path: "COM5".into(),
        };
        let b = Connection::BluetoothClassic {
            address: "aa-bb-cc-dd-ee-ff".into(),
            name: Some("POS-80".into()),
            device_path: "COM7".into(),
        };
        assert_eq!(hardware_key(&a), hardware_key(&b));
    }

    #[test]
    fn spooler_queues_dedupe_case_insensitively() {
        let a = Connection::Spooler { queue_name: "POS-80".into() };
        let b = Connection::Spooler { queue_name: "pos-80".into() };
        assert_eq!(hardware_key(&a), hardware_key(&b));
    }

    #[test]
    fn status_maps_to_connection_state() {
        assert_eq!(ConnectionState::from_status("online", None), ConnectionState::Connected);
        assert_eq!(ConnectionState::from_status("busy", None), ConnectionState::Connecting);
        assert_eq!(ConnectionState::from_status("offline", None), ConnectionState::Disconnected);
        assert_eq!(ConnectionState::from_status("unknown", None), ConnectionState::Unavailable);
        assert_eq!(
            ConnectionState::from_status("error", Some("BLUETOOTH_PAIRING_REQUIRED")),
            ConnectionState::PairingRequired
        );
        assert_eq!(
            ConnectionState::from_status("error", Some("USB_ACCESS_DENIED")),
            ConnectionState::PermissionRequired
        );
    }

    #[test]
    fn printer_name_heuristic_is_only_a_hint() {
        assert!(looks_like_printer("XPrinter XP-80C"));
        assert!(looks_like_printer("POS-58 Thermal"));
        assert!(!looks_like_printer("WH-1000XM5 headset"));
    }
}
