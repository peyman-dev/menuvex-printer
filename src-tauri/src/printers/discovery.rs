//! Printer discovery entry points.
//!
//! * [`discover`] — USB printer-class devices. With the `libusb` feature (part of the
//!   default desktop build since v2.0.5) this enumerates descriptors and *opens* each
//!   candidate, so `accessible` is truthful. Without it, Linux still lists USB printer-class
//!   devices from sysfs (`/sys/bus/usb/devices`) but honestly reports them as **detected,
//!   not accessible** — detection alone never claims printing works.
//! * [`discover_all`] — one bounded, parallel sweep across every transport (USB, LAN
//!   9100 scan, installed OS queues, Bluetooth) for the Home screen. A failing transport
//!   degrades to an empty list plus its error; it never hides the other transports' results.
use serde::Serialize;
use std::path::Path;
use crate::{
    error::{AgentError, Result},
    printers::{
        network::DiscoveredNetwork, Connection,
    },
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredUsb {
    pub connection: Connection,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
    pub accessible: bool,
    pub access_error: Option<AgentError>,
}

/// The exact error a build without the `libusb` feature reports. The desktop UI maps this
/// code to a localized explanation + recovery steps; the message stays technical.
pub fn feature_disabled_error() -> AgentError {
    AgentError::new(
        "LIBUSB_FEATURE_DISABLED",
        "Direct USB support is disabled in this build. Use an installed print queue or network printer, or rebuild with --features libusb.",
    )
}

#[cfg(feature = "libusb")]
pub use super::usb::discover;

#[cfg(not(feature = "libusb"))]
pub fn discover() -> Result<Vec<DiscoveredUsb>> {
    if cfg!(target_os = "linux") {
        // Linux exposes enough of the USB tree in sysfs to *identify* printer-class devices
        // without any USB library. We deliberately do not claim access: sending bytes still
        // needs the libusb transport or the OS/CUPS queue path.
        let found = discover_sysfs_at(Path::new("/sys/bus/usb/devices"));
        tracing::info!(
            target: "usb",
            event = "USB_DISCOVERY_VIA_SYSFS",
            count = found.len(),
            "direct USB transport is not compiled in; devices listed from the system USB tree as detected-but-not-accessible"
        );
        Ok(found)
    } else {
        tracing::info!(
            target: "usb",
            event = "USB_DISCOVERY_SKIPPED",
            feature = "libusb",
            "direct USB discovery is not included in this build"
        );
        Err(feature_disabled_error())
    }
}

/// Error attached to sysfs-detected devices: detected ≠ accessible ≠ printable.
#[allow(dead_code)]
fn sysfs_access_error() -> AgentError {
    AgentError::new(
        "LIBUSB_FEATURE_DISABLED",
        "USB device detected through the system USB listing, but direct USB communication is not compiled into this build (--features libusb). Use the installed OS print queue for this printer, or install a build with direct USB support.",
    )
}

#[allow(dead_code)]
fn read_trim(path: &Path) -> Option<String> {
    std::fs::read_to_string(path).ok().map(|s| s.trim().to_string())
}

/// Parse a sysfs USB device directory name (`"1-2"`, `"2-1.3"`, `"1-0:1.0"`) into hub ports.
#[allow(dead_code)]
fn parse_sysfs_ports(dir_name: &str) -> Vec<u8> {
    let head = dir_name.split(':').next().unwrap_or(dir_name);
    let Some((_, ports)) = head.split_once('-') else {
        return Vec::new();
    };
    ports
        .split('.')
        .filter_map(|part| part.parse::<u8>().ok())
        .collect()
}

/// Enumerate USB printer-class devices from a sysfs-style tree. Pure filesystem reading, so
/// it is unit-tested against a fake tree regardless of the host OS or Cargo features.
#[allow(dead_code)]
pub fn discover_sysfs_at(root: &Path) -> Vec<DiscoveredUsb> {
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(root) else {
        return out;
    };
    for entry in entries.flatten() {
        let dir = entry.path();
        let (Some(vendor), Some(product)) = (
            read_trim(&dir.join("idVendor")),
            read_trim(&dir.join("idProduct")),
        ) else {
            continue;
        };
        let (Ok(vendor_id), Ok(product_id)) = (
            u16::from_str_radix(&vendor, 16),
            u16::from_str_radix(&product, 16),
        ) else {
            continue;
        };
        let manufacturer = read_trim(&dir.join("manufacturer")).filter(|s| !s.is_empty());
        let product_name = read_trim(&dir.join("product")).filter(|s| !s.is_empty());
        let serial = read_trim(&dir.join("serial")).filter(|s| !s.is_empty());
        let bus: u8 = read_trim(&dir.join("busnum"))
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        let ports = parse_sysfs_ports(&entry.file_name().to_string_lossy());
        let Ok(interfaces) = std::fs::read_dir(&dir) else {
            continue;
        };
        for interface in interfaces.flatten() {
            let iface_dir = interface.path();
            // Interface directories look like "1-2:1.0" and carry bInterfaceClass.
            if read_trim(&iface_dir.join("bInterfaceClass")).as_deref() != Some("07") {
                continue;
            }
            let interface_number: u8 = read_trim(&iface_dir.join("bInterfaceNumber"))
                .and_then(|s| u16::from_str_radix(&s, 16).ok())
                .unwrap_or(0) as u8;
            let alternate: u8 = read_trim(&iface_dir.join("bAlternateSetting"))
                .and_then(|s| u16::from_str_radix(&s, 16).ok())
                .unwrap_or(0) as u8;
            let Ok(endpoints) = std::fs::read_dir(&iface_dir) else {
                continue;
            };
            for endpoint in endpoints.flatten() {
                let ep_dir = endpoint.path();
                if read_trim(&ep_dir.join("direction")).as_deref() != Some("out")
                    || read_trim(&ep_dir.join("type")).as_deref() != Some("bulk")
                {
                    continue;
                }
                let Some(address_text) = read_trim(&ep_dir.join("bEndpointAddress")) else {
                    continue;
                };
                let Ok(endpoint_address) = u16::from_str_radix(
                    address_text.trim_start_matches("0x"),
                    16,
                ) else {
                    continue;
                };
                out.push(DiscoveredUsb {
                    connection: Connection::Usb {
                        vendor_id,
                        product_id,
                        serial: serial.clone(),
                        bus,
                        ports: ports.clone(),
                        interface: interface_number,
                        endpoint: endpoint_address as u8,
                        alternate,
                    },
                    manufacturer: manufacturer.clone(),
                    product: product_name.clone(),
                    accessible: false,
                    access_error: Some(sysfs_access_error()),
                });
            }
        }
    }
    out
}

/// One parallel sweep of every transport, for the Home screen's `discover_all` command.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedDiscovery {
    pub usb: Vec<DiscoveredUsb>,
    pub usb_backend_enabled: bool,
    pub usb_error: Option<AgentError>,
    pub network: Vec<DiscoveredNetwork>,
    pub spooler_queues: Vec<String>,
    pub bluetooth: Vec<crate::bluetooth::DiscoveredBluetooth>,
    pub bluetooth_backend_enabled: bool,
    pub bluetooth_error: Option<AgentError>,
}

