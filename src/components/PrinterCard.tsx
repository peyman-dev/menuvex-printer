import { Activity, FileCheck2, Printer, Settings2 } from 'lucide-react';
import type { Printer as PrinterRecord } from '../../sdk/src/types';

const labels: Record<PrinterRecord['status'], string> = {
  online: 'آنلاین',
  offline: 'قطع‌شده',
  unknown: 'وضعیت نامشخص',
  busy: 'در حال ارسال',
  error: 'خطا',
};

function connectionLabel(printer: PrinterRecord) {
  if (printer.connection.type === 'network')
    return `${printer.connection.host}:${printer.connection.port}`;
  if (printer.connection.type === 'spooler')
    return `صف سیستم‌عامل · ${printer.connection.queueName}`;
  return `USB · ${printer.connection.vendorId.toString(16).padStart(4, '0')}:${printer.connection.productId.toString(16).padStart(4, '0')}`;
}

export function PrinterCard({
  printer,
  onTest,
  onProbe,
  onEdit,
  disabled,
}: {
  printer: PrinterRecord;
  onTest: () => void;
  onProbe: () => void;
  onEdit: () => void;
  disabled: boolean;
}) {
  const tone =
    printer.status === 'online'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : printer.status === 'offline' || printer.status === 'error'
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : printer.status === 'busy'
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-slate-200 bg-slate-50 text-slate-600';
  const dot =
    printer.status === 'online'
      ? 'bg-emerald-500'
      : printer.status === 'offline' || printer.status === 'error'
        ? 'bg-rose-500'
        : printer.status === 'busy'
          ? 'bg-amber-500'
          : 'bg-slate-400';
  return (
    <article className="rounded-xl border border-hub-line bg-white p-4 shadow-panel transition hover:border-slate-300 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-hub-blue-soft text-hub-blue">
            <Printer size={18} />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900">{printer.name}</h3>
            <p
              className="mt-1 max-w-[260px] truncate font-mono text-[10px] text-hub-muted"
              dir="ltr"
              title={connectionLabel(printer)}
            >
              {connectionLabel(printer)}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-medium ${tone}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
          {labels[printer.status]}
        </span>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-y border-slate-100 py-2.5 text-[10px] text-hub-muted">
        <span>{printer.paperMm.toLocaleString('fa-IR')} میلی‌متر</span>
        <span dir="ltr">{printer.widthDots} dots</span>
        <span>{printer.copies.toLocaleString('fa-IR')} نسخه</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onTest}
          className="inline-flex items-center gap-1.5 rounded-lg bg-hub-blue px-3 py-2 text-[11px] font-semibold text-white hover:bg-hub-blue-dark disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          <FileCheck2 size={13} />
          چاپ آزمایشی
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onProbe}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Activity size={13} />
          بررسی اتصال
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onEdit}
          className="mr-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-medium text-hub-muted hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
        >
          <Settings2 size={13} />
          تنظیمات
        </button>
      </div>
    </article>
  );
}
