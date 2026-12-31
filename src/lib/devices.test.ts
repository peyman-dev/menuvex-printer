import { describe, expect, it } from 'vitest';
import {
  buildConnectableDevices,
  connectionStateOf,
  dedupeByKey,
  effectiveKind,
  hardwareKey,
  identifyPrinter,
  normalizeHardwareId,
} from './devices';
import type { Printer } from '../../sdk/src/types';
import type { PrinterConfig, UnifiedDiscovery } from './agent';

describe('hardware identity (mirrors Rust devices::hardware_key)', () => {
  it('normalizes Bluetooth addresses across formats', () => {
    expect(normalizeHardwareId('AA:BB-CC.dd')).toBe('AABBCCDD');
    const a = hardwareKey({
      type: 'bluetoothClassic',
      address: 'AA:BB:CC:DD:EE:FF',
      devicePath: 'COM5',
    });
    const b = hardwareKey({
      type: 'bluetoothClassic',
      address: 'aa-bb-cc-dd-ee-ff',
      devicePath: 'COM9',
    });
    expect(a).toBe(b);
  });

  it('dedupes spooler queues case-insensitively', () => {
    expect(hardwareKey({ type: 'spooler', queueName: 'POS-80' })).toBe(
      hardwareKey({ type: 'spooler', queueName: 'pos-80' }),
    );
  });

  it('prefers BLE address over peripheral id, and falls back cleanly', () => {
    const withAddress = hardwareKey({
      type: 'bluetoothLe',
      peripheralId: 'win-guid-1',
      address: 'AA:BB:CC:DD:EE:FF',
    });
    const sameAddress = hardwareKey({
      type: 'bluetoothLe',
      peripheralId: 'mac-uuid-2',
      address: 'aabbccddeeff',
    });
    expect(withAddress).toBe(sameAddress);
    expect(
      hardwareKey({ type: 'bluetoothLe', peripheralId: 'guid-1' }),
    ).toBe('bluetoothLe:GUID1');
  });
});

describe('connection state', () => {
  const base: Printer = {
    id: 'p1',
    name: 'P',
    connection: { type: 'network', host: '192.168.1.9', port: 9100 },
    paperMm: 80,
    widthDots: 576,
    copies: 1,
    cut: true,
    fontFamily: 'Noto Sans Arabic',
    fontSize: 24,
    status: 'online',
  };

  it('uses the rich state when the agent publishes it', () => {
    expect(connectionStateOf({ ...base, connectionState: 'pairingRequired' })).toBe(
      'pairingRequired',
    );
  });

  it('maps legacy statuses onto the 8-state model', () => {
    expect(connectionStateOf(base)).toBe('connected');
    expect(connectionStateOf({ ...base, status: 'offline' })).toBe('disconnected');
    expect(connectionStateOf({ ...base, status: 'busy' })).toBe('connecting');
    expect(connectionStateOf({ ...base, status: 'unknown' })).toBe('unavailable');
  });

  it('effectiveKind prefers device.connectionType over the compat descriptor', () => {
    const compat = {
      ...base,
      connection: {
        type: 'usb' as const,
        vendorId: 0,
        productId: 0,
        serial: 'bluetoothLe:abc',
        bus: 0,
        ports: [],
        interface: 0,
        endpoint: 0,
        alternate: 0,
      },
      device: {
        id: 'p1',
        name: 'P',
        manufacturer: null,
        model: null,
        connectionType: 'bluetoothLe',
        platformId: 'abc',
        hardwareId: 'bluetoothLe:ABC',
        connectionState: 'connected' as const,
        supportedProtocols: ['escpos'],
      },
    };
    expect(effectiveKind(compat)).toBe('bluetoothLe');
  });
});

