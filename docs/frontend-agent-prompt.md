# Frontend-agent prompt: integrate MenuVex Hub

Use this prompt when integrating the MenuVex Hub local device service with the MenuVex frontend. Keep integration additive: existing browser printing paths and business/order logic must continue to work.

---

You are working on the MenuVex frontend. Integrate the local MenuVex Hub print service using the compatible SDK published from this repository. Do not implement a second WebSocket protocol, WebUSB transport, ESC/POS encoder, or print queue in the frontend.

## Required behavior

1. Use one long-lived `PrinterAgentClient` per application and the SDK's `MenuVexAgentPrinter`/routing helpers. Pair through the application's existing pairing UI and let the SDK store the secret as a non-extractable WebCrypto key. Never log, persist, or send the pairing secret to an application server.
2. The agent listens on the configured loopback port (default `8765`). In browser code, use the SDK's relative/local-agent behavior; do not point browser-facing code at a sandbox, development server, or another machine's `localhost`.
3. Check `spoolerQueueName(printer.connection)` **before** checking `connection.type`. A defined queue name means the descriptor is an installed OS print queue; show it as a spooler and never call `navigator.usb`, request a USB permission, or route it through the legacy WebUSB printer. This works for both `{ type: "spooler", queueName }` and the backward-compatible USB-shaped descriptor `{ type: "usb", vendorId: 0, productId: 0, serial: "queue:<queue name>", ... }`.
4. Continue to support real USB and private-LAN printers. Do not interpret a normal nonzero USB VID/PID descriptor as a spooler. `printers.installed` lists OS queues. The legacy `discover.network` RPC and SDK `discoverNetwork()` method are deprecated and return `DISCOVERY_REQUIRES_SELECTION`; all automatic subnet scans must run in the Hub UI after an operator explicitly chooses a local interface and authorized subnet. A successful probe is not proof that paper printed—ask the operator to inspect a test print.
5. Treat `completed` as transport/spooler handoff, not proof of physical output. Use stable unique job IDs derived from the order/print purpose and never silently create a new ID to retry an uncertain result. On reconnect, refresh queue state and reconcile by job ID rather than automatically replaying.
6. **The printed design belongs to the website.** Never let the agent lay out a receipt that the app already designs, and never let two printers of the same role print two different designs. Choose exactly one of these per printer role:
   - `document: { type: 'escpos', data: base64(bytes) }` (or `commands: [...]` for short sequences) — the **exact byte stream the app already sends to a LAN printer**. The agent forwards it verbatim (no fonts, no added initialize/feed/cut), so LAN and USB print the identical receipt. This is the right document when the app already produces ESC/POS.
   - `document: { type: 'page', png, html }` — the finished receipt captured as an image at the printer profile's exact `widthDots` (never rescaled). Use it when the app renders its receipt to a canvas.
   - `document: { type: 'invoice' | 'receipt', ... }` — only when the **agent** may own the design (an older site without its own receipt renderer). Totals, currency, dates and business data must come from the existing order adapter; never derive or invent them.
     Do not send arbitrary printer commands, cash-drawer pulses, or frontend-side paper-width overrides. Raw documents are capped at 1 MiB and must start with a recognized ESC/POS command (`RAW_ESC_POS_INVALID`), so a broken payload fails the job instead of printing garbage.
7. Check `capabilities` in `agent.status` before relying on the website-owned documents: the Legacy (Windows 7) agent reports `["page", "escpos"]`. Also inspect each configured printer from `printers.list`/`printer.get`: Legacy reports response-only `rawPassthrough: true` for `connection.type === "spooler"`, which lets the existing website-owned ESC/POS bytes be used on that Windows queue. Do not infer this per-printer capability for other agent builds or transports; if it is absent, retain the existing compatibility fallback and make the capability gap visible.
8. Treat `connection.type` as `network | usb | spooler` on the wire and call `spoolerQueueName(connection)` first. If your own validator ever rejects a printer with `invalid_union` / "Unsupported printer connection type", the fix is to align the validator with the agent — never to stop calling `printers.list`, and never to treat it as a USB permission problem.

## Receipt text conventions

Only applies to the semantic documents (`invoice`, `receipt`) above. For free-form `receipt.lines`, ordinary text is aligned by writing direction. The renderer also supports these explicit layout hints:

- A line of at least three dash/equal/box-rule characters (for example `----------------`) becomes a full-width pixel rule; do not use a box-drawing glyph as a visual separator.
- A line beginning with `[center]` (or `[center]:`) is centered after the marker is removed.
- A line with two to four pipe-separated cells, such as `شرح کالا | تعداد | مبلغ`, is laid out as columns from right to left. The first cell occupies the rightmost column, the last occupies the leftmost, and intermediate cells are centered. The renderer wraps cells to the configured paper width.
- An empty line adds vertical spacing.

Prefer plain values from the order data and let the renderer handle Persian shaping, direction, wrapping, columns, and rasterization.

## SDK usage sketch

```ts
import { PrinterAgentClient, spoolerQueueName } from '@menuvex/printer-agent';

const agent = new PrinterAgentClient();
await agent.connect();
const printers = await agent.getPrinters();
const status = await agent.getStatus();

for (const printer of printers) {
  const queueName = spoolerQueueName(printer.connection);
  if (queueName) {
    // Show “Windows/CUPS queue: <queueName>”; do not treat this as direct USB.
  }
}

const bytes = buildEscPosReceipt(order); // the same bytes the LAN/9100 path prints
await agent.print({
  jobId: `order:${order.id}:raw`,
  printerId: selectedPrinterId,
  document: { type: 'escpos', data: base64(bytes) },
});

// Or, when only the agent may design the receipt:
await agent.print({
  jobId: `order:${order.id}:invoice`,
  printerId: selectedPrinterId,
  document: {
    type: 'invoice',
    data: {
      storeName: order.storeName,
      orderNumber: order.number,
      items: order.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
      total: order.total,
      currency: order.currency,
    },
  },
});
```

Adapt the import path and existing application types to the actual package version; do not copy this sketch verbatim if the project already has a provider or order adapter. Add tests for spooler and USB descriptors, an unavailable agent, duplicate job IDs, reconnect/reconciliation, a raw document that reaches the transport unchanged, and the existing legacy fallback policy.

## Paper-width test

The test ticket prints the configured paper profile in millimeters and dots, plus a sample column row and separator. ESC/POS and generic OS spooler APIs cannot reliably detect the physical roll width, so present this as the saved profile setting and ask the operator to compare the paper output with the printer manual. Never claim automatic hardware width detection. A `page` document must be rendered at the profile's exact dot width; `escpos` needs no width because the bytes already encode it.
