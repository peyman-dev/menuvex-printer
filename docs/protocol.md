# Protocol v1

Endpoint: `ws://127.0.0.1:8765/` (configurable high port). UTF-8 JSON text only; max 12 MiB per message (a `page` image dominates that budget; semantic documents are far below it). Exact production Origins: `https://menuvex.ir`, `https://www.menuvex.ir`. Debug builds additionally allow exactly `http://localhost:5173` and `http://127.0.0.1:5173`. Missing/null origins, alternate Host names, query strings and other paths are rejected at upgrade. No URL token.

## Authentication

Agent sends:

```json
{
  "type": "hello",
  "version": 1,
  "agentVersion": "1.0.0",
  "authentication": "hmac-sha256",
  "serverProof": "<base64 server HMAC>",
  "nonce": "<base64 of 32 random bytes>"
}
```

PWA imports the locally supplied 32-byte base64 secret as non-extractable WebCrypto HMAC/SHA-256 signing key, stores the CryptoKey in IndexedDB, and computes:

```text
base64(HMAC-SHA256(key, UTF8("menuvex-print-agent:v1\n" + nonce + "\n" + exactOrigin)))
```

First verify `serverProof` using the same key with the distinct message domain `menuvex-print-agent:server:v1\n<nonce>\n<origin>`. Only a key-holding Agent should receive authenticated commands. Then within ten seconds:

```json
{ "version": 1, "requestId": "auth:1", "type": "authenticate", "proof": "<base64 signature>" }
```

Success: `{"type":"authenticated","version":1,"requestId":"auth:1","agentVersion":"1.0.0"}`. Failure returns `AUTH_FAILED` and closes. Fresh nonce each connection prevents proof replay. Only one authentication attempt per socket. Authentication is stronger than sending a reusable plaintext token every connection; version 1 uses proof, **not** the request's illustrative `token` field.

## Commands

Every request has `version: 1`, unique correlation `requestId`, and `type`. Unknown fields and commands rejected. IDs: 1–128 ASCII alphanumeric, `-`, `_`, `:`, `.`. Integers must be integers, not strings. No control characters except newline in document text.

| Type                 | Additional fields          | Response data                                                              |
| -------------------- | -------------------------- | -------------------------------------------------------------------------- |
| `hello`, `ping`      | none                       | version, agentVersion                                                      |
| `agent.status`       | none                       | ready, agentVersion, port, routes, serverError; Legacy adds `capabilities` |
| `printers.list`      | none                       | configured printers with status; Legacy adds per-printer `rawPassthrough`  |
| `discover.network`   | none                       | deprecated; returns `DISCOVERY_REQUIRES_SELECTION` to prevent implicit scans |
| `printers.installed` | none                       | OS print queues `[{queueName}]` (spooler/CUPS)                             |
| `printer.get`        | printerId                  | one configured printer                                                     |
| `printer.save`       | printer                    | the saved printer (create or update by id)                                 |
| `printer.test`       | printerId, jobId           | persistent test job                                                        |
| `print`              | printerId, jobId, document | existing/new persistent job                                                |
| `print.status`       | jobId                      | job                                                                        |
| `queue.list`         | none                       | active-first / recent history, at most 500 jobs                            |
| `queue.cancel`       | jobId                      | cancelled job; only queued jobs cancellable                                |
| `queue.clear`        | none                       | `{cancelled, removed}` counts (see below)                                  |
| `agent.shutdown`     | none                       | `LOCAL_CONFIRMATION_REQUIRED` (tray only)                                  |

Successful command response:

```json
{ "type": "response", "version": 1, "requestId": "r1", "data": {} }
```

Error response:

```json
{
  "type": "error",
  "version": 1,
  "requestId": "r1",
  "error": {
    "code": "PRINTER_NOT_FOUND",
    "message": "Printer is not configured",
    "retryable": false,
    "uncertain": false
  }
}
```

Malformed envelopes may not have a usable requestId; server sends an uncorrelated error and closes. SDK validates envelopes **and** method-specific response data, uses request deadlines and rejects pending promises on disconnect.

`discover.network` remains in the version-1 envelope only for compatibility and now returns `DISCOVERY_REQUIRES_SELECTION`; it no longer scans an implicit `/24` or guessed fallback network. In MenuVex Hub, the operator must explicitly choose a currently connected private interface and an in-range subnet before the bounded Tauri discovery command runs. The SDK's historical `discoverNetwork()` helper is deprecated for this reason. A discovered endpoint is still only a candidate; protocol-specific testing and explicit registration are separate actions.

`printers.installed` lists the print queues already installed on the operating system (`EnumPrinters` on Windows, `lpstat -e` on CUPS platforms) as `[{queueName}]`, for configuring a `spooler` connection. Both agents answer it.

