//! Bluetooth LE adapter (discovery + GATT printing) via `btleplug`.
//!
//! Scope, honestly: bounded scans, connect, service/characteristic discovery, and writes to
//! the best writable characteristic (stored UUID wins, then the de-facto thermal-printer
//! `FF02` characteristic, then any write-without-response, then any write). BLE writes are
//! chunked to 180 bytes because negotiated MTUs vary wildly between printers and stacks;
//! a 512-byte write that works on one printer silently fails on another.
//!
//! Status probes reuse a short-lived scan cache: the queue monitor asks every ~10 s, and
//! re-scanning per printer would both drain radio time and duplicate discovery work.

use crate::error::{AgentError, Result};

#[cfg(feature = "bluetooth")]
mod imp {
    use std::{collections::BTreeSet, time::Duration};

    use btleplug::{
        api::{
            Central as _, CharPropFlags, Characteristic, Manager as _, Peripheral as _,
            ScanFilter, Service, WriteType,
        },
        platform::{Adapter, Manager, Peripheral},
    };

    use super::super::DiscoveredBluetooth;
    use crate::{
        devices::normalize_hardware_id,
        error::{AgentError, Result},
    };

    /// Bytes per GATT write. Conservative on purpose (see module docs).
    const WRITE_CHUNK: usize = 180;
    const DISCOVERY_SCAN: Duration = Duration::from_secs(6);
    const CONNECT_SCAN: Duration = Duration::from_secs(4);

