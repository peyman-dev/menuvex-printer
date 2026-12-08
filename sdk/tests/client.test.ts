import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { webcrypto, createHmac } from 'node:crypto';
import 'fake-indexeddb/auto';
import { PrinterAgentClient, type Socket } from '../src/client';
import {
  BrowserCredentialStore,
  importPairingSecret,
  signChallenge,
  type CredentialStore,
} from '../src/credentials';
import { AgentError, type PrintRequest, documentSchema, escposDocument } from '../src/types';
import { MigratingPrinterProvider } from '../src/providers';
import { BrowserRoutingStore } from '../src/routing';
vi.stubGlobal('crypto', webcrypto);
const secret = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
describe('page documents', () => {
  it('sends the finished page exactly as the PWA rendered it', () => {
    const page = {
      jobId: 'order:42:page',
      printerId: 'p1',
      document: {
        type: 'page' as const,
        png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
        html: '<div style="direction:rtl">فاکتور</div>',
      },
    };
    expect(documentSchema.parse(page.document)).toEqual(page.document);
    // Markup alone is enough for the Legacy agent's fallback renderer.
    expect(documentSchema.parse({ type: 'page', html: '<p>hi</p>' })).toEqual({
      type: 'page',
      html: '<p>hi</p>',
    });
    // A page without content would print nothing: rejected locally, before it reaches a queue.
    expect(() => documentSchema.parse({ type: 'page' })).toThrow();
    // The page is laid out by an old HTML engine on the cashier PC, never allowed to run code or
    // pull remote resources.
    expect(() =>
      documentSchema.parse({ type: 'page', html: '<SCRIPT>alert(1)</SCRIPT>' }),
    ).toThrow();
    expect(() =>
      documentSchema.parse({ type: 'page', html: '<img src="javascript:alert(1)">' }),
    ).toThrow();
    expect(() => documentSchema.parse({ type: 'page', html: '<p>x</p>', raw: [27, 64] })).toThrow();
  });
});
describe('raw ESC/POS documents', () => {
  it('carries the website bytes the LAN printer already prints', () => {
    const document = { type: 'escpos' as const, commands: [27, 64, 29, 86, 0] };
    expect(documentSchema.parse(document)).toEqual(document);
    expect(documentSchema.parse({ type: 'escpos', data: 'G0A=' })).toEqual({
      type: 'escpos',
      data: 'G0A=',
    });
    // A raw document with no bytes would print nothing: rejected before it reaches a queue.
    expect(() => documentSchema.parse({ type: 'escpos' })).toThrow();
    expect(() => documentSchema.parse({ type: 'escpos', commands: [] })).toThrow();
    // Byte values and the document shape stay bounded.
    expect(() => documentSchema.parse({ type: 'escpos', commands: [256] })).toThrow();
    expect(() =>
      documentSchema.parse({ type: 'escpos', commands: [27, 64], drawer: true }),
    ).toThrow();
  });
});

describe('escposDocument', () => {
  it('base64-encodes the byte stream the LAN printer receives', () => {
    // Same bytes the site writes to host:9100, so the agent can forward them verbatim.
    const bytes = [27, 64, 27, 97, 1, 29, 118, 48, 0, 1, 0, 1, 0, 0xff, 27, 100, 3];
    const document = escposDocument(bytes);
    expect(document.type).toBe('escpos');
    expect(atob(document.data)).toBe(String.fromCharCode(...bytes));
    expect(documentSchema.parse(document)).toEqual(document);
    // A large raster receipt is chunked, not spread into one oversized call.
    const raster = new Uint8Array(70000).fill(0xaa);
    expect(atob(escposDocument(raster).data).length).toBe(raster.length);
    expect(() => escposDocument([])).toThrow();
  });
});

