import { z } from 'zod';
export const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_:.-]+$/);
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !/[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(s), 'Control characters are prohibited');
export const documentSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('invoice'),
    data: z.strictObject({
      storeName: text(300),
      orderNumber: text(128),
      items: z
        .array(
          z.strictObject({
            name: text(300).min(1),
            quantity: z.number().int().min(1).max(9999),
            unitPrice: z.number().int().min(0).max(900_000_000),
          }),
        )
        .min(1)
        .max(100),
      total: z.number().int().min(0).max(9_000_000_000_000),
      footer: text(1000).default(''),
      // Optional app-template fields. The agent prints them only when supplied and never
      // invents business data (no local currency word, subtotal or date).
      title: text(128).optional(),
      address: text(500).optional(),
      phone: text(64).optional(),
      date: text(64).optional(),
      status: text(128).optional(),
      orderType: text(128).optional(),
      table: text(64).optional(),
      note: text(500).optional(),
      currency: text(32).optional(),
      subtotal: z.number().int().min(0).max(9_000_000_000_000).optional(),
    }),
  }),
  z.strictObject({ type: z.literal('receipt'), lines: z.array(text(500)).min(1).max(100) }),
  /*
   * The finished page itself, exactly as the PWA shows it on screen: `png` is that page rendered
   * at the printer's `widthDots` and base64-encoded, `html` is the same page as markup. The Hub
   * print service outputs the page as received and never rebuilds a template, so the paper cannot
   * drift from the website design. Send both when targeting the Hub Legacy (Windows 7) build: it
   * decodes the PNG, and falls back to laying out `html` only if the image cannot be
   * decoded. Without `html`, an undecodable image fails the job instead of printing something
   * different. Both fields are optional individually, but a page document must carry one of them.
   */
  z
    .strictObject({
      type: z.literal('page'),
      png: z
        .string()
        .max(8 * 1024 * 1024)
        .optional(),
      html: z
        .string()
        .max(1024 * 1024)
        .refine(
          (s) =>
            !/<script|javascript:|vbscript:|<iframe|<frame|<object|<embed|<applet|<link|<meta|<!--|expression\(/i.test(
              s,
            ),
          'Page markup may not contain scripts or external resources',
        )
        .optional(),
    })
    .refine((d) => Boolean(d.png || d.html), 'A page document needs png or html'),
  /*
   * The website's own ESC/POS byte stream, forwarded **verbatim**: no rendering, no font
   * substitution, no added initialize/feed/cut. This is the document MenuVex already sends to a
   * LAN printer over 9100; sending the same bytes to the local agent makes a spooler/USB printer
   * print the identical receipt instead of an agent-designed one. `commands` carries short command
   * sequences, `data` the base64 of the rest (raster receipts are much smaller this way).
   */
  z
    .strictObject({
      type: z.literal('escpos'),
      commands: z
        .array(z.number().int().min(0).max(255))
        .max(16 * 1024)
        .optional(),
      data: z
        .string()
        // Base64 expansion of the agents' 1 MiB decoded ESC/POS limit.
        .max(1_398_104)
        .optional(),
    })
    .refine((d) => Boolean(d.commands?.length || d.data), 'A raw document needs commands or data'),
]);
export const connectionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('spooler'), queueName: z.string().min(1).max(512) }),
  z.strictObject({
    type: z.literal('network'),
    host: z.string(),
    port: z.number().int().min(1).max(65535),
  }),
  z.strictObject({
    type: z.literal('usb'),
    vendorId: z.number().int(),
    productId: z.number().int(),
    serial: z.string().nullable(),
    bus: z.number().int(),
    ports: z.array(z.number().int()),
    interface: z.number().int(),
    endpoint: z.number().int(),
    alternate: z.number().int(),
  }),
]);
export const printerStatusSchema = z.enum(['online', 'offline', 'unknown', 'busy', 'error']);
export const printerSchema = z.object({
  id,
  name: z.string(),
  connection: connectionSchema,
  paperMm: z.union([z.literal(58), z.literal(80)]),
  widthDots: z.number().int(),
  copies: z.number().int(),
  cut: z.boolean(),
  fontFamily: z.string(),
  fontSize: z.number().int(),
  status: printerStatusSchema,
});
export const errorSchema = z.object({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
  uncertain: z.boolean(),
});
export const jobSchema = z.object({
  jobId: id,
  printerId: id,
  status: z.enum(['queued', 'printing', 'completed', 'failed', 'cancelled']),
  attempts: z.number().int(),
  createdAt: z.number(),
  nextAt: z.number(),
  error: errorSchema.nullable(),
});
export const printRequestSchema = z.strictObject({
  jobId: id,
  printerId: id,
  document: documentSchema,
});
export const routeSchema = z.object({ role: id, printerId: id, autoPrint: z.boolean() });
export const statusSchema = z.object({
  ready: z.boolean(),
  agentVersion: z.string(),
  port: z.number(),
  routes: z.array(routeSchema),
  serverError: z.string().nullable(),
});
/** Historical response shape for the deprecated discover.network RPC; safe discovery is in the Hub UI. */
export const discoveredNetworkPrinterSchema = z.object({
  host: z.string(),
  port: z.number().int().min(1).max(65535),
});
/** A printer profile to create/update via printer.save (no server-computed status). */
export const printerInputSchema = printerSchema.omit({ status: true });
/** An installed OS print queue (Windows spooler / CUPS) returned by printers.installed. */
export const installedPrinterSchema = z.object({ queueName: z.string() });
/** Result of queue.clear: cancelled queued jobs and deleted history rows. */
export const queueClearResultSchema = z.object({
  cancelled: z.number().int(),
  removed: z.number().int(),
});
/**
 * Wrap the exact ESC/POS bytes the website already sends to a LAN printer (TCP/9100) so a USB or
 * Windows-queue printer prints the identical receipt. The agent forwards the bytes verbatim: no
 * re-rendering, no font substitution and no added initialize/feed/cut. Use this instead of
 * `invoice` whenever the app owns the receipt design — it is the only document that keeps USB and
 * LAN paper identical without rendering a `page` image.
 */
