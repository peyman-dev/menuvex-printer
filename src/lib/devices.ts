import type { Connection, Printer } from '../../sdk/src/types';
import type { PrinterConfig, UnifiedDiscovery } from './agent';

type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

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

/**
 * Display label for a connection state. Pass the i18n translator to localize through the
 * catalog (`state.<...> keys`); the Persian map remains the default for non-React callers.
 */
export function stateLabel(state: ConnectionState, t?: TranslateFn): string {
  if (t) {
    const key = `state.${state}`;
    const localized = t(key);
    if (localized !== key) return localized;
  }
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

export function kindLabel(
  printer: {
    connection: Connection;
    device?: { connectionType: string } | undefined;
  },
  t?: TranslateFn,
): string {
  const kind = effectiveKind(printer);
  if (t) {
    const key = `kind.${kind}`;
    const localized = t(key);
    if (localized !== key) return localized;
  }
  return KIND_LABELS[kind] ?? kind;
}

export function kindLabelOf(kind: string, t?: TranslateFn): string {
  if (t) {
    const key = `kind.${kind}`;
    const localized = t(key);
    if (localized !== key) return localized;
  }
  return KIND_LABELS[kind] ?? kind;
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

/**
 * Known POS-printer identification from USB VID/PID + descriptor strings.
 *
 * This is a *display and defaults* heuristic only: it names the device for the operator and
 * suggests a paper width (58/80 mm) for the new profile. It never claims the printer can
 * print — only a real test print verifies that. The mandatory deployment target is included:
 * the BIXOLON SRP-350plusIII (VID 0x1504, 80 mm) on the Q4OS 6.10 / OKPOS K-9000 counter PC.
 */
export interface PrinterIdentification {
  brand: string | null;
  model: string | null;
  paperMm: 58 | 80 | null;
}

export function identifyPrinter(input: {
  vendorId?: number;
  productId?: number;
  manufacturer?: string | null;
  product?: string | null;
}): PrinterIdentification {
  const manufacturer = input.manufacturer?.trim() || null;
  const product = input.product?.trim() || null;
  const text = `${manufacturer ?? ''} ${product ?? ''}`.toUpperCase();
  const vid = input.vendorId;
  let paperMm: 58 | 80 | null = text.includes('58MM')
    ? 58
    : text.includes('80MM') || text.includes('88MM')
      ? 80
      : null;

  // BIXOLON — incl. the SRP-350plusIII validation target (80 mm).
  if (vid === 0x1504 || text.includes('BIXOLON')) {
    const model = text.includes('SRP-350PLUSIII')
      ? 'SRP-350plusIII'
      : text.includes('SRP-350')
        ? 'SRP-350 family'
        : (product ?? 'POS printer');
    return { brand: 'BIXOLON', model, paperMm: paperMm ?? 80 };
  }
  // EPSON TM series.
  if (vid === 0x04b8 || text.includes('EPSON')) {
    if (paperMm === null) paperMm = text.includes('TM-M30') ? 58 : 80;
    return { brand: 'EPSON', model: product ?? 'TM POS printer', paperMm };
  }
  // STAR MICRONICS.
  if (vid === 0x0519 || text.includes('STAR')) {
    if (paperMm === null) paperMm = text.includes('MPOP') ? 58 : 80;
    return { brand: 'STAR', model: product ?? 'POS printer', paperMm };
  }
  // CITIZEN CT-S series.
  if (vid === 0x1d90 || text.includes('CITIZEN')) {
    return { brand: 'CITIZEN', model: product ?? 'POS printer', paperMm: paperMm ?? 80 };
  }
  // Generic identification from descriptor strings only.
  return { brand: manufacturer, model: product, paperMm };
}

function brandModelTitle(ident: PrinterIdentification, fallback: string): string {
  const { brand, model } = ident;
  if (brand && model) {
    return model.toUpperCase().startsWith(brand.toUpperCase())
      ? model
      : `${brand} ${model}`;
  }
  return model ?? brand ?? fallback;
}

/** One device the Home screen can connect in place, with everything the wizard needs. */
export interface ConnectableDevice {
  /** Hardware dedup key (same rule as configured printers). */
  key: string;
  /** Transport kind: usb | network | spooler | bluetoothClassic | bluetoothLe. */
  kind: string;
  /** Operator-facing name (identified model when known). */
  title: string;
  /** One-line technical summary kept LTR by the UI (VID:PID, address, queue name…). */
  subtitle: string;
  connection: Connection;
  suggestedName: string;
  paperMm: 58 | 80;
  widthDots: number;
  /** Already present in the local configuration (same hardware key). */
  configured: boolean;
  /** USB only: the device could actually be opened. Other transports report true. */
  accessible: boolean;
  accessErrorCode: string | null;
  likelyPrinter: boolean;
}

/**
 * Merge a unified discovery sweep into the Home screen's connectable list: USB first (the
 * counter-printer case), then OS queues, LAN candidates and Bluetooth. Already-configured
 * hardware is flagged, never duplicated; incomplete Bluetooth entries that cannot form a
 * connection are skipped instead of offered as connectable.
 */
export function buildConnectableDevices(
  disc: UnifiedDiscovery,
  existing: PrinterConfig[],
): ConnectableDevice[] {
  const configured = configuredHardwareKeys(existing);
  const out: ConnectableDevice[] = [];
  const push = (device: ConnectableDevice) => {
    if (!out.some((d) => d.key === device.key)) out.push(device);
  };

  for (const usb of disc.usb) {
    const ident = identifyPrinter({
      vendorId: usb.connection.vendorId,
      productId: usb.connection.productId,
      manufacturer: usb.manufacturer,
      product: usb.product,
    });
    const vidPid = `${usb.connection.vendorId.toString(16).padStart(4, '0')}:${usb.connection.productId
      .toString(16)
      .padStart(4, '0')}`;
    const title = brandModelTitle(ident, `USB ${vidPid}`);
    const paperMm = ident.paperMm ?? 80;
    push({
      key: hardwareKey(usb.connection),
      kind: 'usb',
      title,
      subtitle: `USB ${vidPid}`,
      connection: usb.connection,
      suggestedName: title,
      paperMm,
      widthDots: paperMm === 58 ? 384 : 576,
      configured: configured.has(hardwareKey(usb.connection)),
      accessible: usb.accessible,
      accessErrorCode: usb.accessError?.code ?? null,
      likelyPrinter: ident.brand !== null || ident.model !== null,
    });
  }

  for (const queueName of disc.spoolerQueues) {
    const connection: Connection = { type: 'spooler', queueName };
    push({
      key: hardwareKey(connection),
      kind: 'spooler',
      title: queueName,
      subtitle: describeConnection(connection),
      connection,
      suggestedName: queueName,
      paperMm: 80,
      widthDots: 576,
      configured: configured.has(hardwareKey(connection)),
      accessible: true,
      accessErrorCode: null,
      likelyPrinter: false,
    });
  }

  for (const found of disc.network) {
    const connection: Connection = { type: 'network', host: found.host, port: found.port };
    push({
      key: hardwareKey(connection),
      kind: 'network',
      title: found.host,
      subtitle: describeConnection(connection),
      connection,
      suggestedName: found.host,
      paperMm: 80,
      widthDots: 576,
      configured: configured.has(hardwareKey(connection)),
      accessible: true,
      accessErrorCode: null,
      likelyPrinter: false,
    });
  }

  for (const bt of disc.bluetooth) {
    if (bt.kind === 'bluetoothClassic') {
      if (!bt.devicePath) continue;
      const connection: Connection = {
        type: 'bluetoothClassic',
        address: bt.address,
        ...(bt.name ? { name: bt.name } : {}),
        devicePath: bt.devicePath,
      };
      const title = bt.name?.trim() || bt.address;
      push({
        key: hardwareKey(connection),
        kind: bt.kind,
        title,
        subtitle: describeConnection(connection),
        connection,
        suggestedName: title,
        paperMm: 80,
        widthDots: 576,
        configured: configured.has(hardwareKey(connection)),
        accessible: true,
        accessErrorCode: null,
        likelyPrinter: bt.likelyPrinter,
      });
    } else if (bt.kind === 'bluetoothLe') {
      if (!bt.peripheralId) continue;
      const connection: Connection = {
        type: 'bluetoothLe',
        peripheralId: bt.peripheralId,
        ...(bt.address ? { address: bt.address } : {}),
        ...(bt.name ? { name: bt.name } : {}),
      };
      const title = bt.name?.trim() || bt.address || bt.peripheralId;
      push({
        key: hardwareKey(connection),
        kind: bt.kind,
        title,
        subtitle: describeConnection(connection),
        connection,
        suggestedName: title,
        paperMm: 80,
        widthDots: 576,
        configured: configured.has(hardwareKey(connection)),
        accessible: true,
        accessErrorCode: null,
        likelyPrinter: bt.likelyPrinter,
      });
    }
  }

  return out;
}