    fn bt_error(what: &str) -> impl Fn(btleplug::Error) -> AgentError + '_ {
        move |error| {
            tracing::warn!(target: "bluetooth", event = "BLE_OPERATION_FAILED", operation = what, error = %error, "BLE operation failed");
            AgentError::new("BLUETOOTH_DEVICE_ERROR", &format!("Bluetooth LE {what} failed: {error}"))
        }
    }

    async fn first_adapter() -> Result<Adapter> {
        let manager = Manager::new().await.map_err(bt_error("adapter init"))?;
        let mut adapters = manager.adapters().await.map_err(bt_error("adapter list"))?;
        adapters.pop().ok_or_else(|| {
            AgentError::new(
                "BLUETOOTH_ADAPTER_UNAVAILABLE",
                "No Bluetooth adapter was found. Turn Bluetooth on (or connect a USB Bluetooth dongle) and try again.",
            )
        })
    }

    fn to_discovered(peripheral: &Peripheral, props: &btleplug::api::PeripheralProperties) -> DiscoveredBluetooth {
        DiscoveredBluetooth::new(
            props.address.to_string(),
            props.local_name.clone(),
            None,
            "bluetoothLe".to_string(),
            None,
            Some(peripheral.id().to_string()),
            None,
            props.services.iter().map(|u| u.to_string()).collect(),
        )
    }

    pub(super) async fn discover_async() -> Result<Vec<DiscoveredBluetooth>> {
        let central = first_adapter().await?;
        central.start_scan(ScanFilter::default()).await.map_err(bt_error("scan start"))?;
        tokio::time::sleep(DISCOVERY_SCAN).await;
        let found = central.peripherals().await.map_err(bt_error("scan results"));
        let _ = central.stop_scan().await;
        let peripherals = found?;
        let mut out = Vec::new();
        for peripheral in &peripherals {
            if let Ok(Some(props)) = peripheral.properties().await {
                out.push(to_discovered(peripheral, &props));
            }
        }
        tracing::info!(
            target: "bluetooth",
            event = "BLE_DISCOVERED",
            count = out.len(),
            "BLE scan finished"
        );
        Ok(out)
    }

    /// Normalized identity set (peripheral ids + addresses) from one bounded scan.
    /// Used by the presence cache below.
    pub(super) async fn scan_identities_async() -> Vec<String> {
        let Ok(central) = first_adapter().await else {
            return Vec::new();
        };
        if central.start_scan(ScanFilter::default()).await.is_err() {
            return Vec::new();
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
        let found = central.peripherals().await.unwrap_or_default();
        let _ = central.stop_scan().await;
        let mut ids = Vec::new();
        for peripheral in &found {
            ids.push(normalize_hardware_id(&peripheral.id().to_string()));
            if let Ok(Some(props)) = peripheral.properties().await {
                ids.push(normalize_hardware_id(&props.address.to_string()));
            }
        }
        ids
    }

    fn uuid_eq(uuid: &str, wanted: &str) -> bool {
        uuid.eq_ignore_ascii_case(wanted)
            || normalize_hardware_id(uuid) == normalize_hardware_id(wanted)
    }

    fn write_type_of(c: &Characteristic) -> WriteType {
        if c.properties.contains(CharPropFlags::WRITE_WITHOUT_RESPONSE) {
            WriteType::WithoutResponse
        } else {
            WriteType::WithResponse
        }
    }

    /// Pick the characteristic to write to. Preference order documented at module level.
    fn select_characteristic<'a>(
        services: &'a BTreeSet<Service>,
        wanted: Option<&str>,
    ) -> Option<(&'a Characteristic, WriteType)> {
        let writable: Vec<&Characteristic> = services
            .iter()
            .flat_map(|s| s.characteristics.iter())
            .filter(|c| {
                c.properties.contains(CharPropFlags::WRITE)
                    || c.properties.contains(CharPropFlags::WRITE_WITHOUT_RESPONSE)
            })
            .collect();
        if let Some(wanted) = wanted {
            if let Some(c) = writable
                .iter()
                .copied()
                .find(|c| uuid_eq(&c.uuid.to_string(), wanted))
            {
                return Some((c, write_type_of(c)));
            }
        }
        // De-facto thermal-printer UART characteristic used by most ESC/POS BLE modules.
        if let Some(c) = writable
            .iter()
            .copied()
            .find(|c| uuid_eq(&c.uuid.to_string(), "0000ff02-0000-1000-8000-00805f9b34fb"))
        {
            return Some((c, write_type_of(c)));
        }
        writable
            .iter()
            .copied()
            .find(|c| c.properties.contains(CharPropFlags::WRITE_WITHOUT_RESPONSE))
            .map(|c| (c, write_type_of(c)))
            .or_else(|| writable.first().copied().map(|c| (c, write_type_of(c))))
    }

    async fn find_peripheral(
        central: &Adapter,
        peripheral_id: &str,
        address: Option<&str>,
    ) -> Result<Peripheral> {
        let wanted_id = normalize_hardware_id(peripheral_id);
        let wanted_addr = address.map(normalize_hardware_id);
        for peripheral in central.peripherals().await.map_err(bt_error("device lookup"))? {
            if normalize_hardware_id(&peripheral.id().to_string()) == wanted_id {
                return Ok(peripheral);
            }
            if let Ok(Some(props)) = peripheral.properties().await {
                let addr = normalize_hardware_id(&props.address.to_string());
                if wanted_addr.as_deref() == Some(addr.as_str()) {
                    return Ok(peripheral);
                }
            }
        }
        let mut error = AgentError::retry("BLUETOOTH_DEVICE_UNREACHABLE");
        error.message =
            "The BLE printer did not answer during the scan. Bring it closer, wake it up, and retry."
                .into();
        Err(error)
    }

    pub(super) async fn send_async(
        peripheral_id: &str,
        address: Option<&str>,
        service_uuid: Option<&str>,
        characteristic_uuid: Option<&str>,
        bytes: &[u8],
    ) -> Result<()> {
        let central = first_adapter().await?;
        central.start_scan(ScanFilter::default()).await.map_err(bt_error("scan start"))?;
        tokio::time::sleep(CONNECT_SCAN).await;
        let peripheral = find_peripheral(&central, peripheral_id, address).await;
        let _ = central.stop_scan().await;
        let peripheral = peripheral?;

        peripheral.connect().await.map_err(|e| {
            let mut error = AgentError::retry("BLUETOOTH_CONNECTION_FAILED");
            error.message = format!("Could not connect to the BLE printer: {e}");
            error
        })?;
        let outcome: Result<()> = async {
            peripheral.discover_services().await.map_err(bt_error("service discovery"))?;
            let services = peripheral.services();
            let _ = service_uuid; // Discovery is authoritative; the stored hint only orders preference below via characteristic.
            let Some((characteristic, write_type)) =
                select_characteristic(&services, characteristic_uuid)
            else {
                return Err(AgentError::new(
                    "UNSUPPORTED_BLE_CHARACTERISTIC",
                    "This BLE device exposes no writable printer characteristic. It may not be an ESC/POS printer, or it needs its vendor app protocol.",
                ));
            };
            for chunk in bytes.chunks(WRITE_CHUNK) {
                peripheral
                    .write(characteristic, chunk, write_type)
                    .await
                    .map_err(|_| AgentError::uncertain())?;
            }
            Ok(())
        }
        .await;
        let _ = peripheral.disconnect().await;
        outcome
    }
}

