# MenuVex Hub · 1.0.0

**مرکز اتصال هوشمند تجهیزات منووکس**

MenuVex Hub is the Tauri 2 desktop center for local equipment discovery and management. It preserves the existing MenuVex print pipeline while keeping discovery separate from trust, connection, configuration, and operational status. **No Electron, browser WebUSB access, public hardware listener, or simulated production devices.**

> **USB prints the website's receipt, not the agent's:** the agent now also accepts the site's own
> ESC/POS bytes — `document: { type: "escpos", commands, data }` — and transports them **verbatim**
> (no initialize/feed/cut added, no font substitution, 1 MiB cap, must start with a recognized
> printer command). That is the same byte stream the site already sends to a LAN printer, so a USB
> printer on a Windows queue prints the identical receipt instead of an agent-designed one; the
> Legacy window shows `documentType` for every job so this can be checked on the cashier PC. See
> [protocol](docs/protocol.md#printing-exactly-the-bytes-the-website-already-prints) and
> [integration](docs/integration.md#keeping-the-lan-receipt-on-usb-send-the-websites-own-bytes).
>
> **Page printing (website design wins):** an invoice can now be sent as the page itself —
> `document: { type: "page", png, html }` — rendered by the PWA at the printer's exact `widthDots`.
> Both agents print that image as received (trim blank edges, feed, optional cut) and never build
> their own invoice template, rescale or re-wrap it; the Legacy agent can lay out the same `html`
> with the Windows HTML engine when the image cannot be decoded. See
> [protocol](docs/protocol.md#printing-the-page-the-website-shows) and
> [integration](docs/integration.md#sending-the-page-the-cashier-sees). The Windows 7 x86/x64
> installers for this change are built by the `MenuVex Hub Legacy (Windows 7) installer` workflow.
>
> **Receipt design fix (2026-10-04):** operator reports that printed invoices no longer matched the approved template. Cause: `Document::lines()` rendered every line by plain stacking — left aligned regardless of direction, amounts split onto their own line, and separators written with `────────────────` (U+2500), which the bundled Noto Sans Arabic does not contain, so the paper showed boxes or blank lines. The design now lives in [`src-tauri/src/print/layout.rs`](src-tauri/src/print/layout.rs) and follows the MenuVex app invoice template without the logo (centered store header with address/phone, `فاکتور فروش | فیش N` slip row, date/status/order-type/table rows, a four column items table on 80 mm, Persian-digit grouped amounts with the adapter-supplied currency word, emphasised `مبلغ قابل پرداخت`, dashed note frame and the `POWERED BY MENUVEX.IR` brand line) with a Rust unit test per rule, and [`tools/receipt-preview`](tools/receipt-preview/README.md) can render before/after PNGs and check font coverage locally. The active installer workflows do not run that preview. The Legacy Windows agent was aligned to the same design (margin, pixel rules, grouped numbers, the same optional invoice fields). Physical paper acceptance on the real model is still required.
>
> **Delivery status (2026-12-07): implementation in progress; not a verified production release.** `npm run build` and the JavaScript test suite pass in this checkout. Rust/Cargo is not installed in the current workspace, so the new Rust discovery/storage commands, desktop bundle, installer, device tests and physical printing have **not** been compiled or exercised here. No end-to-end hardware compatibility is claimed. Do not distribute this as a production-ready device hub until native checks and the [release gates](docs/release.md) pass.
>
> The MenuVex PWA source is not included in this repository; existing SDK/protocol compatibility is retained. The app is a standalone desktop product and does not fabricate order events, device detections or printer results.

## Implemented source

- Loopback-only `ws://127.0.0.1:8765`, configurable port, exact Origin/Host allowlist, versioned strict protocol, bounded connections/messages, handshake deadlines, rate limits.
- 256-bit OS-keychain secret; nonce/origin-bound HMAC authentication; browser stores a **non-extractable CryptoKey in IndexedDB**, never a plaintext token in localStorage. Explicit local pairing and rotation.
- OS print-queue (spooler) transport on every platform — Windows `winspool` RAW, CUPS `lp -o raw` on Linux/macOS — so a USB printer prints through its **already installed vendor driver**; no libusb/libusbK driver replacement needed. `printers.installed` lists the queues for one-click setup. Direct USB Printer Class discovery and bulk transfer through `rusb`/libusb remain available for driverless setups.
- In-progress device discovery is bounded to a user-selected private local interface/subnet (at most 512 hosts), fixed service ports, deadlines and a shared rate limit. The legacy `discover.network` RPC is disabled because it had no interface/subnet selection; the UI uses the explicit Hub discovery commands instead. Port 9100 status and Modbus 502 checks are user-triggered, read-only protocol checks—not proof of physical operation.
- SQLite WAL persistent jobs, unique IDs, atomic claims, crash recovery, persistent deduplication, cancellation, capped retries and one-click `queue.clear` (cancel queued + delete history, never the printing job). Ambiguous transfers **never automatically replay**.
- Semantic invoice/receipt documents, **or the website's own finished document** — `page` (base64
  PNG at the profile's exact dot width, optional HTML fallback) or your own `escpos` bytes forwarded
  verbatim — printed as received, so LAN and USB paper match the website design and each other.
- Semantic invoice/receipt documents → Rust Arabic shaping/BiDi/rasterization → ESC/POS. Bundled OFL Noto Sans Arabic; configurable actual dot width, paper size, font size, copies, cutter. Persian receipts use a right-to-left design (amounts on the left margin, pixel separators, emphasised store name and total); `npm run preview:receipt` renders before/after PNG previews of that design without a printer, see [ESC/POS](docs/escpos.md#printed-design).
- Local printer/profile/routing configuration, independent test print, queue UI, status events, system tray, close-to-hide, optional default-on autostart.
- SDK reconnect, response validation, subscriptions, migration adapters, durable browser routing and optional React provider.
- Device-specific Linux udev setup helper; per-OS native candidate CI; bounded daily logs without tokens/order contents.

## Windows 7 Legacy variant

A separate native Win32/C++ print-only build for Windows 7 SP1 lives under [`legacy-windows/`](legacy-windows/README.md) and is branded MenuVex Hub Legacy. It uses installed Windows RAW spooler queues or a manually entered private LAN address, SQLite and Uniscribe Persian raster printing. Implicit subnet scanning is disabled in this variant. Its x86/x64 installers remain unsigned test candidates; real Windows 7/driver/browser acceptance is required.

## Installer downloads for café testing

For owner setup and downloading compiled `.exe`, `.dmg`, `.deb` and `.AppImage` files (not source), follow [the Persian installer guide](docs/installers-fa.md). The installer workflows produce clearly named installer-only artifacts with SHA-256 checksums when native builds succeed; no ready binary is claimed in this branch until those builds complete.

## Installation for operators

No verified download binaries are published by this change. Obtain a **signed and hardware-validated** installer from your MenuVex administrator once the release gates pass. Do not use download URLs claiming an existing release that has not been built.

1. Install and open MenuVex Hub under your normal desktop user (not Administrator/root).
2. In **افزودن دستگاه**, choose the local network interface/subnet you are authorized to manage and start discovery. USB, HID, serial and BLE results still require device-specific identification; Classic Bluetooth and many vendor protocols are not supported here. If needed, use the explicit private-IP form or choose an installed OS print queue.
3. Run the available connection test, review its protocol-specific result, then confirm registration. Set the real printer width (often 384 dots for 58mm or 576 for 80mm) and perform a separate physical test print before production use.
4. Assign invoice/kitchen/bar routes in Settings. Show the pairing key locally; enter it only into the official MenuVex pairing UI implemented with `client.pair(secret)`.
5. After PWA integration, order events call `client.print()` with a stable order-derived ID. Closing the Hub window hides it; use **Quit** from the tray to stop.

Platform instructions: [Windows](docs/windows.md) · [Linux](docs/linux.md) · [macOS](docs/macos.md).

## Development

Use Node.js 22, npm (lockfile included), stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
npm ci
npm test
npm run build
npm run dev                  # UI preview only, no hardware bridge in a browser
npm run tauri -- dev         # Actual desktop app, requires native prerequisites
npm run test:rust            # Rust unit tests + real WS SDK integration (npm ci first)
```

`npm run dev` binds the UI preview to `0.0.0.0:1420`. **This is not the Hub's local WebSocket service**: that listener binds `127.0.0.1` in Rust. The browser preview uses no localhost backend request and honestly shows unavailable native capabilities.

See [development](docs/development.md) for exact validation status and the test-only integration harness.

## Build candidates

Run on the target OS after installing its prerequisites:

```sh
# Windows x64 (PowerShell / Developer terminal)
npm run tauri -- build --target x86_64-pc-windows-msvc --bundles nsis

# Linux x64
npm run tauri -- build --target x86_64-unknown-linux-gnu --bundles deb,appimage

# macOS Apple Silicon
rustup target add aarch64-apple-darwin
npm run tauri -- build --target aarch64-apple-darwin --bundles dmg

# macOS Intel (on a supported Intel runner)
rustup target add x86_64-apple-darwin
npm run tauri -- build --target x86_64-apple-darwin --bundles dmg
```

These are configured native build commands, **not commands verified in this sandbox**. Candidate artifacts are under `src-tauri/target/<target>/release/bundle`. Production requires signing/notarization, resolved and reviewed `Cargo.lock`, clean-machine tests and the hardware matrix. CI does not publish a release automatically.

## SDK integration

```ts
import { printerAgent } from './lib/printer'; // re-export sdk/src in the actual PWA

// Pair once in explicit setup UI; immediately clear the input afterwards:
// await printerAgent.pair(secretFromLocalAgent);
await printerAgent.connect();
const status = await printerAgent.getStatus();
const route = status.routes.find((r) => r.role === 'invoice');
if (route?.autoPrint) {
  await printerAgent.print({
    jobId: `order:${order.id}:invoice`,
    printerId: route.printerId,
    document: { type: 'invoice', data: invoiceAdapter(order) },
  });
}
```

`order` and `invoiceAdapter` belong to the real PWA; no invented order schema is supplied. Monetary values are integer units chosen consistently by the PWA (rial/toman must not be silently converted). Width is a **trusted local printer profile**, not a per-message device-control instruction.

`print()` resolves when durably queued (or returns an existing job), not when physically printed. Observe `onPrintJob` or `getJob(jobId)`. Resend the **same** ID after an uncertain acknowledgement; never automatically switch transport or invent a new ID. See [integration](docs/integration.md).

## Reliability boundaries

RAW ESC/POS has no transactional exactly-once physical-print acknowledgement. `completed` means all bytes were accepted by the transport, **not** proof of paper output. A partial write or crash during `printing` becomes `failed / PRINT_OUTCOME_UNKNOWN`; a human must inspect the paper. Reprinting deliberately uses a new ID. Pre-send offline failures retry at 2, 4, 8… seconds, capped at 60 seconds and configured attempts.

USB compatibility is **not universal**: Windows typically needs a compatible WinUSB driver for direct libusb access; changing it can break vendor-driver printing. Printer Class only is deliberately conservative. Prefer LAN where driver changes are unacceptable; a Windows RAW spooler transport is not included.

Browser loopback access can be blocked by CSP, browser local-network permissions, enterprise policy or mixed-content handling. “Unreachable” does not prove “not installed.” Test the actual HTTPS PWA on supported browsers; do not instruct cashiers to disable browser security. See [security](docs/security.md).

## Documentation

[Architecture](docs/architecture.md) · [Protocol](docs/protocol.md) · [Printers](docs/printers.md) · [چاپ USB روی همهٔ نسخه‌ها](docs/usb-printing-fa.md) · [ESC/POS](docs/escpos.md) · [Security](docs/security.md) · [Troubleshooting](docs/troubleshooting.md) · [عیب‌یابی «Local Agent نمی‌تواند وصل شود»](docs/troubleshooting-local-agent-fa.md) · [Hardware tests](docs/hardware-testing.md) · [Release](docs/release.md).