export function escposDocument(bytes: Uint8Array | number[]): { type: 'escpos'; data: string } {
  const all = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (all.length === 0) throw new AgentError('INVALID_DOCUMENT', 'A raw document needs bytes');
  let binary = '';
  // Chunked so a large raster receipt does not overflow the argument list of String.fromCharCode.
  for (let i = 0; i < all.length; i += 0x8000) {
    binary += String.fromCharCode(...all.subarray(i, i + 0x8000));
  }
  return { type: 'escpos', data: btoa(binary) };
}
export type PrintDocument = z.input<typeof documentSchema>;
export type PrintRequest = z.input<typeof printRequestSchema>;
export type PrintJob = z.infer<typeof jobSchema>;
export type Printer = z.infer<typeof printerSchema>;
export type PrinterStatus = z.infer<typeof printerStatusSchema>;
export type AgentStatus = z.infer<typeof statusSchema>;
export type DiscoveredNetworkPrinter = z.infer<typeof discoveredNetworkPrinterSchema>;
export type PrinterInput = z.infer<typeof printerInputSchema>;
export type InstalledPrinter = z.infer<typeof installedPrinterSchema>;
export type QueueClearResult = z.infer<typeof queueClearResultSchema>;
export type ConnectionState =
  'connected' | 'disconnected' | 'connecting' | 'unauthorized' | 'error';
export type PrinterStatusEvent = { printerId: string; status: PrinterStatus };
export class AgentError extends Error {
  constructor(
    public code: string,
    message: string,
    public uncertain = false,
    public retryable = false,
  ) {
    super(message);
    this.name = 'AgentError';
  }
}