describe('identifyPrinter (known POS models)', () => {
  it('identifies the mandatory BIXOLON SRP-350plusIII target as 80 mm', () => {
    const ident = identifyPrinter({
      vendorId: 0x1504,
      productId: 0x0006,
      manufacturer: 'BIXOLON',
      product: 'SRP-350plusIII',
    });
    expect(ident.brand).toBe('BIXOLON');
    expect(ident.model).toBe('SRP-350plusIII');
    expect(ident.paperMm).toBe(80);
  });

  it('identifies by VID alone and by descriptor strings', () => {
    expect(identifyPrinter({ vendorId: 0x1504, productId: 1 }).brand).toBe('BIXOLON');
    expect(identifyPrinter({ product: 'SRP-350plusIII' }).model).toBe('SRP-350plusIII');
    expect(identifyPrinter({ vendorId: 0x04b8, product: 'TM-T88V' }).paperMm).toBe(80);
    expect(identifyPrinter({ product: 'Generic 58mm thermal' }).paperMm).toBe(58);
    expect(identifyPrinter({ vendorId: 0x1234 }).paperMm).toBeNull();
  });
});

describe('buildConnectableDevices (unified home discovery)', () => {
  const emptyDisc: UnifiedDiscovery = {
    usb: [],
    usbBackendEnabled: true,
    usbError: null,
    network: [],
    spoolerQueues: [],
    bluetooth: [],
    bluetoothBackendEnabled: true,
    bluetoothError: null,
  };

  it('merges transports, flags configured hardware, skips incomplete Bluetooth, dedupes USB', () => {
    const usbConnection = {
      type: 'usb' as const,
      vendorId: 0x1504,
      productId: 6,
      serial: null,
      bus: 1,
      ports: [2],
      interface: 0,
      endpoint: 1,
      alternate: 0,
    };
    const disc: UnifiedDiscovery = {
      ...emptyDisc,
      usb: [
        {
          connection: usbConnection,
          manufacturer: 'BIXOLON',
          product: 'SRP-350plusIII',
          accessible: true,
          accessError: null,
        },
        {
          connection: usbConnection,
          manufacturer: 'BIXOLON',
          product: 'SRP-350plusIII',
          accessible: true,
          accessError: null,
        },
      ],
      spoolerQueues: ['POS-80'],
      network: [{ host: '192.168.1.50', port: 9100 }],
      bluetooth: [
        {
          address: 'AA:BB:CC:DD:EE:FF',
          name: 'PT-58',
          manufacturer: null,
          kind: 'bluetoothClassic',
          devicePath: null,
          peripheralId: null,
          rssi: null,
          serviceUuids: [],
          likelyPrinter: true,
        },
        {
          address: '11:22:33:44:55:66',
          name: 'BLE-POS',
          manufacturer: null,
          kind: 'bluetoothLe',
          devicePath: null,
          peripheralId: 'periph-1',
          rssi: -40,
          serviceUuids: [],
          likelyPrinter: false,
        },
      ],
    };
    const existing: PrinterConfig[] = [
      {
        id: 'printer:existing',
        name: 'Counter',
        connection: { type: 'spooler', queueName: 'pos-80' },
        paperMm: 80,
        widthDots: 576,
        copies: 1,
        cut: true,
        fontFamily: 'Noto Sans Arabic',
        fontSize: 24,
        rawPassthrough: false,
        usbFallbackTarget: null,
      },
    ];

    const devices = buildConnectableDevices(disc, existing);
    expect(devices.map((d) => d.kind)).toEqual(['usb', 'spooler', 'network', 'bluetoothLe']);
    const usb = devices[0];
    expect(usb.title).toBe('BIXOLON SRP-350plusIII');
    expect(usb.paperMm).toBe(80);
    expect(usb.widthDots).toBe(576);
    expect(usb.subtitle).toBe('USB 1504:0006');
    expect(devices.find((d) => d.kind === 'spooler')?.configured).toBe(true);
    expect(devices.find((d) => d.kind === 'network')?.configured).toBe(false);
  });
});

describe('dedupeByKey', () => {
  it('keeps the first occurrence', () => {
    const items = [
      { key: 'a', v: 1 },
      { key: 'b', v: 2 },
      { key: 'a', v: 3 },
    ];
    expect(dedupeByKey(items, (i) => i.key)).toEqual([
      { key: 'a', v: 1 },
      { key: 'b', v: 2 },
    ]);
  });
});