/// Run USB, LAN, spooler-queue and Bluetooth discovery concurrently (each source is already
/// internally bounded) so the total wait is the slowest transport, not their sum. Individual
/// failures become `*_error` fields; this function itself never fails.
pub fn discover_all() -> UnifiedDiscovery {
    let (usb_result, network_result, queues_result, bluetooth_result) =
        std::thread::scope(|scope| {
            let usb = scope.spawn(discover);
            let network = scope.spawn(crate::printers::network::discover);
            let queues = scope.spawn(crate::printers::spooler::list);
            let bluetooth = scope.spawn(crate::bluetooth::discover);
            (
                usb.join().unwrap_or_else(|_| {
                    Err(AgentError::internal("USB discovery did not complete"))
                }),
                network.join().unwrap_or_else(|_| {
                    Err(AgentError::internal("network discovery did not complete"))
                }),
                queues.join().unwrap_or_else(|_| {
                    Err(AgentError::internal("print queue listing did not complete"))
                }),
                bluetooth.join().unwrap_or_else(|_| {
                    Err(AgentError::internal("Bluetooth discovery did not complete"))
                }),
            )
        });
    let spooler_queues = match &queues_result {
        Ok(queues) => queues.iter().map(|q| q.queue_name.clone()).collect(),
        Err(error) => {
            tracing::warn!(
                target: "printers",
                event = "SPOOLER_DISCOVERY_FAILED",
                error_code = %error.code,
                "installed print queues could not be listed during unified discovery"
            );
            Vec::new()
        }
    };
    UnifiedDiscovery {
        usb_backend_enabled: cfg!(feature = "libusb"),
        usb_error: usb_result.as_ref().err().cloned(),
        usb: usb_result.unwrap_or_default(),
        network: network_result.unwrap_or_default(),
        spooler_queues,
        bluetooth_backend_enabled: cfg!(feature = "bluetooth"),
        bluetooth_error: bluetooth_result.as_ref().err().cloned(),
        bluetooth: bluetooth_result.unwrap_or_default(),
    }
}

