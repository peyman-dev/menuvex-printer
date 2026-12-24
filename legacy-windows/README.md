# MenuVex Hub Legacy — Windows 7 SP1 candidate

A separate C++17 / Win32 print-only implementation for older cashier computers. It does not replace MenuVex Hub's modern Rust/Tauri device center and does not implement its multi-transport discovery. No Electron, WebView2, Node.js, Rust toolchain or browser extension is required on the cashier's computer. The application uses static MSVC runtime linkage; the installer is per-user NSIS.

**Page printing (the screen itself):** a `page` document is the finished page from the website
(`png` rendered at the printer's exact dot width plus an optional `html` copy). It is decoded with
the Windows Imaging Component and printed without any local invoice template, rescaling or
re-wrapping, so the paper matches the page the cashier sees; only blank edge rows are trimmed and
32 blank rows plus the configured cut are added. If the image cannot be decoded, the same page is
laid out by the installed HTML engine (MSIE, no WebView2) at the same dot width — never re-designed.
Scripts, frames and remote resources are refused. `agent.status` advertises `capabilities:
["page", "escpos"]`. The semantic `invoice`/`receipt` documents still exist for older websites.

**Raw printing (the website's own bytes, USB = LAN):** an `escpos` document is the byte stream the
site already sends to a LAN printer (`commands` plus base64 `data`). It is written to the Windows
queue **verbatim** — no initialize, feed or cut is added and nothing is re-rendered — so the USB
printer prints exactly what the LAN printer prints instead of a receipt this agent laid out. The
decoded stream is capped at 1 MiB and must start with a recognized ESC/POS command
(`RAW_ESC_POS_INVALID` / `RAW_PAYLOAD_TOO_LARGE` otherwise, with nothing sent to the printer). An
older site that sends only `invoice` gets the agent's invoice design; that difference is visible in
the queue window, which now shows `documentType` for every job. For configured Windows queue
profiles, `printers.list`, `printer.get` and `printer.save` responses also include the derived
`rawPassthrough: true` flag. This lets the existing MenuVex website select its own ESC/POS bytes for
USB/Spooler jobs rather than falling back to `receipt`; the flag is response-only and is not saved
in the local printer profile. Direct LAN profiles report `false` to preserve their existing route.

**Status: source implementation / supervised test candidate. A successful Windows Server 2022 CI build is not a Windows 7 compatibility certificate.** Actual Windows 7 SP1 x86/x64, the specific cashier printer/driver, Persian output and old-browser integration must pass acceptance before nationwide rollout. The installer is not signed. Never download replacement KERNEL32 DLLs or disable OS security.

## What is implemented

- Native Win32 window, system tray, close-to-hide, explicit Quit, single-instance mutex and optional default-on HKCU login startup.
- Windows installed-printer discovery (local and connected Windows queues), named persistent profiles, invoice/kitchen/bar routes, independent test print and queue/cancel UI. The queues are also exposed over the protocol as `printers.installed`, and `queue.clear` empties the queue (cancels queued jobs, deletes finished history, never touches a `printing` job) — both identical to the modern agent.
- Windows RAW spooler transport using OpenPrinter/StartDocPrinter/WritePrinter. Printer drivers must pass ESC/POS unchanged; do not use XPS/host-based-only drivers. No WinUSB driver replacement is performed.
- Direct LAN TCP/9100 transport (Winsock2) to a manually entered private RFC1918 IPv4 with a configurable port and deadlines (no DNS, public, loopback or link-local). A per-printer connection-type selector chooses a Windows queue or a LAN IP, plus a connection probe. Automatic network scanning is disabled in this Legacy build.
- SQLite WAL + FULL sync, immutable profile snapshots, unique logical IDs, 256-active-job cap, FIFO per printer, crash recovery, safe pre-submission retries, no automatic replay after uncertain submission.
- `page` document (PNG rendered by the website at `widthDots`, optional HTML fallback) printed
  as received: WIC decode → 1-bit dots → bounded GS v 0 stripes → feed + optional cut. No local
  template, no rescaling; a width mismatch fails with `PAGE_SIZE_MISMATCH`.
- `escpos` document (the website's own ESC/POS bytes) transported verbatim, so a site that already
  prints over LAN/9100 keeps the identical receipt on a USB/Windows queue. Nothing is added to the
  byte stream; the queue row shows `documentType` so a mixed `invoice`/`page`/`escpos` setup is
  diagnosable on the cashier PC.
- Semantic invoice/receipt → bundled Noto Sans Arabic + Uniscribe shaping/BiDi + GDI raster → bounded GS v 0 ESC/POS stripes. Paper mm, actual dots, copies, font size and cutter configurable locally. The printed design follows the modern Agent: a 2% side margin, Persian lines on the right margin and number-only lines on the left margin (a line's direction is decided by its first strong character), solid **pixel** separator rules instead of a dashed font line, and thousands-separated amounts (`240000` → `240,000`, presentation only — no conversion). Invoice items keep the stacked `name` then `quantity × unit price = line amount` form, so the cashier can still check the arithmetic on paper. The optional app-template invoice fields (`title`, `address`, `phone`, `date`, `status`, `orderType`, `table`, `note`, `currency`, `subtotal`) are accepted with the same limits as the modern agent and printed as plain labelled lines when present; nothing is invented locally. See [the design section](../docs/escpos.md#printed-design); the modern Agent is the reference implementation and the preview tool mirrors it.
- Loopback-only WebSocket v1, exact Origin/Host/path checks, mutual HMAC-SHA256 handshake using BCrypt, 256-bit Credential Manager key, local reveal/rotation, size/rate/authentication limits and events/resync. No browser-origin configuration mutation.
- Isolated spooler child process with a 60s parent deadline. A blocked driver cannot block the WebSocket thread. The child writes a tiny progress file (`payload-*.status`: `stage`, `win32`) next to its private payload, so the parent classifies the result honestly instead of calling everything ambiguous:
  - `stage` 1–3 (cannot open the queue, `StartDocPrinter`/`StartPagePrinter` rejected) → **nothing was handed over**: `PRINTER_OFFLINE` / `SPOOLER_REJECTED` / `SPOOLER_ERROR`, retryable, never shown as “may have printed”; the empty document is aborted so no blank page stays in the queue.
  - `stage` ≥ 4 (recorded _before_ the first `WritePrinter`) and any later failure or deadline → `PRINT_OUTCOME_UNKNOWN`, never auto-replayed. An earlier copy being sent makes a later copy failure ambiguous too.
  - The log records the code plus the Win32 number (for example `SPOOLER_REJECTED/1801`), which is what identifies a driver that cannot pass RAW ESC/POS unchanged (an XPS/host-based driver still prints the Windows test page, so the vendor test page is not a RAW test). The window's status line explains the last failed job in Persian, because the queue row can only show a code.
- User-only data directory DACL (plus SYSTEM), bounded/rotated lifecycle-code-only log, private temporary spool data and deletion after normal handoff. No receipt content/key logged.
- Connection diagnostics: the title bar shows `127.0.0.1:<port>` when the listener is up. A browser reports a refused upgrade (foreign Origin, wrong Host/path, too many clients) and an absent listener with the same generic error, so the window's status line names the rejected Origin/Host (memory only) and the log records the code only (`ORIGIN_NOT_ALLOWED`, `HOST_MISMATCH`, `PATH_NOT_ALLOWED`, `TOO_MANY_CONNECTIONS`, `SERVER_STOPPED`). Steps for operators: [`../docs/troubleshooting-local-agent-fa.md`](../docs/troubleshooting-local-agent-fa.md).
- The tray icon is not required to serve the website: if Explorer is not ready at login (`Shell_NotifyIcon` timeout on slow PCs) the agent keeps listening, retries every 3 s, re-adds the icon on `TaskbarCreated`, and never starts hidden or hides on close while no icon exists.

## What is deliberately different

A printer is described truthfully as `connection: { type: "spooler", queueName: "..." }` for a Windows queue, or `connection: { type: "network", host, port }` for direct LAN — the `network` form is identical to the modern Agent and already accepted by the shared SDK. Old SDK copies that validate only `usb` / `network` must be updated before pairing a `spooler` printer; `sdk/tests/spooler.test.ts` covers compatibility. The modern Tauri backend is unchanged and still configures its own USB/network profiles.

The wire handshake, semantic documents, job schema and command names match `docs/protocol.md`. `completed` means the bytes were handed to the transport — to the Windows spooler for a queue (not physical paper; the queue may still hold an offline job), or accepted over TCP for direct LAN. Status is `unknown` unless Agent itself is sending (`busy`). Do not falsely show that an installed queue is physically online. Windows queue discovery does not provide USB hotplug monitoring. The UI deliberately tells operators to inspect Windows Devices and Printers for physical status.

LAN in Legacy offers two options per printer. Direct LAN: enter the printer's private IPv4 and port (normally 9100); no DNS, public, loopback or link-local address is accepted and the port is adjustable locally, exactly like the modern Agent — no Windows driver is needed. Windows queue: install the LAN printer as a Windows RAW spooler queue (e.g. an approved Standard TCP/IP port/driver) and select it, when a vendor driver is required. Use the "check connection" probe to confirm reachability; a successful probe only opens the TCP connection and is not proof of paper output.

Legacy has a separate data directory and Credential Manager entry; modern credentials/history are not silently imported. Both default to port 8765: **quit the other Agent before using Legacy**. Do not migrate jobs between their independent DBs automatically. Reconcile queued/unknown jobs before switching variants. On port conflict the UI remains available and the worker pauses; change port and Quit/reopen if intentionally using another port. The website CSP/SDK must use the same port.

The native UI uses Persian controls/tray labels, right-to-left captions, a green/light palette and a Persian-capable system font. Technical fields remain LTR. It does not recreate the complete React UI, require WebView2 or launch a browser to show local secrets. See `../docs/connection-compatibility-fa.md` for website schema migration and UI limitations.

## Building (developer/CI machines only)

Prerequisites: Visual Studio 2022 C++ x86/x64 tools, Windows SDK, CMake 3.24+, Git, NSIS, Node.js 22/npm for the real SDK integration tests. All C++ dependencies are pinned to immutable revisions in CMakeLists.txt. JSON, SQLite, WebSocket++ and standalone Asio sources are fetched only on build machines.

```powershell
npm ci
powershell -NoProfile -File scripts/build-legacy.ps1
```

`-InstallBuildTools` additionally permits installation of NSIS via Chocolatey on the CI machine; this is never run by customer installers. Existing `Build MenuVex Installers` Windows CI calls this build script through the installer-collection stage. No new GitHub workflow permissions are required because the existing workflow is unchanged. Non-Windows build jobs and modern app runtime are unchanged.

Outputs, only after tests/import audit/NSIS succeed:

```text
dist/legacy-installers/x86/MenuVex-Hub-Legacy-1.0.0-windows7-x86-setup.exe
dist/legacy-installers/x64/MenuVex-Hub-Legacy-1.0.0-windows7-x64-setup.exe
```

The installers come from the dedicated `MenuVex Hub Legacy (Windows 7) installer` workflow (`.github/workflows/legacy-win7-installer.yml`), which runs this script on a Windows runner: start it from **Actions → Run workflow** or open a pull request that touches `legacy-windows/**`, then download the `MenuVex-Hub-Legacy-Windows7` artifact (14-day retention). The modern `MenuVex-Installer-Windows-x64` artifact contains **only** the Windows 10/11 agent: never give a Windows 7 cashier its root setup.exe. Each legacy folder includes a checksum, manifest, import audit and redistribution licenses; the run page also lists every file with its SHA-256.

### Building on Linux/macOS (no Visual Studio)

`scripts/build-legacy-cross.ps1` compiles both architectures with the pinned Zig/LLVM-MinGW
toolchain, writes the same `dist/legacy-installers/<arch>/` layout (binary, SHA-256, import audit,
manifest) and refuses a binary whose imports match the release deny-list:

```sh
pwsh scripts/build-legacy-cross.ps1              # x86 + x64 binaries
pwsh scripts/build-legacy-cross.ps1 -Installer   # also the NSIS setup.exe when makensis exists
```

The script pins tool and dependency versions itself: Zig 0.14.1 from the `ziglang` wheel, the same
immutable dependency revisions as CMakeLists.txt, retried downloads, an embedded icon/font/manifest
through `zig rc`, and an import audit that matches the deny-list against the imported **symbols**
(matching it against DLL file names could never fire). Zig names the ia32 target `x86-windows-gnu`;
`i686-...` is rejected.

This is a developer/test path, not the release path: it statically links the LLVM-MinGW runtime,
which imports the `api-ms-win-crt-*` Universal CRT DLLs (present on Windows 7 SP1 only with the
Universal CRT update, KB2999226). The MSVC candidates from the workflow are the ones distributed to
cashiers. Neither candidate is signed.

## Compatibility guards (necessary, not sufficient)

`WINVER`, `_WIN32_WINNT`, `NTDDI_VERSION` target Windows 7, subsystem is 6.01, and no WebView is linked. Installer refuses pre-Win7/SP1 and refuses x64 on a 32-bit OS. `dumpbin /imports` rejects known newer kernel/UI API imports, dynamic CRT/API-set dependencies and WebView2. This is a conservative static denylist, not a complete recursive OS API compatibility proof. Do not remove a failing guard merely to get a green build; inspect it, use a verified compatible toolchain, and test on clean Win7 images. Modern compiler/stdlib updates can change minimum OS requirements even with these defines.

## Tests

- Portable core tests: schema/unknown/duplicate fields, limits, semantic invoice, `page`/`escpos` contracts (byte-for-byte passthrough, base64, size cap, command signature, markup refusal), raster bytes, persisted queue/dedup + reported `documentType`, concurrency, retry/backoff, cancellation and crash recovery. No production fake transport. They build with any C++17 compiler against the pinned sqlite3.c and nlohmann/json headers: `g++ -std=c++17 -Ilegacy-windows/src -I<json>/single_include -I<sqlite3> legacy-windows/tests/core_tests.cpp legacy-windows/src/core.cpp sqlite3.o`.
- Windows integration executable: actual new SDK + WebSocket + BCrypt mutual HMAC + SQLite + Uniscribe/GDI renderer; test-only handoff counts physical transport attempts (no actual printer). Test key constructor is gated by `MENUVEX_TESTING`; no environment-key override in the shipped executable.
- Build script runs CTest for x86 and x64 and audits the shipped executable, then packages it. Physical driver calls remain a manual acceptance requirement.

## Cashier setup

1. Check Control Panel → System → System type: choose x86 for 32-bit; x64 for 64-bit. `winver` alone does not tell architecture.
2. Install the matching Legacy setup.exe; do not install any developer packages.
3. Ensure the thermal printer is already installed in Windows and its vendor test works.
4. Quit modern Agent. Open Legacy → choose the connection type: for a Windows queue, Refresh Windows printers and pick the exact queue; for direct LAN, enter the printer's private IP and port 9100 → set profile name, paper/dots, role → Save settings.
5. Test print. Inspect joined Persian letters, mixed numbers, long-line wrapping, clipping and cutter on real paper.
6. Update the website SDK for `spooler`. Pair using the local reveal button only on the official MenuVex origin. No plain key in localStorage.
7. Keep unknown-outcome jobs out of automatic retries; inspect the Windows queue and actual paper first.

Uninstall requires tray Quit, removes app/shortcuts/startup registry/uninstall entry and retains DB/credential for safe reinstall. Receipt retention/decommissioning requires explicit administrator approval: data `%LOCALAPPDATA%\MenuVexPrinterLegacy`, credential `MenuVex.Printer.Legacy.Pairing.v1`. Unexpected shutdown can leave a private `payload-*.json`; after fully stopping parent/child processes, a technician can remove stale payload files, but never delete dedup DB rows merely to force printing.

## Release acceptance checklist

- Clean Windows 7 SP1 x86 AND x64, no developer runtimes: install, launch, tray, login startup, upgrade/uninstall, OS import/load behavior.
- Printer plugged/unplugged/offline/paused/out of paper; driver blocking; killed child; system restart during handoff; duplicate events; second-copy failure; multiple profiles.
- Real Persian invoices at actual 58mm/80mm dot widths; correct direction, shaping, punctuation/Latin/digits and wrapping.
- Existing Windows driver RAW support; no disruption of vendor print tools or other POS software. LAN Windows queue if used.
- Old browser + real HTTPS PWA compatibility, CSP, HMAC/IndexedDB persistence and reconnect. No guarantee that an outdated browser can run the modern Next.js site. Windows 7/browser security risk remains; network isolation and least-privilege cashier accounts reduce but do not eliminate it.
- Auth denial, replay, oversized/deep JSON, unknown commands, slow clients, locked Credential Manager, missing spooler service, disk full.
- Signing/distribution policy and accurate legacy download labels. No nationwide support claim until the matrix is signed off.