`queue.clear` empties the queue in one call: every `queued` job becomes `cancelled` (each emits a `print.cancelled` event) and all finished rows (`completed`, `failed`, `cancelled`) are deleted, followed by a `resync` event. A job currently `printing` is never touched — its bytes may already be at the printer. **Deleting history removes the duplicate-submission protection of those job IDs**: a cleared ID submitted again prints again. The response is `{cancelled, removed}` counts.

## Semantic documents

```json
{
  "version": 1,
  "requestId": "r1",
  "type": "print",
  "jobId": "order:1842:invoice",
  "printerId": "invoice-printer",
  "document": {
    "type": "invoice",
    "data": {
      "storeName": "نام فروشگاه",
      "orderNumber": "1842",
      "items": [{ "name": "نام کالا", "quantity": 1, "unitPrice": 240000 }],
      "total": 240000,
      "footer": "با سپاس"
    }
  }
}
```

The illustration is protocol documentation, not seeded order data. Total is supplied by the real business adapter (taxes/discounts may make it differ from sum of items); Agent does not recalculate business accounting. Item quantity 1–9999; unitPrice ≤900,000,000; total ≤9,000,000,000,000; max 100 items. Fractional quantities require a future version/business adapter, not silent rounding. Currency is not automatically converted.

Invoices also accept **optional** app-template fields, printed only when present (additive; both agents accept them): `title` (slip title, default `فاکتور فروش`; byte limit 128), `address` (500), `phone` (64), `date` (64, passed through verbatim — the agent does not read clocks or convert calendars), `status` (128), `orderType` (128), `table` (64), `note` (500), `currency` (32, the word appended to amounts, e.g. `تومان`) and `subtotal` (integer ≤9,000,000,000,000, shown as `جمع اقلام`). The agent never invents any of them: omitted fields simply do not print, amounts stay bare without `currency`, and `subtotal` is never derived from the items.

### Printing the page the website shows

A `page` document carries the **finished page** instead of business semantics: `png` is that page
rendered by the PWA at the printer's `widthDots` and base64-encoded, `html` is the same page as
markup. The agent prints what it receives — it does not build an invoice or any other template of
its own — so the paper cannot drift from the website design.

```json
{
  "version": 1,
  "requestId": "r1",
  "type": "print",
  "jobId": "order:1842:page",
  "printerId": "invoice-printer",
  "document": { "type": "page", "png": "<base64 PNG>", "html": "<div>...</div>" }
}
```

- `png` width **must** equal the printer profile's `widthDots` (128–832, multiple of 8). The agent
  never stretches or re-wraps a received page: a mismatch fails with `PAGE_SIZE_MISMATCH` instead of
  printing something that only looks similar. Transparent pixels are paper white; anything below
  brightness 160 becomes a black dot.
- Only blank edge rows are trimmed and 32 blank rows are appended before the feed and the optional
  cut, so the last printed line stays clear of the cutter.
- `html` (≤1 MiB) is the fallback for a PC that cannot decode the image — the Legacy Windows 7
  agent lays it out with the HTML engine that ships with Windows and paints it at the same dot
  width. It may not contain `<script`, `<iframe`, `<frame`, `<object`, `<embed`, `<applet`, `<link`,
  `<meta`, `<!--`, `javascript:`, `vbscript:`, `-moz-binding` or CSS `expression(`: the page is
  never allowed to run code or fetch remote resources on the cashier PC.
- At least one of `png`/`html` must be present; an empty `page` is rejected as `INVALID_JOB`.
- The modern (Windows 10/11) agent prints `png` only and answers `PAGE_RENDER_UNAVAILABLE` when a
  page without an image reaches it. The Legacy agent reports `capabilities: ["page", "escpos"]` in
  `agent.status`; a website may send `page` to agents that list it.
- Limits: `png` ≤ 8 MiB base64 (a 576-dot page is typically 40–120 KiB), `html` ≤ 1 MiB, wire
  message ≤ 12 MiB, rendered page ≤ 4096 rows. Longer pages must be split into stable part IDs.
- Page images are stored in the agent's SQLite queue like any other document, protected by the same
  job-ID deduplication; they are not written to the log.

### Printing exactly the bytes the website already prints

MenuVex Hub can use a **USB or Windows-queue** printer while the site keeps the exact byte
stream it already sends to a LAN printer. Send that stream as a raw document and the agent
transports it **verbatim** — no rendering, no font substitution, no added initialize, feed or cut:

```json
{
  "version": 1,
  "requestId": "r1",
  "type": "print",
  "jobId": "order:1842:raw",
  "printerId": "usb-cashier",
  "document": { "type": "escpos", "commands": [27, 64], "data": "<base64 of the rest>" }
}
```