/// Run a BLE future on a fresh single-thread runtime on a dedicated thread. Transports are
/// synchronous (the queue worker already runs them on a blocking thread); this keeps BLE
/// correct regardless of which thread context calls `send`. The caller builds the future
/// (usually an `async move` block owning its inputs), so nothing borrows across threads.
#[cfg(feature = "bluetooth")]
fn run_blocking<Fut>(future: Fut) -> Result<Fut::Output>
where
    Fut: std::future::Future + Send + 'static,
    Fut::Output: Send + 'static,
{
    let handle = std::thread::spawn(move || {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map(|runtime| runtime.block_on(future))
            .map_err(|_| AgentError::new("BLUETOOTH_RUNTIME_ERROR", "Bluetooth runtime could not start"))
    });
    match handle.join() {
        Ok(result) => result,
        Err(_) => Err(AgentError::internal("Bluetooth task panicked")),
    }
}

#[cfg(feature = "bluetooth")]
pub fn discover() -> Result<Vec<super::DiscoveredBluetooth>> {
    run_blocking(imp::discover_async()).flatten()
}

#[cfg(not(feature = "bluetooth"))]
pub fn discover() -> Result<Vec<super::DiscoveredBluetooth>> {
    Err(super::feature_disabled("Bluetooth LE discovery"))
}

/// Whether the given BLE identity was seen in the most recent (cached, ≤20 s old) scan.
#[cfg(feature = "bluetooth")]
mod presence_cache {
    use std::{
        sync::{Mutex, OnceLock},
        time::{Duration, Instant},
    };

    static CACHE: OnceLock<Mutex<Option<(Instant, Vec<String>)>>> = OnceLock::new();
    const TTL: Duration = Duration::from_secs(20);

    pub(super) fn fresh_identities() -> Option<Vec<String>> {
        let cell = CACHE.get_or_init(|| Mutex::new(None));
        let guard = cell.lock().ok()?;
        let (at, ids) = guard.as_ref()?;
        if at.elapsed() <= TTL {
            Some(ids.clone())
        } else {
            None
        }
    }

    pub(super) fn store(ids: Vec<String>) {
        let cell = CACHE.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = cell.lock() {
            *guard = Some((Instant::now(), ids));
        }
    }
}

#[cfg(feature = "bluetooth")]
pub fn present(peripheral_id: &str, address: Option<&str>) -> bool {
    use crate::devices::normalize_hardware_id;
    let wanted: Vec<String> = std::iter::once(normalize_hardware_id(peripheral_id))
        .chain(address.map(normalize_hardware_id))
        .collect();
    let ids = match presence_cache::fresh_identities() {
        Some(ids) => ids,
        None => {
            let ids = run_blocking(imp::scan_identities_async()).unwrap_or_default();
            presence_cache::store(ids.clone());
            ids
        }
    };
    wanted.iter().any(|w| !w.is_empty() && ids.iter().any(|id| id == w))
}

#[cfg(not(feature = "bluetooth"))]
pub fn present(_peripheral_id: &str, _address: Option<&str>) -> bool {
    false
}

/// Convenience wrapper used by the hardware transport.
pub fn send(
    peripheral_id: &str,
    address: Option<&str>,
    service_uuid: Option<&str>,
    characteristic_uuid: Option<&str>,
    bytes: &[u8],
) -> Result<()> {
    #[cfg(feature = "bluetooth")]
    {
        // Copy to owned values for the 'static closure.
        let peripheral_id = peripheral_id.to_string();
        let address = address.map(str::to_string);
        let service_uuid = service_uuid.map(str::to_string);
        let characteristic_uuid = characteristic_uuid.map(str::to_string);
        let bytes = bytes.to_vec();
        run_blocking(async move {
            imp::send_async(
                &peripheral_id,
                address.as_deref(),
                service_uuid.as_deref(),
                characteristic_uuid.as_deref(),
                &bytes,
            )
            .await
        }).flatten()
    }
    #[cfg(not(feature = "bluetooth"))]
    {
        let _ = (peripheral_id, address, service_uuid, characteristic_uuid, bytes);
        Err(super::feature_disabled("Bluetooth LE printing"))
    }
}
