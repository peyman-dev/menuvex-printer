import { describe, expect, it } from 'vitest';
import {
  connectionStateOf,
  dedupeByKey,
  effectiveKind,
  hardwareKey,
  normalizeHardwareId,
} from './devices';
import type { Printer } from '../../sdk/src/types';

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
