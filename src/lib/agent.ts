import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Printer, PrintJob, AgentStatus } from '../../sdk/src/types';
export const desktop = isTauri();
export type PrinterConfig = Omit<Printer, 'status'>;
export interface Config {
  port: number;
  maxAttempts: number;
  autostart: boolean;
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
/**
 * What the page returned for one printer profile: `png` is the PWA design rendered at the
 * printer's exact dot width, `html` is the same page as markup for the Legacy Windows 7 agent's
 * fallback renderer. Send both with `document: { type: 'page', ...page }` so the agent prints the
 * page itself instead of rebuilding a receipt template of its own.
 */
export interface PageDocument {
  png?: string;
  html?: string;
}

/**
 * Optional helper for the MenuVex page: hand the captured `data:` URL to the desktop agent and get
 * the image it will print back. The agent refuses (and explains) an image whose width is not the
 * printer's exact dot width, because it never rescales a page; regenerate at that width instead.
 */
export async function pageForPrinter(printerId: string, image: string): Promise<Blob> {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(image);
  if (!match) throw new Error('صفحه باید به شکل data:image/...;base64 داده شود.');
  const binary = atob(match[2]);
  const bytes = Array.from(binary, (c) => c.charCodeAt(0));
  const result = await call<number[]>('page_image_for_printer', {
    printerId,
    mime: match[1],
    data: bytes,
  });
  return new Blob([new Uint8Array(result)], { type: match[1] });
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
  probe: (printerId: string) => call<string>('test_connection', { printerId }),
};
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && 'message' in e)
    return `${'code' in e ? String(e.code) + ': ' : ''}${String(e.message)}`;
  return 'عملیات انجام نشد؛ گزارش برنامه را بررسی کنید.';
}
