import type { Connection, Printer } from '../../sdk/src/types';
import type { PrinterConfig } from './agent';

/** Richer 8-state connection state (additive `connectionState` from newer agents). */
export type ConnectionState =
  | 'connected'
  | 'disconnected'
  | 'connecting'
  | 'pairingRequired'
  | 'permissionRequired'
  | 'unavailable'
  | 'error'
  | 'reconnecting';

const STATE_LABELS: Record<ConnectionState, string> = {
  connected: 'متصل',
  disconnected: 'قطع شده',
  connecting: 'در حال اتصال',
  pairingRequired: 'نیازمند جفت‌سازی',
  permissionRequired: 'نیازمند مجوز',
  unavailable: 'در دسترس نیست',
  error: 'خطا',
  reconnecting: 'در حال اتصال مجدد',
};

export function stateLabel(state: ConnectionState): string {
  return STATE_LABELS[state];
}

export function stateTone(state: ConnectionState): 'ok' | 'warn' | 'error' | 'muted' {
  switch (state) {
    case 'connected':
      return 'ok';
    case 'connecting':
    case 'reconnecting':
    case 'pairingRequired':
      return 'warn';
    case 'permissionRequired':
    case 'error':
      return 'error';
    default:
      return 'muted';
  }
}

const STATUS_TO_STATE: Record<Printer['status'], ConnectionState> = {
  online: 'connected',
  busy: 'connecting',
  offline: 'disconnected',
  error: 'error',
  unknown: 'unavailable',
};

/** Effective connection state: prefer the agent's rich state, fall back to legacy status. */
export function connectionStateOf(printer: Printer): ConnectionState {
  return printer.connectionState ?? STATUS_TO_STATE[printer.status];
}

export const KIND_LABELS: Record<string, string> = {
  network: 'شبکه (LAN)',
  spooler: 'صف چاپ سیستم‌عامل',
  usb: 'USB مستقیم',
  bluetoothClassic: 'بلوتوث کلاسیک (SPP)',
  bluetoothLe: 'بلوتوث کم‌مصرف (BLE)',
};

/**
 * Effective transport kind of a listed printer. Newer agents publish the real kind in
 * `device.connectionType` even though the compat connection descriptor says `usb`
 * (that projection exists for older frontends — see Rust `Connection::api_value`).
 */
export function effectiveKind(printer: {
  connection: Connection;
  device?: { connectionType: string } | undefined;
}): string {
  return printer.device?.connectionType ?? printer.connection.type;
}

export function kindLabel(printer: {
  connection: Connection;
  device?: { connectionType: string } | undefined;
}): string {
  return KIND_LABELS[effectiveKind(printer)] ?? effectiveKind(printer);
}

/** Mirror of Rust `devices::normalize_hardware_id`: keep alphanumerics, uppercase. */
export function normalizeHardwareId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/**
 * Mirror of Rust `devices::hardware_key`. Same physical device discovered through
 * different mechanisms (or typed manually) produces the same key.
 */
export function hardwareKey(connection: Connection): string {
  switch (connection.type) {
    case 'network':
      return `network:${connection.host}:${connection.port}`;
    case 'spooler':
      return `spooler:${normalizeHardwareId(connection.queueName)}`;
    case 'usb': {
      const identity =
        connection.serial?.trim()
          ? normalizeHardwareId(connection.serial)
          : `bus${connection.bus}/${connection.ports.join('.')}`;
      return `usb:${connection.vendorId.toString(16)}:${connection.productId.toString(16)}:${identity}`;
    }
    case 'bluetoothClassic': {
      const normalized = normalizeHardwareId(connection.address);
      return normalized
        ? `bluetoothClassic:${normalized}`
        : `bluetoothClassic:${connection.devicePath.toLowerCase()}`;
    }
    case 'bluetoothLe': {
      const identity = connection.address
        ? normalizeHardwareId(connection.address)
        : normalizeHardwareId(connection.peripheralId);
      return `bluetoothLe:${identity}`;
    }
  }
}

export function configuredHardwareKeys(printers: PrinterConfig[]): Set<string> {
  return new Set(printers.map((p) => hardwareKey(p.connection)));
}

/** Human-readable one-line connection summary (mono/LTR values kept by callers). */
export function describeConnection(connection: Connection): string {
  switch (connection.type) {
    case 'network':
      return `${connection.host}:${connection.port}`;
    case 'spooler':
      return connection.queueName;
    case 'usb':
      return `USB ${connection.vendorId.toString(16).padStart(4, '0')}:${connection.productId
        .toString(16)
        .padStart(4, '0')}${connection.serial ? ` · ${connection.serial}` : ''}`;
    case 'bluetoothClassic':
      return `${connection.address} · ${connection.devicePath}`;
    case 'bluetoothLe':
      return connection.address ?? connection.peripheralId;
  }
}

/** Remove later duplicates by key, preserving first-seen order. */
export function dedupeByKey<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** An uncertain job may already have printed — it must never be auto-retried. */
export function isUncertainJob(job: { error?: { uncertain?: boolean } | null }): boolean {
  return job.error?.uncertain === true;
}
