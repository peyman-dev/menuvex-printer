# Development and test evidence

## Environment

Node 22 / npm; Rust stable (minimum declared 1.85; resolved dependencies may require a newer stable); C toolchain for bundled libusb/SQLite; Linux pkg-config, DBus and GTK/WebKit desktop packages. `src-tauri` is a standalone Cargo package. No root Cargo workspace is needed. `desktop` is the default feature; disable it for core tests.

```sh
npm ci
npm test
npm run build
npm run test:rust
npm run tauri -- dev
```

Disable autostart in development Settings to avoid registering a transient `target/debug` executable. Debug WS origins are only localhost/127.0.0.1:5173. The Agent's own Vite UI uses 1420 and native IPC, not this PWA origin whitelist. Do not add the hosted preview domain to the hardware bridge's production allowlist.

## Tests

- `sdk/tests/client.test.ts`: isolated test-only socket, real WebCrypto and fake IndexedDB test backend. Auth, single persistent connection, reconnect refresh, duplicate coalescing, ID conflict, subscriptions, control-byte rejection, key persistence/non-extractability, origin binding, durable migration assignment and no fallback after uncertain sends.
- Rust inline unit tests: strict protocol, origins/HMAC replay, network target validation, ESC/POS bytes/raster dimensions, receipt design planner (`print/layout.rs`: money grouping, writing direction, columns, emphasis, footer/order-number handling), config bounds, queue persistence, dedup, conflict, retry/backoff/cancel, crash recovery, test-only transport pipeline.
- `npm run preview:receipt`: renders the receipt design to PNG with HarfBuzz on the bundled font and asserts the planner invariants against `print/layout.rs`, font glyph coverage of every planned character and the 4096 row limit (requires `python3 -m pip install uharfbuzz freetype-py pillow`). The active installer workflows do not run this preview; run it locally before reviewing receipt-layout changes. See [tools/receipt-preview](../tools/receipt-preview/README.md).
- `server::integration::sdk_to_real_agent`: real loopback WebSocket, actual Rust auth, SQLite, actual Persian renderer and a `#[cfg(test)]` counting transport. It launches `sdk/tests/live.test.ts` through npm; the **real SDK** submits and repeats a job; the test asserts one transport handoff. No keychain/hardware is required for this test. `npm ci` must precede Cargo tests.
- `npm test` alone intentionally skips the live test unless the Rust harness supplies an ephemeral port/secret. Never interpret that skip as an integration pass. Test secrets are scoped to the test child environment; production does not support environment-based key overrides.

## Evidence from this checkout (2026-12-07)

| Check                                             | Result                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm ci --ignore-scripts --no-audit --no-fund`    | Passed                                                                              |
| `npm run build`                                   | TypeScript and Vite production build passed                                         |
| `npm test`                                        | 27 passed; 1 live Rust integration test skipped                                     |
| `node --test scripts/tests/*.test.mjs`            | 5 installer-collector tests passed                                                  |
| `git diff --check` and Tauri JSON parsing         | Passed                                                                              |
| Rust/Cargo/rustfmt                                | Not installed; Rust compilation, formatting and unit/integration tests were not run |
| CMake, NSIS and PowerShell                        | Not installed; Windows Legacy build and installer were not run                      |
| Native desktop bundles, signing and real hardware | Not tested; no compatibility or physical-print validation is claimed                |

The active installer workflows are `.github/workflows/installers.yml` and `.github/workflows/legacy-win7-installer.yml`; they build unsigned test candidates. Check Actions for the run associated with the exact commit before using an artifact. The current local checkout has not had its Rust or Windows-native changes verified by a build.

The active modern workflow resolves Cargo dependencies and uploads its generated `Cargo.lock` separately for review. Before a production release, review and commit the real lockfile, then build with locked dependencies. Do not fabricate a lockfile without resolving the actual dependency graph.

## Formatting

Use `npx prettier --write src sdk docs README.md '*.json' vite.config.ts` for TypeScript/CSS/docs, and `cargo fmt --manifest-path src-tauri/Cargo.toml` for Rust. `rustfmt` is not installed in this workspace, so Rust formatting remains pending native verification.

## Subsequent operator-reported native verification

The owner provided terminal output showing 18/18 Rust tests passing on Linux x86_64, including `server::integration::sdk_to_real_agent`, after commit `fddc83f`. A desktop screenshot also shows the Agent ready. These are owner-reported results, not tests rerun in this sandbox. Windows/macOS builds, installed-package tests, signing and physical printer output remain unverified.
