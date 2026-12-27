//! Universal Bluetooth support.
//!
//! Two different radio protocols, two different adapters — never one code path pretending
//! to be both:
//!
//! * **Bluetooth Classic (SPP/RFCOMM)** — [`classic`]: after the *operating system* pairs
//!   the printer, SPP devices appear as serial ports (virtual COM on Windows, `/dev/rfcommN`
//!   on Linux, `/dev/cu.*` on macOS). The adapter enumerates those ports and streams bytes
//!   to the selected one. Pairing itself is never bypassed or faked by the agent.
//! * **Bluetooth LE (GATT)** — [`ble`]: discovery, connection and characteristic writes via
//!   `btleplug`, with a bounded scan cache so status probes do not re-scan constantly.
//!
//! Both live behind the opt-in `bluetooth` Cargo feature (the same pattern as direct USB
//! via `libusb`): without it, discovery/printing return one clear
//! `BLUETOOTH_FEATURE_DISABLED` error instead of silently pretending to work.

pub mod ble;
pub mod classic;
pub mod platform;

use std::collections::HashSet;

use serde::Serialize;

use crate::{
    devices::{looks_like_printer, normalize_hardware_id},
    error::{AgentError, Result},
};

/// One Bluetooth device found by discovery. `kind` is `bluetoothClassic` or `bluetoothLe`.
/// `likely_printer` is a display hint only (name heuristic) — see `devices::looks_like_printer`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredBluetooth {
    /// Best available hardware address (MAC when the platform exposes it, else the
    /// platform identifier). Never used as proof of printer capability.
    pub address: String,
    pub name: Option<String>,
    pub manufacturer: Option<String>,
    pub kind: String,
    /// Classic only: serial device path to open (e.g. `COM5`, `/dev/rfcomm0`).
    pub device_path: Option<String>,
    /// BLE only: btleplug peripheral identifier for reconnection.
    pub peripheral_id: Option<String>,
    pub rssi: Option<i16>,
    /// BLE only: advertised service UUIDs (empty for Classic).
    pub service_uuids: Vec<String>,
    pub likely_printer: bool,
}

impl DiscoveredBluetooth {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        address: String,
        name: Option<String>,
        manufacturer: Option<String>,
        kind: String,
        device_path: Option<String>,
        peripheral_id: Option<String>,
        rssi: Option<i16>,
        service_uuids: Vec<String>,
    ) -> Self {
        let likely_printer = name.as_deref().map(looks_like_printer).unwrap_or(false)
            || service_uuids
                .iter()
                .any(|u| looks_like_printer(u) || u.eq_ignore_ascii_case("0000ff00-0000-1000-8000-00805f9b34fb"));
        Self {
            address,
            name,
            manufacturer,
            kind,
            device_path,
            peripheral_id,
            rssi,
            service_uuids,
            likely_printer,
        }
    }

    /// Dedup identity: same physical radio seen by both scanners collapses to one entry.
    fn dedup_key(&self) -> String {
        let raw = if self.address.trim().is_empty() {
            self.device_path
                .as_deref()
                .or(self.peripheral_id.as_deref())
                .unwrap_or("")
                .to_string()
        } else {
            self.address.clone()
        };
        format!("{}:{}", self.kind, normalize_hardware_id(&raw))
    }
}

/// Feature-disabled error shared by both adapters (mirrors the libusb pattern).
pub fn feature_disabled(what: &str) -> AgentError {
    AgentError::new(
        "BLUETOOTH_FEATURE_DISABLED",
        &format!(
            "{what} is not included in this build. Use a spooler, USB or network printer, or rebuild with --features bluetooth."
        ),
    )
}

/// Remove duplicates while preserving discovery order (Classic first, then BLE).
pub fn dedupe(mut devices: Vec<DiscoveredBluetooth>) -> Vec<DiscoveredBluetooth> {
    let mut seen: HashSet<String> = HashSet::new();
    devices.retain(|d| seen.insert(d.dedup_key()));
    devices
}

/// Run both scanners. If one adapter is unavailable/broken, the other's results are still
/// returned — a missing BLE stack must not hide paired Classic printers. Only when *both*
/// fail is the Classic error surfaced (it carries the actionable feature-disabled text).
pub fn discover() -> Result<Vec<DiscoveredBluetooth>> {
    match (classic::discover(), ble::discover()) {
        (Ok(classic), Ok(ble)) => Ok(dedupe([classic, ble].concat())),
        (Ok(classic), Err(_)) => Ok(dedupe(classic)),
        (Err(_), Ok(ble)) => Ok(dedupe(ble)),
        (Err(error), Err(_)) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dedupe_collapses_same_address_different_formatting() {
        let a = DiscoveredBluetooth::new(
            "AA:BB:CC:DD:EE:FF".into(),
            None,
            None,
            "bluetoothLe".into(),
            None,
            Some("id-1".into()),
            None,
            vec![],
        );
        let b = DiscoveredBluetooth::new(
            "aa-bb-cc-dd-ee-ff".into(),
            None,
            None,
            "bluetoothLe".into(),
            None,
            Some("id-2".into()),
            None,
            vec![],
        );
        assert_eq!(dedupe(vec![a, b]).len(), 1);
    }
}
