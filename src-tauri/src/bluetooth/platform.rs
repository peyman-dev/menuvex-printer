//! Per-platform Bluetooth capability reporting for the Diagnostics page.
//!
//! Honesty rule: this reports what *this build on this OS* can really do. Bluetooth Classic
//! always goes through OS pairing + a virtual serial port; BLE goes through btleplug where
//! compiled in. iOS in particular restricts Classic SPP and background BLE — noted, not
//! hidden behind a generic "supported" claim.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothSupport {
    pub classic_supported: bool,
    pub classic_detail: String,
    pub ble_supported: bool,
    pub ble_detail: String,
    /// Short OS name this answer was computed for.
    pub os: &'static str,
}

pub fn support() -> BluetoothSupport {
    let compiled = cfg!(feature = "bluetooth");
    let os = crate::platform::os_name();
    let classic_detail = match os {
        "windows" => "Bluetooth Classic (SPP): after pairing in Windows Bluetooth settings the printer appears as a virtual COM port; the agent streams ESC/POS bytes to that port.".to_string(),
        "macos" => "Bluetooth Classic (SPP): after pairing in macOS Bluetooth settings the printer appears as a /dev/cu.* serial device; the agent streams ESC/POS bytes to it.".to_string(),
        "linux" => "Bluetooth Classic (SPP): requires OS pairing plus a BlueZ rfcomm binding (/dev/rfcommN). The agent enumerates paired SPP serial devices; it does not create kernel rfcomm bindings itself.".to_string(),
        "android" => "Android is not a desktop build target of this agent yet; see docs/universal-platform.md (mobile readiness).".to_string(),
        "ios" => "iOS only exposes Bluetooth Classic to system accessory protocols; arbitrary SPP printers cannot be reached. BLE is the supported path on iOS when a mobile build exists.".to_string(),
        _ => "Bluetooth Classic serial enumeration is not available for this OS in this build.".to_string(),
    };
    let ble_detail = if compiled {
        match os {
            "windows" | "macos" | "linux" => {
                "Bluetooth LE: bounded discovery scans, GATT connection and writes to the printer characteristic (btleplug)."
                    .to_string()
            }
            _ => "Bluetooth LE support depends on the platform Bluetooth stack of the target OS.".to_string(),
        }
    } else {
        "Bluetooth LE is not compiled into this build (rebuild with --features bluetooth).".to_string()
    };
    BluetoothSupport {
        classic_supported: compiled && matches!(os, "windows" | "macos" | "linux"),
        classic_detail,
        ble_supported: compiled && matches!(os, "windows" | "macos" | "linux"),
        ble_detail,
        os,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn support_always_explains_itself() {
        let s = support();
        assert!(!s.classic_detail.is_empty());
        assert!(!s.ble_detail.is_empty());
        assert!(!s.os.is_empty());
    }
}