const request: PrintRequest = {
  jobId: 'order:42:invoice',
  printerId: 'p1',
  document: { type: 'receipt', lines: ['test'] },
};
const job = {
  jobId: request.jobId,
  printerId: 'p1',
  status: 'queued',
  attempts: 0,
  createdAt: 1,
  nextAt: 1,
  error: null,
};
class TestSocket implements Socket {
  onmessage: Socket['onmessage'] = null;
  onclose: Socket['onclose'] = null;
  onerror: Socket['onerror'] = null;
  sent: Record<string, unknown>[] = [];
  closed = false;
  rejectAuth = false;
  dropPrint = false;
  printers: unknown[] = [];
  discovered: unknown[] = [];
  saved: unknown = null;
  constructor() {
    queueMicrotask(() =>
      this.emit({
        type: 'hello',
        version: 1,
        nonce: secret,
        serverProof: createHmac('sha256', Buffer.alloc(32, 7))
          .update(`menuvex-print-agent:server:v1\n${secret}\nhttps://menuvex.ir`)
          .digest('base64'),
        agentVersion: '1.0.0',
        authentication: 'hmac-sha256',
      }),
    );
  }
  emit(v: unknown) {
    this.onmessage?.({ data: JSON.stringify(v) });
  }
  send(raw: string) {
    const msg = JSON.parse(raw);
    this.sent.push(msg);
    queueMicrotask(() => {
      if (msg.type === 'authenticate') {
        this.emit(
          this.rejectAuth
            ? {
                type: 'error',
                version: 1,
                requestId: msg.requestId,
                error: {
                  code: 'AUTH_FAILED',
                  message: 'Denied',
                  uncertain: false,
                  retryable: false,
                },
              }
            : {
                type: 'authenticated',
                version: 1,
                requestId: msg.requestId,
                agentVersion: '1.0.0',
              },
        );
        return;
      }
      if (msg.type === 'print' && this.dropPrint) {
        this.onclose?.();
        return;
      }
      const data =
        msg.type === 'printers.list'
          ? this.printers
          : msg.type === 'discover.network'
            ? this.discovered
            : msg.type === 'printer.save'
              ? this.saved
              : msg.type === 'queue.list'
                ? []
                : msg.type === 'print'
                  ? job
                  : { version: 1, agentVersion: '1.0.0' };
      this.emit({ type: 'response', version: 1, requestId: msg.requestId, data });
    });
  }
  close() {
    this.closed = true;
  }
}
let clients: PrinterAgentClient[] = [];
let key: CryptoKey;
beforeEach(async () => {
  key = await importPairingSecret(secret);
});
afterEach(() => {
  clients.forEach((c) => c.disconnect());
  clients = [];
  vi.useRealTimers();
});
function make(options: { rejectAuth?: boolean; missingKey?: boolean } = {}) {
  const sockets: TestSocket[] = [];
  const credentials: CredentialStore = {
    get: async () => (options.missingKey ? null : key),
    save: async (k) => {
      key = k;
    },
    clear: async () => {},
  };
  const c = new PrinterAgentClient({
    credentials,
    origin: 'https://menuvex.ir',
    timeoutMs: 500,
    socketFactory: () => {
      const s = new TestSocket();
      s.rejectAuth = !!options.rejectAuth;
      sockets.push(s);
      return s;
    },
  });
  clients.push(c);
  return { c, sockets };
}
describe('PrinterAgentClient', () => {
  it('discovers LAN printer candidates over the authenticated SDK', async () => {
    const { c, sockets } = make();
    await c.connect();
    sockets[0].discovered = [
      { host: '192.168.1.50', port: 9100 },
      { host: '192.168.1.51', port: 9100 },
    ];
    const found = await c.discoverNetwork();
    expect(found).toEqual([
      { host: '192.168.1.50', port: 9100 },
      { host: '192.168.1.51', port: 9100 },
    ]);
    expect(sockets[0].sent.some((m) => m.type === 'discover.network')).toBe(true);
  });
  it('saves a discovered LAN printer through the authenticated SDK', async () => {
    const { c, sockets } = make();
    await c.connect();
    const input = {
      id: 'printer:1',
      name: 'پرینتر',
      connection: { type: 'network' as const, host: '192.168.1.50', port: 9100 },
      paperMm: 80 as const,
      widthDots: 576,
      copies: 1,
      cut: true,
      fontFamily: 'Noto Sans Arabic',
      fontSize: 24,
    };
    sockets[0].saved = { ...input, status: 'online' };
    const saved = await c.savePrinter(input);
    expect(saved).toEqual({ ...input, status: 'online' });
    const sent = sockets[0].sent.find((m) => m.type === 'printer.save');
    expect(sent).toBeTruthy();
    expect((sent as { printer: unknown }).printer).toEqual(input);
  });
  it('reads Legacy spooler and modern network/USB printers through the authenticated SDK', async () => {
    const { c, sockets } = make();
    await c.connect();
    const connections = [
      { type: 'spooler', queueName: 'XP-80C' },
      { type: 'network', host: '192.168.1.50', port: 9100 },
      {
        type: 'usb',
        vendorId: 1,
        productId: 2,
        serial: null,
        bus: 1,
        ports: [1],
        interface: 0,
        endpoint: 1,
        alternate: 0,
      },
    ];
    sockets[0].printers = connections.map((connection, index) => ({
      id: `printer:${index}`,
      name: 'پرینتر',
      connection,
      paperMm: 80,
      widthDots: 576,
      copies: 1,
      cut: true,
      fontFamily: 'Noto Sans Arabic',
      fontSize: 24,
      status: 'unknown',
    }));
    const printers = await c.getPrinters();
    expect(printers.map((p) => p.connection)).toEqual(connections);
  });

  it('reports schema mismatch instead of blaming USB permissions or accepting unknown types', async () => {
    const { c, sockets } = make();
    await c.connect();
    sockets[0].printers = [
      {
        id: 'printer:1',
        name: 'پرینتر',
        connection: { type: 'lan', host: '192.168.1.50', port: 9100 },
        paperMm: 80,
        widthDots: 576,
        copies: 1,
        cut: true,
        fontFamily: 'Noto Sans Arabic',
        fontSize: 24,
        status: 'unknown',
      },
    ];
    await expect(c.getPrinters()).rejects.toMatchObject({ code: 'CONNECTION_SCHEMA_MISMATCH' });
    expect(c.isConnected()).toBe(true);
  });

  it('uses one authenticated connection and refreshes subscriptions', async () => {
    const { c, sockets } = make();
    const a = c.connect(),
      b = c.connect();
    expect(a).toBe(b);
    await a;
    expect(c.isConnected()).toBe(true);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].sent.map((m) => m.type)).toEqual([
      'authenticate',
      'printers.list',
      'queue.list',
    ]);
    expect(sockets[0].sent[0].proof).toBe(await signChallenge(key, secret, 'https://menuvex.ir'));
    expect(sockets[0].sent[0]).not.toHaveProperty('token');
  });
  it('rejects missing credentials without issuing printer commands', async () => {
    const { c, sockets } = make({ missingKey: true });
    await expect(c.connect()).rejects.toMatchObject({ code: 'PAIRING_REQUIRED' });
    expect(c.getConnectionState()).toBe('unauthorized');
    expect(sockets[0].sent).toHaveLength(0);
  });
  it('stops reconnecting after authentication failure', async () => {
    const { c, sockets } = make({ rejectAuth: true });
    await expect(c.connect()).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(c.getConnectionState()).toBe('unauthorized');
    expect(sockets).toHaveLength(1);
  });
  it('coalesces duplicates and rejects conflicting in-flight IDs', async () => {
    const { c, sockets } = make();
    await c.connect();
    const first = c.print(request);
    expect(c.print(request)).toBe(first);
    await expect(
      c.print({ ...request, document: { type: 'receipt', lines: ['different'] } }),
    ).rejects.toMatchObject({ code: 'JOB_ID_CONFLICT' });
    expect(await first).toMatchObject({ status: 'queued' });
    expect(sockets[0].sent.filter((m) => m.type === 'print')).toHaveLength(1);
  });
  it('automatically reconnects and refreshes queue after an outage', async () => {
    const { c, sockets } = make();
    await c.connect();
    vi.useFakeTimers();
    sockets[0].onclose?.();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(c.isConnected()).toBe(true));
    expect(sockets).toHaveLength(2);
    expect(sockets[1].sent.map((m) => m.type)).toEqual([
      'authenticate',
      'printers.list',
      'queue.list',
    ]);
  });
  it('does not replay a print after an ambiguous connection loss', async () => {
    const { c, sockets } = make();
    await c.connect();
    sockets[0].dropPrint = true;
    await expect(c.print(request)).rejects.toMatchObject({ uncertain: true });
    expect(c.isConnected()).toBe(false);
  });
  it('unsubscribes event handlers', async () => {
    const { c, sockets } = make();
    await c.connect();
    const cb = vi.fn();
    const remove = c.onPrintJob(cb);
    sockets[0].emit({ type: 'print.completed', version: 1, job: { ...job, status: 'completed' } });
    await new Promise((r) => setTimeout(r, 0));
    expect(cb).toHaveBeenCalledOnce();
    remove();
    sockets[0].emit({ type: 'print.completed', version: 1, job });
    await new Promise((r) => setTimeout(r, 0));
    expect(cb).toHaveBeenCalledOnce();
  });
  it('rejects invalid semantic control bytes', () => {
    const { c } = make();
    expect(() =>
      c.print({ ...request, document: { type: 'receipt', lines: ['\x1b@'] } }),
    ).toThrow();
  });
});
describe('additional security and lifecycle checks', () => {
  it('rejects a rogue listener server proof before exposing commands', async () => {
    const { c, sockets } = make();
    key = await importPairingSecret(btoa(String.fromCharCode(...new Uint8Array(32).fill(8))));
    await expect(c.connect()).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(sockets[0].sent).toHaveLength(0);
  });
  it('never uses legacy to bypass failed authentication', async () => {
    const { c } = make({ rejectAuth: true });
    const legacy = { print: vi.fn() };
    const provider = new MigratingPrinterProvider(c, legacy, () => true);
    await expect(
      provider.print({ ...request, jobId: `auth:${crypto.randomUUID()}` }),
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(legacy.print).not.toHaveBeenCalled();
  });
  it('explicit disconnect cancels scheduled reconnect', async () => {
    const { c, sockets } = make();
    await c.connect();
    vi.useFakeTimers();
    sockets[0].onclose?.();
    c.disconnect();
    await vi.advanceTimersByTimeAsync(60000);
    expect(sockets).toHaveLength(1);
  });
});

describe('browser pairing', () => {
  it('persists a non-extractable key across store instances', async () => {
    const name = `test-${crypto.randomUUID()}`;
    const store = new BrowserCredentialStore(name);
    await store.save(key);
    const loaded = await new BrowserCredentialStore(name).get();
    expect(loaded?.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', loaded!)).rejects.toThrow();
    expect(await signChallenge(loaded!, secret, 'https://menuvex.ir')).toBe(
      await signChallenge(key, secret, 'https://menuvex.ir'),
    );
    await store.clear();
    expect(await store.get()).toBeNull();
  });
  it('binds signatures to origin and nonce', async () => {
    expect(await signChallenge(key, secret, 'https://menuvex.ir')).not.toBe(
      await signChallenge(key, secret, 'https://evil.test'),
    );
  });
});
describe('migration safety', () => {
  it('uses legacy only before first submission, with persistent ownership', async () => {
    const agent = {
      isConnected: () => false,
      connect: vi.fn().mockRejectedValue(new AgentError('AGENT_UNAVAILABLE', 'offline')),
      print: vi.fn(),
    } as unknown as PrinterAgentClient;
    const legacy = { print: vi.fn().mockResolvedValue(undefined) };
    const provider = new MigratingPrinterProvider(agent, legacy, () => true);
    const r = { ...request, jobId: `legacy:${crypto.randomUUID()}` };
    await provider.print(r);
    expect(legacy.print).toHaveBeenCalledOnce();
    await expect(provider.print(r)).rejects.toMatchObject({ code: 'LEGACY_OUTCOME_UNKNOWN' });
  });
  it('does not fall back for an already Agent-owned ID', async () => {
    const routes = new BrowserRoutingStore();
    const r = { ...request, jobId: `agent:${crypto.randomUUID()}` };
    await routes.claim(r.jobId, 'agent');
    const agent = {
      isConnected: () => false,
      connect: vi.fn().mockRejectedValue(new AgentError('AGENT_UNAVAILABLE', 'offline')),
    } as unknown as PrinterAgentClient;
    const legacy = { print: vi.fn() };
    await expect(
      new MigratingPrinterProvider(agent, legacy, () => true, routes).print(r),
    ).rejects.toMatchObject({ code: 'AGENT_UNAVAILABLE' });
    expect(legacy.print).not.toHaveBeenCalled();
  });
  it('does not fall back on authentication or print failure', async () => {
    const legacy = { print: vi.fn() };
    const agent = {
      isConnected: () => true,
      print: vi.fn().mockRejectedValue(new AgentError('REQUEST_TIMEOUT', 'unknown', true)),
    } as unknown as PrinterAgentClient;
    await expect(
      new MigratingPrinterProvider(agent, legacy, () => true).print({
        ...request,
        jobId: `timeout:${crypto.randomUUID()}`,
      }),
    ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });
    expect(legacy.print).not.toHaveBeenCalled();
  });
  it('allows only one concurrent legacy claim', async () => {
    const store = new BrowserRoutingStore();
    const id = crypto.randomUUID();
    const results = await Promise.all([store.claim(id, 'legacy'), store.claim(id, 'legacy')]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
  });
});
