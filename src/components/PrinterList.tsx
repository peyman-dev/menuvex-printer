import { useState } from 'react';
import { AlertCircle, HardDrive, Network, Plus, Printer, Usb, X } from 'lucide-react';
import type { Printer as PrinterRecord } from '../../sdk/src/types';
import { api, type Config, type PrinterConfig, type UsbDevice } from '../lib/agent';
import { PrinterCard } from './PrinterCard';

interface Props {
  printers: PrinterRecord[];
  config: Config;
  disabled: boolean;
  run: (action: () => Promise<void>) => void;
  save: (config: Config) => Promise<void>;
  onAdd?: () => void;
}

export function PrinterList({ printers, config, disabled, run, save, onAdd }: Props) {
  const [devices, setDevices] = useState<UsbDevice[] | null>(null);
  const [queues, setQueues] = useState<{ queueName: string }[] | null>(null);
  const [edit, setEdit] = useState<PrinterConfig | null>(null);
  const fresh = (connection: PrinterConfig['connection']): PrinterConfig => ({
    id: `printer:${crypto.randomUUID()}`,
    name: '',
    connection,
    paperMm: 80,
    widthDots: 576,
    copies: 1,
    cut: true,
    fontFamily: 'Noto Sans Arabic',
    fontSize: 24,
  });
  const update = <K extends keyof PrinterConfig>(key: K, value: PrinterConfig[K]) =>
    setEdit((current) => (current ? { ...current, [key]: value } : current));
  const configured = (printerId: string) =>
    config.printers.some((printer) => printer.id === printerId);

  return (
    <section>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[.14em] text-hub-blue">
            ACTIVE PROFILES
          </p>
          <h2 className="text-xl font-semibold text-slate-900">
            چاپگرهای پیکربندی‌شده{' '}
            <span className="mr-1 rounded-full bg-slate-100 px-2 py-0.5 align-middle text-xs font-medium text-slate-600">
              {printers.length.toLocaleString('fa-IR')}
            </span>
          </h2>
          <p className="mt-1 text-xs leading-6 text-hub-muted">
            پروفایل‌های فعال چاپ. وضعیت آنلاین به معنی تأیید چاپ فیزیکی نیست.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => run(async () => setQueues(await api.installed()))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <HardDrive size={14} />
            صف‌های سیستم‌عامل
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => run(async () => setDevices(await api.discover()))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Usb size={14} />
            USB مستقیم
          </button>
          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-hub-blue px-3 py-2 text-xs font-semibold text-white hover:bg-hub-blue-dark"
            >
              <Network size={14} />
              جستجوی تجهیزات
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => setEdit(fresh({ type: 'network', host: '', port: 9100 }))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hub-blue/20 bg-hub-blue-soft px-3 py-2 text-xs font-semibold text-hub-blue hover:bg-blue-100 disabled:opacity-50"
          >
            <Plus size={14} />
            افزودن دستی
          </button>
        </div>
      </div>

      {printers.length === 0 ? (
        <div className="mb-5 rounded-panel border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Printer size={21} />
          </span>
          <h3 className="mt-3 text-sm font-semibold text-slate-800">چاپگری پیکربندی نشده است</h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-hub-muted">
            یک صف چاپ سیستم‌عامل را انتخاب کنید، اتصال USB را به‌صورت دستی تنظیم کنید یا از مرکز
            جستجو برای یافتن دستگاه کمک بگیرید.
          </p>
        </div>
      ) : (
        <div className="mb-5 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {printers.map((printer) => (
            <PrinterCard
              key={printer.id}
              printer={printer}
              disabled={disabled}
              onTest={() =>
                run(async () => {
                  await api.test(printer.id);
                })
              }
              onProbe={() =>
                run(async () => {
                  const result = await api.probe(printer.id);
                  if (result !== 'online') throw new Error(`وضعیت اتصال: ${result}`);
                })
              }
              onEdit={() => {
                const { status: _status, ...profile } = printer;
                setEdit(profile);
              }}
            />
          ))}
        </div>
      )}

      {devices && (
        <div className="mb-4 rounded-panel border border-hub-line bg-white shadow-panel">
          <div className="flex items-center justify-between gap-3 border-b border-hub-line px-4 py-3.5">
            <div className="flex items-center gap-2">
              <Usb size={16} className="text-hub-blue" />
              <div>
                <h3 className="text-sm font-semibold text-slate-800">USB متصل به رایانه</h3>
                <p className="text-[11px] text-hub-muted">
                  فهرست شناسه‌های سیستم‌عامل؛ سازگاری تأیید نشده است.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDevices(null)}
              className="rounded-md p-1.5 text-hub-muted hover:bg-slate-100"
              aria-label="بستن"
            >
              <X size={15} />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {devices.length === 0 ? (
              <p className="px-4 py-5 text-xs text-hub-muted">دستگاه USB خواندنی پیدا نشد.</p>
            ) : (
              devices.map((device, index) => (
                <div
                  key={`${device.connection.vendorId}-${device.connection.productId}-${device.connection.serial ?? index}`}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">
                      {device.product ?? 'USB بدون نام'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-hub-muted">
                      {device.manufacturer ?? 'سازنده نامشخص'} · شناسهٔ{' '}
                      {device.connection.vendorId.toString(16).padStart(4, '0')}:
                      {device.connection.productId.toString(16).padStart(4, '0')}
                    </p>
                    <p className="mt-1 text-[10px] text-hub-muted">
                      {device.accessible
                        ? 'شناسه خوانده شد؛ قابلیت چاپ هنوز آزمایش نشده است.'
                        : 'دسترسی مستقیم محدود است؛ صف چاپ سیستم‌عامل معمولاً گزینهٔ مطمئن‌تری است.'}
                    </p>
                    {device.accessError && (
                      <p dir="ltr" className="mt-1 text-[10px] text-hub-red">
                        {device.accessError.code}: {device.accessError.message}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEdit({
                        ...fresh(device.connection),
                        name: device.product ?? 'USB device',
                      });
                      setDevices(null);
                    }}
                    className="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    تنظیم دستی
                  </button>
                </div>
              ))
            )}
          </div>
          <p className="flex items-start gap-2 border-t border-hub-line bg-slate-50 px-4 py-3 text-[10px] leading-5 text-hub-muted">
            <AlertCircle size={13} className="mt-0.5 shrink-0 text-hub-amber" />
            اتصال USB به‌تنهایی نوع یا سازگاری دستگاه را اثبات نمی‌کند. برای چاپ با درایور سازنده،
            صف سیستم‌عامل را انتخاب کنید.
          </p>
        </div>
      )}

      {queues && (
        <div className="mb-4 rounded-panel border border-hub-line bg-white shadow-panel">
          <div className="flex items-center justify-between gap-3 border-b border-hub-line px-4 py-3.5">
            <div className="flex items-center gap-2">
              <HardDrive size={16} className="text-hub-blue" />
              <div>
                <h3 className="text-sm font-semibold text-slate-800">صف‌های چاپ سیستم‌عامل</h3>
                <p className="text-[11px] text-hub-muted">
                  چاپ از طریق درایور نصب‌شده در ویندوز یا CUPS انجام می‌شود.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setQueues(null)}
              aria-label="بستن"
              className="rounded-md p-1.5 text-hub-muted hover:bg-slate-100"
            >
              <X size={15} />
            </button>
          </div>
          {queues.length === 0 ? (
            <p className="px-4 py-5 text-xs text-hub-muted">صف چاپی در سیستم‌عامل پیدا نشد.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {queues.map((queue) => (
                <div
                  key={queue.queueName}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="min-w-0 truncate text-sm text-slate-700">{queue.queueName}</span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setEdit({
                        ...fresh({ type: 'spooler', queueName: queue.queueName }),
                        name: queue.queueName,
                      })
                    }
                    className="shrink-0 rounded-lg bg-hub-blue-soft px-3 py-2 text-xs font-semibold text-hub-blue hover:bg-blue-100 disabled:opacity-50"
                  >
                    انتخاب صف
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {edit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEdit(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="printer-form-title"
            className="my-auto w-full max-w-xl rounded-2xl bg-white p-5 shadow-floating sm:p-7"
            onSubmit={(event) => {
              event.preventDefault();
              run(async () => {
                const next = {
                  ...config,
                  printers: [...config.printers.filter((printer) => printer.id !== edit.id), edit],
                };
                await save(next);
                setEdit(null);
              });
            }}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-hub-muted">پروفایل چاپ</p>
                <h2 id="printer-form-title" className="mt-1 text-lg font-semibold text-slate-900">
                  {configured(edit.id) ? 'تنظیم چاپگر' : 'افزودن چاپگر به‌صورت دستی'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEdit(null)}
                aria-label="بستن"
                className="rounded-lg p-2 text-hub-muted hover:bg-slate-100"
              >
                <X size={17} />
              </button>
            </div>
            <div className="mt-5 space-y-4">
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                نام نمایشی
                <input
                  required
                  maxLength={128}
                  value={edit.name}
                  onChange={(event) => update('name', event.target.value)}
                  className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              {edit.connection.type === 'spooler' && (
                <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                  نام صف سیستم‌عامل
                  <input
                    required
                    maxLength={256}
                    dir="ltr"
                    value={edit.connection.queueName}
                    onChange={(event) => {
                      if (edit.connection.type === 'spooler')
                        update('connection', { ...edit.connection, queueName: event.target.value });
                    }}
                    className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                  />
                </label>
              )}
              {edit.connection.type === 'network' && (
                <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                  <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                    IP خصوصی شبکه
                    <input
                      required
                      dir="ltr"
                      placeholder="192.168.1.50"
                      value={edit.connection.host}
                      onChange={(event) => {
                        if (edit.connection.type === 'network')
                          update('connection', { ...edit.connection, host: event.target.value });
                      }}
                      className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm font-normal"
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                    درگاه
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      required
                      value={edit.connection.port}
                      onChange={(event) => {
                        if (edit.connection.type === 'network')
                          update('connection', {
                            ...edit.connection,
                            port: Number(event.target.value),
                          });
                      }}
                      className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm font-normal"
                    />
                  </label>
                </div>
              )}
              {edit.connection.type === 'usb' && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs leading-6 text-hub-muted">
                  USB {edit.connection.vendorId.toString(16)}:
                  {edit.connection.productId.toString(16)} · پیکربندی مستقیم به شرایط دستگاه و
                  درایور نیاز دارد. برای بیشتر دستگاه‌های USB، ترجیحاً صف سیستم‌عامل را به‌جای اتصال
                  مستقیم انتخاب کنید.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-1.5 text-xs font-medium text-slate-700">
                  عرض کاغذ
                  <select
                    value={edit.paperMm}
                    onChange={(event) => update('paperMm', Number(event.target.value) as 58 | 80)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2.5 text-sm font-normal"
                  >
                    <option value={58}>۵۸ mm</option>
                    <option value={80}>۸۰ mm</option>
                  </select>
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700">
                  عرض dot
                  <input
                    type="number"
                    required
                    min={128}
                    max={832}
                    step={8}
                    value={edit.widthDots}
                    onChange={(event) => update('widthDots', Number(event.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2.5 text-sm font-normal"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700">
                  نسخه
                  <input
                    type="number"
                    required
                    min={1}
                    max={3}
                    value={edit.copies}
                    onChange={(event) => update('copies', Number(event.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2.5 text-sm font-normal"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700">
                  اندازهٔ قلم
                  <input
                    type="number"
                    required
                    min={12}
                    max={48}
                    value={edit.fontSize}
                    onChange={(event) => update('fontSize', Number(event.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2.5 text-sm font-normal"
                  />
                </label>
              </div>
              <label className="block space-y-1.5 text-xs font-medium text-slate-700">
                نام فونت چاپ
                <input
                  dir="ltr"
                  required
                  maxLength={128}
                  value={edit.fontFamily}
                  onChange={(event) => update('fontFamily', event.target.value)}
                  className="hub-focus-ring mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={edit.cut}
                  onChange={(event) => update('cut', event.target.checked)}
                  className="rounded border-slate-300 text-hub-blue"
                />
                برش خودکار؛ فقط در صورت وجود کاتر
              </label>
              <p className="text-[10px] leading-5 text-hub-muted">
                ۵۸ میلی‌متر معمولاً ۳۸۴ و ۸۰ میلی‌متر معمولاً ۵۷۶ dots است؛ مشخصات مدل را بررسی
                کنید. این مقادیر تضمین سازگاری نیستند.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap justify-between gap-2">
              <div>
                {configured(edit.id) && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (!confirm('پروفایل چاپ حذف شود؟ تاریخچهٔ کارهای قبلی باقی می‌ماند.'))
                        return;
                      run(async () => {
                        await save({
                          ...config,
                          printers: config.printers.filter((printer) => printer.id !== edit.id),
                          routes: config.routes.filter((route) => route.printerId !== edit.id),
                        });
                        setEdit(null);
                      });
                    }}
                    className="rounded-lg border border-hub-red/20 px-3 py-2 text-xs font-medium text-hub-red hover:bg-hub-red-soft disabled:opacity-50"
                  >
                    حذف پروفایل
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEdit(null)}
                  className="rounded-lg px-3 py-2 text-sm text-hub-muted"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={disabled}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-hub-blue px-4 py-2 text-sm font-semibold text-white hover:bg-hub-blue-dark disabled:opacity-50"
                >
                  ذخیرهٔ پروفایل
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
