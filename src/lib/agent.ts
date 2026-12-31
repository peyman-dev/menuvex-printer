import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Printer, PrintJob, AgentStatus } from '../../sdk/src/types';
import { localizedErrorTitle } from '../i18n/errors';
export const desktop = isTauri();
/** Shipped agent version (kept in sync with package.json / Cargo.toml / tauri.conf.json). */
export const APP_VERSION = '2.0.5';
export type PrinterConfig = Omit<Printer, 'status'>;
export interface RawPrinterSettings {
  raw_target: string | null;
  force_raw: boolean;
  created_generic: boolean;
}
export interface Config {
  port: number;
  maxAttempts: number;
  autostart: boolean;
  /** Local-only raw ESC/POS gate and operator selections, persisted under `raw_passthrough`. */
  raw_passthrough: {
    enabled: boolean;
    /** Decoded-byte limit, 1 KiB–1 MiB and always bounded by the protocol hard cap. */
    max_bytes: number;
    /** Keyed by stable printer ID; websites cannot update this local map. */
    printers: Record<string, RawPrinterSettings>;
  };
  printers: PrinterConfig[];
  routes: { role: string; printerId: string; autoPrint: boolean }[];
}
export interface UsbDevice {
  connection: Extract<Printer['connection'], { type: 'usb' }>;
  manufacturer: string | null;
  product: string | null;
  accessible: boolean;
  accessError?: { code: string; message: string } | null;
}
export interface RawPrinterInfo {
  queueName: string;
  platform: string;
  driverName: string | null;
  portName: string | null;
  isGenericTextOnly: boolean;
  availableUsbPorts: string[];
}
export interface DiscoveredBluetooth {
  address: string;
  name: string | null;
  manufacturer: string | null;
  /** `bluetoothClassic` (SPP serial port) or `bluetoothLe` (GATT). */
  kind: string;
  devicePath: string | null;
  peripheralId: string | null;
  rssi: number | null;
  serviceUuids: string[];
  /** Name heuristic only — never proof that the device is a printer. */
  likelyPrinter: boolean;
}
export interface BluetoothSupport {
  classicSupported: boolean;
  classicDetail: string;
  bleSupported: boolean;
  bleDetail: string;
  os: string;
}
export interface DiagnosticIssue {
  code: string;
  severity: string;
  printerId?: string | null;
  title: string;
  detail: string;
  action: string;
  /** Raw technical context (failing job code/message) for the expandable details section. */
  technicalDetail?: string | null;
}
export interface PairingInfo {
  port: number;
  secret: string;
  /** True only when this key was just generated/rotated and not yet consumed by the UI. */
  generatedNew: boolean;
  url: string;
}
export interface HostInfo {
  os: string;
  osDisplayName: string;
  arch: string;
  archDisplay: string;
  distroId: string;
  distroName: string;
  distroVersion: string;
  prettyName: string;
}
export interface UsbSupport {
  compiledIn: boolean;
  detail: string;
  os: string;
}
/** Result of the unified parallel discovery sweep (`discover_all` desktop command). */
export interface UnifiedDiscovery {
  usb: UsbDevice[];
  usbBackendEnabled: boolean;
  usbError: { code: string; message: string } | null;
  network: { host: string; port: number }[];
  spoolerQueues: string[];
  bluetooth: DiscoveredBluetooth[];
  bluetoothBackendEnabled: boolean;
  bluetoothError: { code: string; message: string } | null;
}
export interface RawTargetCreated {
  queueName: string;
  driverName: string;
  portName: string;
  created: boolean;
}
export function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!desktop)
    return Promise.reject(
      new Error(
        'این صفحه پیش‌نمایش رابط است. برای دسترسی به سخت‌افزار، برنامه دسکتاپ را نصب و اجرا کنید.',
      ),
    );
  return invoke<T>(command, args);
}
export function rpc<T>(type: string, fields: Record<string, unknown> = {}): Promise<T> {
  return call('local_command', {
    request: JSON.stringify({ version: 1, requestId: crypto.randomUUID(), type, ...fields }),
  });
}
export const api = {
  config: () => call<Config>('get_config'),
  save: (config: Config) => call<void>('save_config', { config }),
  printers: () => rpc<Printer[]>('printers.list'),
  queue: () => rpc<PrintJob[]>('queue.list'),
  status: () => rpc<AgentStatus>('agent.status'),
  discover: () => call<UsbDevice[]>('discover_usb'),
  discoverNetwork: () => rpc<{ host: string; port: number }[]>('discover.network'),
  installed: () => rpc<{ queueName: string }[]>('printers.installed'),
  clearQueue: () => rpc<{ cancelled: number; removed: number }>('queue.clear'),
  test: (printerId: string) =>
    rpc<PrintJob>('printer.test', { printerId, jobId: `test:${crypto.randomUUID()}` }),
  cancel: (jobId: string) => rpc<PrintJob>('queue.cancel', { jobId }),
  retryJob: (jobId: string) => call<PrintJob>('retry_job', { jobId }),
  discoverBluetooth: () => call<DiscoveredBluetooth[]>('discover_bluetooth'),
  bluetoothStatus: () => call<BluetoothSupport>('bluetooth_status'),
  usbStatus: () => call<UsbSupport>('usb_status'),
  hostInfo: () => call<HostInfo>('host_info'),
  discoverAll: () => call<UnifiedDiscovery>('discover_all'),
  pairingInfo: () => call<PairingInfo>('pairing_info'),
  rotateSecret: () => call<void>('rotate_secret'),
  diagnostics: () => call<DiagnosticIssue[]>('diagnostics'),
  probe: (printerId: string) => call<string>('test_connection', { printerId }),
  rawPlatform: () => call<string>('raw_printer_platform'),
  rawPrinterInfo: (queueName: string) => call<RawPrinterInfo>('raw_printer_info', { queueName }),
  createGenericRawTarget: (printerId: string, sourceQueue: string) =>
    call<RawTargetCreated>('create_generic_raw_target', { printerId, sourceQueue }),
  rawTest: (printerId: string) => call<PrintJob>('test_raw_print', { printerId }),
};
/**
 * Localized headline for any thrown value: the agent's machine code is mapped through the
 * i18n error catalog, so the primary UI never shows raw codes or untranslated backend text.
 * The technical original stays available via `describeAgentError` for details sections.
 */
export function errorText(e: unknown): string {
  return localizedErrorTitle(e);
}

/** Copy text to the clipboard (Tauri clipboard plugin in the desktop app, with a WebView
 * clipboard fallback). Returns false when neither path is available; callers then offer a
 * manual-copy affordance instead of pretending success. */
export async function copyText(text: string): Promise<boolean> {
  if (desktop) {
    try {
      const { writeText } = await import('@tauri-apps/plugin-clipboard-manager');
      await writeText(text);
      return true;
    } catch {
      /* fall through to the WebView clipboard API */
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
