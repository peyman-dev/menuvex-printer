# Universal Printer Platform — architecture & capability matrix

This document describes the Phase 1–10 modernization of the MenuVex Printer Agent into a
cross-platform Universal Printer Management Platform: what exists, how the modules fit
together, what each platform can really do, and — just as importantly — what it cannot.

## Module map (Rust core, `src-tauri/src/`)

| Spec module | Implementation |
|---|---|
| 1. Device Discovery Engine | `printers/discovery.rs` (USB), `printers/network.rs::discover` (LAN scan), `printers/spooler.rs::list` (installed queues), `bluetooth::discover` (Classic + BLE, deduped) |
| 2. Device Registry | `devices.rs` — unified `DeviceInfo` view + `hardware_key` dedup over persisted profiles |
| 3. Bluetooth Pairing Manager | OS-owned pairing by design (see below); agent tracks pairing/permission failures via `connection_manager` classification |
| 4. Connection Manager | `connection_manager.rs` — failure classification + exponential-backoff policy (pure, unit-tested) |
| 5. USB Transport | `printers/usb.rs` (feature `libusb`, unchanged behavior) |
| 6. Bluetooth Classic Transport | `bluetooth/classic.rs` — SPP via OS-paired virtual serial ports (`serialport` crate) |
| 7. Bluetooth LE Transport | `bluetooth/ble.rs` — `btleplug` discovery/GATT writes, 20 s scan cache for status probes |
| 8. LAN/TCP Transport | `printers/network.rs` — private-IPv4 only, TCP/9100, unchanged |
| 9. OS Printer Integration | `printers/spooler.rs` + `printers/raw_printer.rs` (unchanged) |
| 10. Printer Protocol Engine | `protocol.rs` (wire/documents) + `print/mod.rs` (rendering) |
| 11. ESC/POS Engine | `print/escpos.rs` (unchanged) |
| 12. Print Job Manager | `print/queue.rs` SQLite WAL queue + new `queue.retry` (known failures only) |
| 13. Diagnostics Engine | `diagnostics.rs` — snapshot → actionable issues; desktop `diagnostics` command |
| 14. Device Persistence | `config/storage.rs` (single-row JSON config + jobs table; profiles gain BT variants additively) |
| 15. Platform Abstraction Layer | `platform.rs` (OS facts) + `bluetooth/platform.rs` (per-OS BT capability answers) |

Tauri commands added for the desktop UI: `discover_bluetooth`, `bluetooth_status`,
`diagnostics`, `retry_job`. Bluetooth discovery is **desktop-only on purpose**: a paired
website must not be able to scan the operator's radios (same philosophy as the local-only
raw-ESC/POS gates).

## Unified device model & dedup

Every transport presents the same `DeviceInfo` (`devices.rs`): internal id, name,
manufacturer/model when known, connection type, platform id, normalized hardware id,
8-state connection state, supported protocols. `printers.list` publishes it additively as
`device` + `connectionState`; the legacy 5-value `status` and USB-shaped compat connection
descriptors are preserved so older SDK/frontends keep parsing (Bluetooth printers ride the
same reserved `vendorId: 0` + `bluetoothClassic:`/`bluetoothLe:` serial projection as
spooler queues, and normalize back to real transports on save).

Dedup key (`hardware_key`, mirrored in `src/lib/devices.ts`): network `host:port`; spooler
queue name (case-insensitive); USB `vid:pid:serial|bus/path`; Bluetooth **normalized MAC**
(`AA:BB:…` == `aa-bb-…`), falling back to device path / peripheral id. The same physical
device found by two mechanisms collapses to one candidate; already-configured hardware is
badged in Add Printer instead of creating a duplicate profile.

Connection states: `connected`, `disconnected`, `connecting`, `pairingRequired`,
`permissionRequired`, `unavailable`, `error`, `reconnecting` — mapped from the probe status
plus the last classified error code.

## Bluetooth: what is real, per platform

Builds need `--features bluetooth` (installer workflow enables it; `npm run test:rust:bluetooth`
compiles the adapters). Without the feature, BT commands return one actionable
`BLUETOOTH_FEATURE_DISABLED` error — never a fake success.