#[cfg(all(test, not(feature = "libusb"), not(target_os = "linux")))]
mod tests {
    use super::*;

    #[test]
    fn feature_disabled_discovery_returns_an_actionable_error() {
        let error = match discover() {
            Ok(_) => panic!("feature-disabled discovery must not enumerate USB"),
            Err(error) => error,
        };
        assert_eq!(error.code, "LIBUSB_FEATURE_DISABLED");
        assert!(error.message.contains("--features libusb"));
    }
}

// sysfs directory names contain ':' (e.g. "1-2:1.0"), which are illegal in Windows
// filenames — and sysfs itself is Linux-only, so these tests run on Linux/macOS.
#[cfg(all(test, not(target_os = "windows")))]
mod sysfs_tests {
    use super::*;
    use std::fs;

    fn write(dir: &Path, name: &str, value: &str) {
        fs::write(dir.join(name), value).unwrap();
    }

    #[test]
    fn sysfs_discovery_finds_a_bixolon_style_printer_class_device() {
        let root = tempfile::tempdir().unwrap();
        let dev = root.path().join("1-2");
        fs::create_dir_all(dev.join("1-2:1.0/ep_01")).unwrap();
        fs::create_dir_all(dev.join("1-2:1.0/ep_81")).unwrap();
        write(&dev, "idVendor", "1504\n");
        write(&dev, "idProduct", "0006\n");
        write(&dev, "manufacturer", "BIXOLON\n");
        write(&dev, "product", "SRP-350plusIII\n");
        write(&dev, "busnum", "1\n");
        write(&dev.join("1-2:1.0"), "bInterfaceClass", "07\n");
        write(&dev.join("1-2:1.0"), "bInterfaceNumber", "00\n");
        write(&dev.join("1-2:1.0"), "bAlternateSetting", "00\n");
        write(&dev.join("1-2:1.0/ep_01"), "direction", "out\n");
        write(&dev.join("1-2:1.0/ep_01"), "type", "bulk\n");
        write(&dev.join("1-2:1.0/ep_01"), "bEndpointAddress", "0x01\n");
        write(&dev.join("1-2:1.0/ep_81"), "direction", "in\n");
        write(&dev.join("1-2:1.0/ep_81"), "type", "bulk\n");
        write(&dev.join("1-2:1.0/ep_81"), "bEndpointAddress", "0x81\n");
        // A vendor-specific (non-printer-class) device must not be offered as a printer.
        let other = root.path().join("1-3");
        fs::create_dir_all(other.join("1-3:1.0/ep_01")).unwrap();
        write(&other, "idVendor", "046d\n");
        write(&other, "idProduct", "c52b\n");
        write(&other.join("1-3:1.0"), "bInterfaceClass", "ff\n");
        write(&other.join("1-3:1.0/ep_01"), "direction", "out\n");
        write(&other.join("1-3:1.0/ep_01"), "type", "bulk\n");
        write(&other.join("1-3:1.0/ep_01"), "bEndpointAddress", "0x02\n");

        let found = discover_sysfs_at(root.path());
        assert_eq!(found.len(), 1, "only the printer-class OUT endpoint counts");
        let device = &found[0];
        assert_eq!(device.product.as_deref(), Some("SRP-350plusIII"));
        assert_eq!(device.manufacturer.as_deref(), Some("BIXOLON"));
        assert!(!device.accessible, "sysfs detection must not claim access");
        assert_eq!(
            device.access_error.as_ref().unwrap().code,
            "LIBUSB_FEATURE_DISABLED"
        );
        match &device.connection {
            Connection::Usb { vendor_id, product_id, bus, ports, endpoint, .. } => {
                assert_eq!(*vendor_id, 0x1504);
                assert_eq!(*product_id, 0x0006);
                assert_eq!(*bus, 1);
                assert_eq!(ports, &vec![2]);
                assert_eq!(*endpoint, 1);
            }
            other => panic!("expected USB connection, got {other:?}"),
        }
    }

    #[test]
    fn sysfs_ports_parse_hub_paths() {
        assert_eq!(parse_sysfs_ports("1-2"), vec![2]);
        assert_eq!(parse_sysfs_ports("2-1.3"), vec![1, 3]);
        assert!(parse_sysfs_ports("usb1").is_empty());
    }
}