- `commands` (byte array, ≤16 KiB entries) come first, then the decoded `data` (base64); nothing is
  reordered, dropped or appended. Both fields are optional individually, but a raw document must
  carry bytes.
- The decoded stream is limited to 1 MiB and **must start with a recognized ESC/POS command**
  (`ESC @`, `ESC a`, `GS !`, `GS v 0` …). Anything else is refused with `RAW_ESC_POS_INVALID`
  instead of being handed to a printer driver as an arbitrary binary document;
  `RAW_PAYLOAD_TOO_LARGE` covers the size limit.
- This is the path for "the agent must print what the website prints, on USB too": one byte stream,
  one receipt design, LAN and USB identical. It is not gated behind a local operator switch: the
  bytes are bounded, must be a recognized printer program, and only travel to the printer the
  operator already configured in the local window. Nothing here can make the agent print an
  agent-designed invoice.
- Some spooler drivers reinterpret RAW bytes (XPS/host-based drivers). That is a driver property,
  not a document one: use a RAW/ESC-POS capable or Generic/Text driver, or the LAN/9100 connection,
  and read `SPOOLER_REJECTED` in [Troubleshooting](troubleshooting.md).

Prefer `page` when the website captures its own rendered receipt as an image, and raw `escpos` when
the website already produces ESC/POS bytes. Either way the agent prints the website's design and
never invents one. A website may check `capabilities` in `agent.status` before choosing: the Legacy
Windows 7 agent lists `["page", "escpos"]`.

`receipt`: `{ "type":"receipt", "lines":["..."] }`, max 100 lines / 500 UTF-8 bytes each. Invoice store name 300 bytes, item name 300, order number 128, footer 1000. Rust byte-length limits are authoritative (JS length checks can be less restrictive for multibyte text). Rendered output ≤4096 pixel rows; longer receipts must be explicitly split into stable sub-job IDs. Raw ESC/POS is accepted only as the bounded, signature-checked `escpos` document above; no image URL, device path or drawer pulse variant is exposed. QR/barcode are encoder APIs only.

For `invoice` and `receipt` the **design** of the paper is the Agent's (right margin for Persian, left margin for amounts, pixel separators, emphasised store name and total — see [ESC/POS](escpos.md#printed-design)); the PWA only supplies semantics. `page` and `escpos` are the two documents where the **website** owns the design and the agent only transports it, so a site that sends either one prints identically on LAN and USB. `receipt` lines are printed as given, each hanging on the margin of its own writing direction. Empty `footer`/`orderNumber` simply omit their line; nothing is invented for them.

Paper mm, actual dots, copies, font and cut are stored local profile fields; no remote `width` override. Roles (`invoice`, `kitchen`, `bar`) and `autoPrint` appear in status. PWA respects them; Agent does not subscribe directly to MenuVex order events.

## Events and status semantics

- `printer.status`: `{type,version,printerId,status}`.
- `print.queued`, `print.printing`, `print.completed`, `print.failed`, `print.cancelled`: `{type,version,job}`.
- `resync`: refresh printers and queue; events are notifications, SQLite is authoritative.

Job fields: jobId, printerId, status, attempts, createdAt (Unix seconds), nextAt (Unix seconds), error (nullable); the Legacy agent also reports `documentType` (`invoice`, `receipt`, `page` or `escpos`) at the start of each queue row so the operator can see which document a job carries. Payload intentionally omitted from queue/status responses. `completed` means transport handoff, not paper verification.

On reconnect SDK authenticates and refreshes both lists; existing subscriptions survive. It does **not** automatically resend unresolved print commands. Call `getJob` then resubmit the same logical ID when appropriate.

## Legacy Windows additive printer descriptor

The separate native Legacy implementation reports `connection: { "type": "spooler", "queueName": "installed Windows queue name" }`. It must not fabricate USB VID/PID or LAN addresses. Updated SDK accepts this alongside existing USB/network descriptors. An older copied SDK may reject this new descriptor and must be updated before pairing Legacy. The modern Rust backend is unchanged. Legacy status is conservatively `unknown`/`busy`; `completed` means Windows spooler handoff, not physical paper. See `legacy-windows/README.md` for variant-specific limits and installer validation.

Legacy also adds response-only `rawPassthrough: true` to each configured `spooler` printer returned by `printers.list`, `printer.get` or `printer.save`. This tells the website that this Legacy Windows queue accepts its finished ESC/POS document through the `RAW` spooler path, so the website may choose `document.type: "escpos"` instead of falling back to semantic `receipt`/`invoice`. It is derived from the connection type, never persisted or accepted in `printer.save`; network profiles report `false`. This is a Legacy-only advertisement and does not alter the modern Rust/Tauri printer schema or behavior. The Windows printer driver must still pass RAW ESC/POS through correctly.
