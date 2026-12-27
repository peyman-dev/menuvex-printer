//! Bluetooth Classic (SPP/RFCOMM) adapter.
//!
//! Reality check that shapes this module: there is no single portable Rust API for
//! "open an RFCOMM socket to address X". What every desktop OS *does* provide is the same
//! contract — after the user pairs the printer in OS settings, the OS creates a virtual
//! serial port for SPP. Writing ESC/POS bytes to that port is the supported, honest
//! integration point (and the same one vendor POS software uses). Pairing is therefore
//! owned by the OS; the agent enumerates the resulting ports and never fakes a pairing
//! state of its own.

use crate::error::{AgentError, Result};

/// Enumerate OS-paired SPP serial devices.
#[cfg(feature = "bluetooth")]
pub fn discover() -> Result<Vec<super::DiscoveredBluetooth>> {
    let ports = serialport::available_ports().map_err(|_| {
        AgentError::new(
            "BLUETOOTH_ADAPTER_ERROR",
            "Bluetooth/serial ports could not be enumerated on this system",
        )
    })?;
    let mut out = Vec::new();
    for info in ports {
        // `BluetoothPort` is reported by Windows/macOS for paired SPP devices. Linux rfcomm
        // bindings show up as plain serial devices named /dev/rfcommN.
        let is_bluetooth = matches!(info.port_type, serialport::SerialPortType::BluetoothPort)
            || info.port_name.starts_with("/dev/rfcomm");
        if !is_bluetooth {
            continue;
        }
        // The serial API does not expose the peer MAC; the port path is the stable handle
        // the OS gives us, so it doubles as the displayed address until a profile is saved.
        out.push(super::DiscoveredBluetooth::new(
            info.port_name.clone(),
            Some(info.port_name.clone()),
            None,
            "bluetoothClassic".to_string(),
            Some(info.port_name.clone()),
            None,
            None,
            Vec::new(),
        ));
    }
    tracing::info!(
        target: "bluetooth",
        event = "BLUETOOTH_CLASSIC_DISCOVERED",
        count = out.len(),
        "paired Bluetooth Classic serial ports enumerated"
    );
    Ok(out)
}

#[cfg(not(feature = "bluetooth"))]
pub fn discover() -> Result<Vec<super::DiscoveredBluetooth>> {
    Err(super::feature_disabled("Bluetooth Classic discovery"))
}

/// Stream ESC/POS bytes to an OS-paired SPP serial port.
#[cfg(feature = "bluetooth")]
pub fn send(device_path: &str, bytes: &[u8]) -> Result<()> {
    use std::{io::Write, time::Duration};
    let mut port = serialport::new(device_path, 115_200)
        .timeout(Duration::from_secs(2))
        .open()
        .map_err(|error| {
            tracing::warn!(
                target: "bluetooth",
                event = "BLUETOOTH_CLASSIC_OPEN_FAILED",
                device_path = %device_path,
                error = %error,
                "could not open the paired Bluetooth serial port"
            );
            let mut e = AgentError::retry("BLUETOOTH_SERIAL_OPEN_FAILED");
            e.message = format!(
                "The paired Bluetooth serial port {device_path} could not be opened. Re-pair the printer in the OS Bluetooth settings if this persists."
            );
            e
        })?;
    for chunk in bytes.chunks(4 * 1024) {
        port.write_all(chunk).map_err(|_| AgentError::uncertain())?;
    }
    port.flush().map_err(|_| AgentError::uncertain())?;
    Ok(())
}

#[cfg(not(feature = "bluetooth"))]
pub fn send(_device_path: &str, _bytes: &[u8]) -> Result<()> {
    Err(super::feature_disabled("Bluetooth Classic printing"))
}

/// Presence probe for the status monitor: the port must still be enumerated by the OS.
/// (Opening the port just to probe could disturb a real print job, so we never do that.)
#[cfg(feature = "bluetooth")]
pub fn present(device_path: &str) -> bool {
    #[cfg(unix)]
    {
        if std::path::Path::new(device_path).exists() {
            return true;
        }
    }
    serialport::available_ports()
        .map(|ports| ports.iter().any(|p| p.port_name == device_path))
        .unwrap_or(false)
}

#[cfg(not(feature = "bluetooth"))]
pub fn present(_device_path: &str) -> bool {
    false
}
