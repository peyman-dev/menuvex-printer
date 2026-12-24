# Printer setup and compatibility

## Profiles

Each configured printer has a stable internal ID, display name, tagged `connection`, 58/80 paper mm, actual raster width (128–832, divisible by 8), copies (1–3), cutter enable, local font family and size (12–48 px). Font size is the base size of the receipt body in dots; the invoice header and total rows scale it by fixed percentages, so one setting rescales the whole design (see [ESC/POS and Persian rendering](escpos.md#printed-design)). Default UI uses 80mm/576 dots; changing paper size does **not** silently overwrite actual dot width. Choose 384 for common 58mm mechanisms only if the manual agrees. Saved job profiles are immutable snapshots.

Spooler connection (`{type: "spooler", queueName}`): prints RAW ESC/POS bytes through a print queue already installed on the operating system — Windows spooler (`winspool`) or CUPS (`lp -d <queue> -o raw`) on Linux/macOS. **This is the recommended way to use USB receipt printers**: the vendor driver the customer installed stays in place and no libusb/libusbK driver replacement is ever required (replacing the USB driver breaks other POS software using the same printer). `printers.installed` (UI: «پرینترهای نصب‌شده», SDK: `getInstalledPrinters()`) lists the queues so the operator only picks a name. For a spooler profile `online` means the queue exists and the spooler answers — not that the device is powered — and `completed` means the OS spooler accepted the document; the spooler may hold it if the printer is off. Direct-USB profiles remain available for driverless setups.

USB descriptor: VID/PID, optional serial, bus and port topology, interface, alternate setting, bulk OUT endpoint. Manufacturer/product are discovery metadata. With serial: match VID/PID/serial; multiple matches rejected. Without serial: physical topology is used, never bus address (which changes on reconnect). Changing hub/port or bus topology can require re-selection; identical serial-less printers cannot be magically distinguished. Access-denied discovery can list descriptors but not serial/product. Re-select after permission setup if needed.

Only standard class 0x07 printer interfaces are selectable through discovery. Never treat HID/storage/vendor interfaces as generic printers. All saved endpoint data is revalidated against live descriptors before sending. USB permission errors are actionable, not retried forever. Vendor-specific support requires a device contract and hardware tests.

LAN profiles accept a literal private IPv4 address only, default to port 9100, and reject DNS, public IPs, loopback and link-local addresses. Use a DHCP reservation/static address to avoid silent address changes. A basic probe only establishes TCP reachability; it is not a protocol or paper-output test. In MenuVex Hub, automatic discovery requires selecting a live local interface and a subnet contained within it (maximum 512 hosts, fixed service ports, bounded timeouts and a shared TCP rate limit). `discover.network` and the historical SDK `discoverNetwork()` method are deprecated and return `DISCOVERY_REQUIRES_SELECTION`; they no longer scan an implicit `/24`. Identifying a network endpoint, protocol-specific testing, compatibility, registration and operational printing are separate states. The Windows 7 Hub Legacy build supports manually entered private LAN profiles and installed Windows RAW spooler queues; automatic subnet scanning is disabled there.

## Status meaning

`online`: USB device identity present / TCP connection succeeds. Not paper/cutter/cover/temperature confirmation. `offline`: absent/unreachable. `unknown`: not probed or enumeration failed. `busy`: current hardware transfer, visible in printer list; job `printing` events also indicate activity. `error`: representable in protocol; actual job has structured errors. USB changes are checked at most once every ten seconds, not OS hotplug notification; no claim of instantaneous unplug detection. Probing skips the active printer when observed, but is advisory and cannot reserve hardware.

`completed` test print means bytes sent. **Inspect the paper** to validate encoding, alignment, clipping and cutter. A failed/incomplete physical print despite successful writes needs model-specific status commands and a human decision; do not auto-replay.

## ESC/POS variants

GS v 0 raster support is assumed; some printers need a different image command, pacing or driver. Printer-specific code pages are not used for Persian. Rasterization increases byte volume and print time. QR/barcode/cash drawer commands differ by model/firmware and are not exposed to the remote v1 document schema. Never enable a cash drawer command without matching voltage/pin/timing documentation.

No real model is certified by this change. Track manufacturer, model, firmware, USB driver/interface, dot width, raster/cut behavior and OS/browser in the hardware acceptance sheet.