| Capability | Windows 10/11 | Linux | macOS | Android/iOS (future) |
|---|---|---|---|---|
| Classic SPP discovery | Enumerates virtual COM ports of OS-paired SPP devices | Enumerates `/dev/rfcommN` bindings + BT serial ports | Enumerates `/dev/cu.*` BT serial ports | Not in this desktop build |
| Classic printing | Writes ESC/POS to the paired COM port | Writes to the rfcomm device | Writes to the cu device | — |
| OS pairing | Windows Bluetooth settings (agent never bypasses) | BlueZ pairing + `rfcomm bind` done by user/system | macOS Bluetooth settings | Platform flows; iOS restricts SPP to system accessory protocols |
| BLE discovery | btleplug scan (6 s bounded) | btleplug over BlueZ/D-Bus | btleplug over CoreBluetooth | Requires mobile build; iOS BLE needs app authorization |
| BLE printing | GATT connect + writes (180-byte chunks, stored/`FF02`/any-write characteristic preference) | same | same | — |
| Auto-reconnect | Connection-per-job for BLE (scan→connect→write→disconnect); serial ports re-opened per job | same | same | Mobile background limits apply |

Honest limitations:

- **Classic discovery finds paired devices only.** There is no portable Rust RFCOMM socket
  API; the virtual-serial-port contract is the supported integration point on every desktop
  OS. Unpaired printers must be paired in OS settings first — the UI says so.
- **Linux** needs the kernel rfcomm binding (`rfcomm bind …` / BlueZ serial service). The
  agent enumerates the resulting device; it does not create kernel bindings itself.
- **BLE characteristic choice is heuristic** (stored UUID → `FF02` → write-without-response →
  any write). Exotic vendor protocols (non-ESC/POS) are reported as
  `UNSUPPORTED_BLE_CHARACTERISTIC`, not guessed.
- **No hardware was tested in the sandbox that produced this change** (no Rust toolchain, no
  printers). Frontend/SDK tests pass; Rust compiles only where a toolchain exists. Treat the
  matrix above as *implemented by platform APIs*, not *bench-verified per model*.

## Print engine notes (Phase 6)

Transport (bytes) stays separate from protocol (ESC/POS rendering): `Transport` implementations
move bytes; `print/mod.rs` decides content. `queue.retry` re-queues **known** failures only —
uncertain outcomes (bytes may have printed) are refused with `PRINT_OUTCOME_UNKNOWN` and the
operator must check paper and resubmit with a new job id. Capability reporting is the
`device.supportedProtocols` view; real DLE-EOT status interrogation is not claimed.

## Mobile readiness (Phase 7)

No mobile app was built. The reusable contracts are already in place: `devices.rs` model,
`protocol.rs` v1 wire format, SDK (`sdk/`), transport trait, and the platform abstraction
(`platform.rs`). A future Tauri mobile build would add Kotlin/Swift adapters behind
`bluetooth/platform.rs`-style capability answers, respecting iOS SPP restrictions, Android
permissions, USB-OTG limits and background execution rules. No feature parity is promised
where the OS forbids it.

## Windows 7 (Phase 8)

`legacy-windows/` is untouched. It remains the separately maintained Win7 C++ target with the
same v1 wire protocol; new capabilities (Bluetooth, retry, diagnostics page) are modern-app
features and are **not** backported. Unsupported on Win7, explicitly: Bluetooth transports,
the redesigned UI, and `queue.retry` (a Win7 client retrying via protocol v1 will receive an
error from a modern agent only if the job is uncertain; the command itself is additive).

## UI (Phase 4/5)

Seven pages (Dashboard, My Printers, Add Printer, Printer Details, Print Queue, Diagnostics,
Settings) over a token-based Design System (`src/styles/design-system.css`, light/dark via
`data-theme`, RTL-first Persian UI). Add Printer runs all discovery sources, dedupes
candidates, then requires a probe **and** a completed test print before declaring success; a
saved-but-unverified profile is labeled as such. Legacy Settings (raw ESC/POS gates, routes,
pairing secret) is preserved and re-themed, not rewritten.

## Testing (Phase 10)

- Frontend/SDK: `npm test` (Vitest) — includes new `src/lib/devices.test.ts` dedup/state tests.
- Rust (where a toolchain exists): `npm run test:rust`, `npm run test:rust:libusb`,
  `npm run test:rust:bluetooth`. New unit tests cover dedup keys, connection-state mapping,
  failure classification/backoff, diagnostics classification, BT compat descriptors, and
  queue retry refusal for uncertain jobs.
- Real-hardware matrix (USB/LAN/BLE/Classic × Win/macOS/Linux, reconnect, restart, removal,
  permission denial, unsupported protocol) still needs bench time with physical printers;
  see `docs/hardware-testing.md`. Do not report compatibility from compilation alone.
