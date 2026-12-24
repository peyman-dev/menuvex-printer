import { useCallback, useEffect, useMemo, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { AgentStatus, Printer, PrintJob } from '../sdk/src/types';
import {
  Activity,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  CircleHelp,
  Clock3,
  FileText,
  HardDrive,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  Network,
  Plug,
  Printer as PrinterIcon,
  Settings2,
  ShieldCheck,
  Trash2,
  Usb,
  Wifi,
  X,
} from 'lucide-react';
import { api, desktop, errorText, type Config, type RegisteredDevice } from './lib/agent';
import { DiscoveryCenter } from './components/DiscoveryCenter';
import { PrinterList } from './components/PrinterList';
import { Settings } from './components/Settings';

const emptyConfig: Config = {
  port: 8765,
  maxAttempts: 3,
  autostart: true,
  printers: [],
  routes: [],
};
const jobStatusLabel: Record<PrintJob['status'], string> = {
  queued: 'در صف',
  printing: 'در حال ارسال',
  completed: 'ارسال شد',
  failed: 'ناموفق',
  cancelled: 'لغوشده',
};
const tabs = [
  { id: 'home', label: 'خانه', Icon: LayoutDashboard },
  { id: 'devices', label: 'دستگاه‌های من', Icon: HardDrive },
  { id: 'add', label: 'افزودن دستگاه', Icon: Network },
  { id: 'plugins', label: 'افزونه‌ها', Icon: Boxes },
  { id: 'events', label: 'رویدادها و گزارش‌ها', Icon: FileText },
  { id: 'settings', label: 'تنظیمات', Icon: Settings2 },
] as const;
type TabId = (typeof tabs)[number]['id'];

function statusTone(status: string | undefined) {
  if (status === 'online' || status === 'completed' || status === 'compatible') return 'green';
  if (status === 'offline' || status === 'failed' || status === 'unsupported') return 'red';
  if (
    status === 'printing' ||
    status === 'queued' ||
    status === 'candidate' ||
    status === 'identified'
  )
    return 'amber';
  return 'gray';
}

function connectionStatusText(status: string) {
  const labels: Record<string, string> = {
    detected: 'پیدا شد',
    reachable: 'پاسخ‌گو',
    tested: 'آزمون اتصال شد',
    connected: 'متصل',
    configured: 'پیکربندی شد',
    operational: 'عملیاتی',
    'permission-required': 'نیازمند مجوز سیستم',
    unknown: 'بررسی‌نشده',
  };
  return labels[status] ?? 'وضعیت نامشخص';
}

function ToneDot({ tone }: { tone: string }) {
  const color =
    tone === 'green'
      ? 'bg-emerald-500'
      : tone === 'red'
        ? 'bg-rose-500'
        : tone === 'amber'
          ? 'bg-amber-500'
          : 'bg-slate-400';
  return (
    <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${color}`} aria-hidden="true" />
  );
}

function HeaderStatus({ status, isDesktop }: { status: AgentStatus | null; isDesktop: boolean }) {
  const ready = isDesktop && Boolean(status?.ready);
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${ready ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600'}`}
    >
      <ToneDot tone={ready ? 'green' : 'gray'} />
      {isDesktop ? (ready ? 'مرکز اتصال فعال' : 'اتصال محلی آماده نیست') : 'پیش‌نمایش مرورگر'}
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[.16em] text-hub-blue">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && (
          <p className="mt-1 max-w-3xl text-sm leading-7 text-hub-muted">{description}</p>
        )}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  footnote,
  tint = 'blue',
}: {
  icon: typeof PrinterIcon;
  label: string;
  value: string;
  footnote: string;
  tint?: 'blue' | 'teal' | 'amber' | 'slate';
}) {
  const colors = {
    blue: 'bg-hub-blue-soft text-hub-blue',
    teal: 'bg-hub-teal-soft text-hub-teal',
    amber: 'bg-hub-amber-soft text-hub-amber',
    slate: 'bg-slate-100 text-slate-600',
  };
  return (
    <article className="rounded-panel border border-hub-line bg-white p-4 shadow-panel sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-hub-muted">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
        </div>
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${colors[tint]}`}>
          <Icon size={19} />
        </span>
      </div>
      <p className="mt-3 text-[11px] text-hub-muted">{footnote}</p>
    </article>
  );
}

function Home({
  printers,
  jobs,
  registered,
  status,
  isDesktop,
  onNavigate,
}: {
  printers: Printer[];
  jobs: PrintJob[];
  registered: RegisteredDevice[];
  status: AgentStatus | null;
  isDesktop: boolean;
  onNavigate: (tab: TabId) => void;
}) {
  const pending = jobs.filter((job) => job.status === 'queued' || job.status === 'printing').length;
  const ready = printers.filter((printer) => printer.status === 'online').length;
  const [answer, setAnswer] = useState(
    'یک موضوع را انتخاب کنید؛ راهنما فقط توضیح می‌دهد و هیچ دستگاهی را به‌جای شما کنترل نمی‌کند.',
  );
  const helpTopics = [
    {
      question: 'چطور یک دستگاه را اضافه کنم؟',
      answer:
        'از «افزودن دستگاه» وارد مرکز جستجو شوید، شبکهٔ محلی موردنظر را انتخاب کنید و یک‌بار جستجو را آغاز کنید. سپس دستگاه را آزمایش کنید و برای ثبت، اقدام را خودتان تأیید کنید.',
    },
    {
      question: 'چرا دستگاه پیدا شد اما آماده نیست؟',
      answer:
        'پیدا شدن فقط وجود یک نشانی یا شناسه را نشان می‌دهد. برای بسیاری از دستگاه‌ها، سازنده باید پروتکل یا درایور سازگار را مشخص کند؛ پاسخ شبکه به‌تنهایی سازگاری یا کارکرد را اثبات نمی‌کند.',
    },
    {
      question: 'چاپ در صف مانده است؟',
      answer:
        'در «رویدادها و گزارش‌ها» وضعیت و پیام آخرین تلاش را بررسی کنید. اگر نتیجهٔ چاپ نامشخص است، قبل از ارسال دوباره خود برگه را بررسی کنید تا رسید تکراری چاپ نشود.',
    },
  ];
  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-2xl bg-[#15283d] px-6 py-7 text-white shadow-panel sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute -left-12 -top-16 h-64 w-64 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -left-2 -top-6 h-44 w-44 rounded-full border border-white/10" />
        <div className="relative grid gap-7 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-center">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] text-blue-100">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-300" /> مرکز اتصال تجهیزات
            </div>
            <h1 className="text-[28px] font-semibold tracking-tight sm:text-[34px]">
              همهٔ تجهیزات، یک‌جا
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-7 text-slate-300">
              مرکز اتصال هوشمند تجهیزات منووکس؛ دستگاه‌ها را پیدا کنید، هویت و سازگاری را بررسی کنید
              و فقط با تأیید خودتان ثبت کنید.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('add')}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-blue-50"
              >
                <Network size={16} /> افزودن دستگاه <ArrowLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('devices')}
                className="rounded-lg border border-white/20 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10"
              >
                مشاهدهٔ دستگاه‌ها
              </button>
            </div>
          </div>
          <div className="hidden items-center justify-center lg:flex">
            <div className="relative flex h-48 w-48 items-center justify-center rounded-full border border-white/10 bg-white/[.03]">
              <div className="absolute inset-5 rounded-full border border-dashed border-white/20" />
              <div className="absolute h-24 w-24 rounded-3xl bg-hub-blue shadow-[0_0_55px_rgba(45,114,220,.4)]">
                <div className="flex h-full items-center justify-center">
                  <Network size={33} strokeWidth={1.6} />
                </div>
              </div>
              <span className="absolute right-1 top-6 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#203954] text-blue-100">
                <PrinterIcon size={17} />
              </span>
              <span className="absolute bottom-4 left-2 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#203954] text-teal-200">
                <Usb size={17} />
              </span>
              <span className="absolute bottom-5 right-1 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#203954] text-blue-100">
                <Wifi size={17} />
              </span>
              <span className="absolute left-1 top-6 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#203954] text-teal-200">
                <Plug size={17} />
              </span>
            </div>
          </div>
        </div>
      </section>

      {!isDesktop && (
        <div className="flex items-start gap-3 rounded-xl border border-hub-amber/20 bg-hub-amber-soft p-4 text-sm leading-6 text-hub-amber">
          <CircleHelp size={18} className="mt-1 shrink-0" />
          <p>
            <strong>پیش‌نمایش بدون سخت‌افزار:</strong> برای جستجو یا چاپ واقعی، برنامهٔ دسکتاپ را
            اجرا کنید. این محیط دستگاه ساختگی نمایش نمی‌دهد.
          </p>
        </div>
      )}
      {status?.serverError && (
        <div
          role="alert"
          className="rounded-xl border border-hub-red/20 bg-hub-red-soft p-4 text-sm text-hub-red"
        >
          {status.serverError}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={PrinterIcon}
          label="چاپگرهای پیکربندی‌شده"
          value={printers.length.toLocaleString('fa-IR')}
          footnote={`${ready.toLocaleString('fa-IR')} در وضعیت آنلاین سیستم`}
          tint="blue"
        />
        <MetricCard
          icon={HardDrive}
          label="تجهیزات ثبت‌شده"
          value={registered.length.toLocaleString('fa-IR')}
          footnote="شامل تجهیزات غیرچاپی و دستگاه‌های نیازمند پروتکل"
          tint="teal"
        />
        <MetricCard
          icon={Clock3}
          label="در انتظار پردازش"
          value={pending.toLocaleString('fa-IR')}
          footnote="چاپ یا ارسال در حال انجام"
          tint="amber"
        />
        <MetricCard
          icon={Activity}
          label="اتصال محلی"
          value={status?.ready ? 'فعال' : 'غیرفعال'}
          footnote={status?.ready ? `درگاه ${status.port}` : 'وضعیت از برنامهٔ دسکتاپ خوانده می‌شود'}
          tint={status?.ready ? 'teal' : 'slate'}
        />
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,.8fr)]">
        <div className="rounded-panel border border-hub-line bg-white shadow-panel">
          <div className="flex items-center justify-between gap-3 border-b border-hub-line px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">نگاهی سریع</h2>
              <p className="mt-0.5 text-xs text-hub-muted">وضعیت پروفایل‌های چاپ فعال</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('devices')}
              className="text-xs font-semibold text-hub-blue hover:underline"
            >
              مدیریت دستگاه‌ها
            </button>
          </div>
          {printers.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                <PrinterIcon size={20} />
              </span>
              <p className="mt-3 text-sm font-medium text-slate-800">
                هنوز چاپگری پیکربندی نشده است
              </p>
              <p className="mt-1 text-xs text-hub-muted">
                جستجوی تجهیزات را آغاز کنید یا یک پروفایل را دستی وارد کنید.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('add')}
                className="mt-4 rounded-lg bg-hub-blue px-3.5 py-2 text-xs font-semibold text-white hover:bg-hub-blue-dark"
              >
                افزودن دستگاه
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {printers.slice(0, 4).map((printer) => (
                <div
                  key={printer.id}
                  className="flex items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <PrinterIcon size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{printer.name}</p>
                      <p className="truncate font-mono text-[11px] text-hub-muted" dir="ltr">
                        {printer.connection.type === 'network'
                          ? `${printer.connection.host}:${printer.connection.port}`
                          : printer.connection.type === 'spooler'
                            ? printer.connection.queueName
                            : `USB · ${printer.connection.vendorId.toString(16)}:${printer.connection.productId.toString(16)}`}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600">
                    <ToneDot tone={statusTone(printer.status)} />
                    {printer.status === 'online'
                      ? 'آنلاین'
                      : printer.status === 'offline'
                        ? 'قطع'
                        : printer.status === 'busy'
                          ? 'مشغول'
                          : 'نامشخص'}
                  </span>
                </div>
              ))}
            </div>
          )}
          {printers.length > 4 && (
            <div className="border-t border-hub-line px-5 py-3 text-center">
              <button
                type="button"
                onClick={() => onNavigate('devices')}
                className="text-xs font-medium text-hub-blue"
              >
                مشاهدهٔ {(printers.length - 4).toLocaleString('fa-IR')} مورد دیگر
              </button>
            </div>
          )}
        </div>
        <div className="rounded-panel border border-hub-line bg-white shadow-panel">
          <div className="flex items-center gap-3 border-b border-hub-line px-5 py-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-hub-blue-soft text-hub-blue">
              <LifeBuoy size={17} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">راهنمای MenuVex Hub</h2>
              <p className="text-xs text-hub-muted">پاسخ‌های محلی، بدون کنترل خودکار دستگاه</p>
            </div>
          </div>
          <div className="space-y-2 p-4">
            {helpTopics.map((topic) => (
              <button
                key={topic.question}
                type="button"
                onClick={() => setAnswer(topic.answer)}
                className="w-full rounded-lg border border-slate-100 px-3 py-2.5 text-right text-xs font-medium leading-5 text-slate-700 transition hover:border-hub-blue/20 hover:bg-hub-blue-soft/40"
              >
                {topic.question}
              </button>
            ))}
            <p
              aria-live="polite"
              className="rounded-lg bg-slate-50 p-3 text-xs leading-6 text-hub-muted"
            >
              {answer}
            </p>
          </div>
        </div>
      </section>
      <p className="flex items-center gap-2 text-[11px] leading-5 text-hub-muted">
        <ShieldCheck size={14} className="shrink-0 text-hub-teal" />
        جستجو فقط روی رابط محلی انتخاب‌شده انجام می‌شود؛ هیچ دستگاهی بدون انتخاب، آزمایش و تأیید شما
        ثبت یا کنترل نمی‌شود.
      </p>
    </div>
  );
}

function RegisteredDevices({
  devices,
  onRemove,
}: {
  devices: RegisteredDevice[];
  onRemove: (id: string) => void;
}) {
  if (!devices.length) return null;
  return (
    <section className="mb-6 rounded-panel border border-hub-line bg-white shadow-panel">
      <div className="border-b border-hub-line px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">فهرست تجهیزات ثبت‌شده</h2>
        <p className="mt-1 text-xs text-hub-muted">
          ثبت‌شده یعنی در فهرست شما ذخیره شده؛ این وضعیت به‌تنهایی اتصال یا کارکرد عملیاتی را اثبات
          نمی‌کند.
        </p>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
        {devices.map((device) => (
          <article key={device.id} className="rounded-xl border border-slate-100 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <HardDrive size={16} />
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-slate-800">{device.name}</h3>
                  <p className="text-[11px] text-hub-muted">
                    {device.category} · {device.transport}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (confirm('این دستگاه از فهرست و در صورت وجود از پروفایل چاپ فعال حذف شود؟'))
                    onRemove(device.id);
                }}
                className="rounded-md p-1.5 text-hub-muted hover:bg-hub-red-soft hover:text-hub-red"
                aria-label="حذف دستگاه ثبت‌شده"
                title="حذف از فهرست"
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-700">
                <ToneDot tone="gray" />
                ثبت‌شده
              </span>
              {device.connection && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
                  <ToneDot tone="gray" />
                  پیکربندی شد
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
                <ToneDot tone={statusTone(device.compatibilityStatus)} />
                {device.compatibilityStatus === 'compatible'
                  ? 'سازگار'
                  : device.compatibilityStatus === 'identified'
                    ? 'شناسایی‌شده'
                    : 'سازگاری تأییدنشده'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
                <ToneDot tone={statusTone(device.connectionStatus)} />
                {connectionStatusText(device.connectionStatus)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
                <ToneDot tone="gray" />
                عملیاتی: تأیید نشده
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-hub-muted">
              <span>{device.detectedService ?? 'سرویس نامشخص'}</span>
              <span className="font-mono" dir="ltr">
                {device.address ?? '—'}
                {device.port ? `:${device.port}` : ''}
              </span>
            </div>
            {device.notes && (
              <p className="mt-2 line-clamp-2 text-[11px] leading-5 text-hub-muted">
                {device.notes}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function EventsView({
  jobs,
  printers,
  busy,
  onRefresh,
  onCancel,
  onClear,
}: {
  jobs: PrintJob[];
  printers: Printer[];
  busy: boolean;
  onRefresh: () => void;
  onCancel: (id: string) => void;
  onClear: () => void;
}) {
  return (
    <div>
      <SectionHeading
        eyebrow="ACTIVITY"
        title="رویدادها و گزارش‌ها"
        description="وضعیت و تاریخچهٔ صف چاپ محلی. عبارت «ارسال شد» تأیید چاپ فیزیکی نیست؛ نتیجهٔ نامشخص را قبل از تلاش مجدد بررسی کنید."
        action={
          <>
            <button
              type="button"
              onClick={onRefresh}
              disabled={busy}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              به‌روزرسانی
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={busy || jobs.length === 0}
              className="rounded-lg border border-hub-red/20 bg-white px-3.5 py-2 text-xs font-medium text-hub-red hover:bg-hub-red-soft disabled:opacity-50"
            >
              پاک‌سازی تاریخچه
            </button>
          </>
        }
      />
      <div className="mb-4 flex items-start gap-2 rounded-xl border border-hub-blue/10 bg-hub-blue-soft/50 p-3 text-xs leading-6 text-hub-blue">
        <FileText size={15} className="mt-1 shrink-0" />
        این فهرست شامل حداکثر ۵۰۰ رخداد اخیر صف چاپ است؛ لاگ سیستمی یا رویدادهای جستجوی دستگاه را
        نمایش نمی‌دهد.
      </div>
      {jobs.length === 0 ? (
        <div className="rounded-panel border border-hub-line bg-white px-5 py-14 text-center shadow-panel">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Clock3 size={22} />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-slate-800">هنوز رخداد چاپی وجود ندارد</h2>
          <p className="mt-1 text-xs text-hub-muted">
            پس از ارسال درخواست چاپ، وضعیت آن اینجا ثبت می‌شود.
          </p>
        </div>
      ) : (
        <div className="hub-scrollbar overflow-x-auto rounded-panel border border-hub-line bg-white shadow-panel">
          <table className="min-w-[780px] w-full text-right">
            <thead className="bg-slate-50 text-[11px] text-hub-muted">
              <tr>
                <th className="px-5 py-3 font-medium">زمان و شناسه</th>
                <th className="px-4 py-3 font-medium">چاپگر</th>
                <th className="px-4 py-3 font-medium">وضعیت</th>
                <th className="px-4 py-3 font-medium">تلاش</th>
                <th className="px-5 py-3 font-medium">پیام</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((job) => (
                <tr key={job.jobId} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3">
                    <span className="font-mono text-[11px] text-slate-700" dir="ltr">
                      {job.jobId}
                    </span>
                    <span className="mt-1 block text-[10px] text-hub-muted">
                      {new Date(job.createdAt * 1000).toLocaleString('fa-IR')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {printers.find((printer) => printer.id === job.printerId)?.name ??
                      job.printerId}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700">
                      <ToneDot tone={statusTone(job.status)} />
                      {jobStatusLabel[job.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {job.attempts.toLocaleString('fa-IR')}
                  </td>
                  <td className="max-w-64 px-5 py-3 text-[11px] text-hub-muted">
                    {job.error ? (
                      <span className="text-hub-red">
                        {job.error.code} — {job.error.message}
                      </span>
                    ) : job.status === 'completed' ? (
                      'ارسال به درگاه انجام شد؛ چاپ فیزیکی تأیید نشده است.'
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {job.status === 'queued' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancel(job.jobId)}
                        className="rounded-md px-2 py-1 text-xs text-hub-red hover:bg-hub-red-soft"
                      >
                        لغو
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PluginsView() {
  return (
    <div>
      <SectionHeading
        eyebrow="EXTENSIONS"
        title="افزونه‌ها"
        description="اتصال افزودنی‌ها پس از بررسی امضا، مجوز و سطح دسترسی در دسترس خواهد بود."
      />
      <div className="rounded-panel border border-hub-line bg-white p-8 text-center shadow-panel sm:p-12">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
          <Boxes size={25} />
        </span>
        <h2 className="mt-4 text-base font-semibold text-slate-900">
          هنوز افزونهٔ تأییدشده‌ای نصب نیست
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-7 text-hub-muted">
          زیرساخت نصب افزونه در این نسخه منتشر نشده است. هیچ افزونه یا مخزن ثالثی به‌طور خودکار
          بارگیری یا اجرا نمی‌شود.
        </p>
        <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
          <ShieldCheck size={13} />
          بدون اجرای کد ناشناس
        </span>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabId>('home');
  const [config, setConfig] = useState<Config>(emptyConfig);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [registered, setRegistered] = useState<RegisteredDevice[]>([]);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

  const refresh = useCallback(async () => {
    if (!desktop) return;
    const [nextConfig, nextPrinters, nextJobs, nextStatus, nextDevices] = await Promise.all([
      api.config(),
      api.printers(),
      api.queue(),
      api.status(),
      api.registeredDevices(),
    ]);
    setConfig(nextConfig);
    setPrinters(nextPrinters);
    setJobs(nextJobs);
    setStatus(nextStatus);
    setRegistered(nextDevices);
  }, []);

  useEffect(() => {
    void refresh().catch((problem) => setError(errorText(problem)));
    if (!desktop) return;
    let disposed = false;
    let cleanup: (() => void)[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => void refresh().catch((problem) => setError(errorText(problem))),
        160,
      );
    };
    void Promise.all([
      listen<string>('navigate', (event) => {
        const requested = event.payload === 'open' ? 'home' : event.payload;
        if (tabs.some((item) => item.id === requested)) setTab(requested as TabId);
      }),
      listen('agent-event', refreshSoon),
      listen('hub-devices-updated', refreshSoon),
    ])
      .then((listeners) => {
        if (disposed) listeners.forEach((stop) => stop());
        else cleanup = listeners;
      })
      .catch((problem) => setError(errorText(problem)));
    const initial = setTimeout(refreshSoon, 1100);
    return () => {
      disposed = true;
      cleanup.forEach((stop) => stop());
      clearTimeout(timer);
      clearTimeout(initial);
    };
  }, [refresh]);

  const run = useCallback(
    (action: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError('');
      void action()
        .then(refresh)
        .catch((problem) => setError(errorText(problem)))
        .finally(() => setBusy(false));
    },
    [busy, refresh],
  );

  const save = useCallback(async (nextConfig: Config) => {
    await api.save(nextConfig);
    setConfig(nextConfig);
  }, []);

  const onRegistered = useCallback(
    async (_device: RegisteredDevice) => {
      await refresh();
    },
    [refresh],
  );

  const pending = useMemo(
    () => jobs.filter((job) => job.status === 'queued' || job.status === 'printing').length,
    [jobs],
  );
  const pageTitle = tabs.find((item) => item.id === tab)?.label ?? 'MenuVex Hub';

  const content =
    tab === 'home' ? (
      <Home
        printers={printers}
        jobs={jobs}
        registered={registered}
        status={status}
        isDesktop={desktop}
        onNavigate={setTab}
      />
    ) : tab === 'add' ? (
      <DiscoveryCenter config={config} save={save} onRegistered={onRegistered} />
    ) : tab === 'devices' ? (
      <div>
        <SectionHeading
          eyebrow="DEVICE CENTER"
          title="دستگاه‌های من"
          description="پروفایل‌های چاپ فعال و سایر تجهیزاتی که شما صریحاً ثبت کرده‌اید."
          action={
            <button
              type="button"
              onClick={() => setTab('add')}
              className="inline-flex items-center gap-2 rounded-lg bg-hub-blue px-3.5 py-2 text-xs font-semibold text-white hover:bg-hub-blue-dark"
            >
              <Network size={14} />
              افزودن دستگاه
            </button>
          }
        />
        <RegisteredDevices
          devices={registered}
          onRemove={(id) =>
            run(async () => {
              await api.removeRegisteredDevice(id);
            })
          }
        />
        <PrinterList
          printers={printers}
          config={config}
          save={save}
          disabled={!desktop || busy}
          run={run}
          onAdd={() => setTab('add')}
        />
      </div>
    ) : tab === 'plugins' ? (
      <PluginsView />
    ) : tab === 'events' ? (
      <EventsView
        jobs={jobs}
        printers={printers}
        busy={busy}
        onRefresh={() => run(refresh)}
        onCancel={(jobId) =>
          run(async () => {
            await api.cancel(jobId);
          })
        }
        onClear={() => {
          if (
            confirm(
              'صف چاپ خالی شود؟ درخواست‌های در انتظار لغو می‌شوند؛ ارسال فیزیکی که شروع شده قابل بازگردانی نیست.',
            )
          )
            run(async () => {
              await api.clearQueue();
            });
        }}
      />
    ) : (
      <Settings config={config} save={save} run={run} disabled={!desktop || busy} />
    );

  return (
    <div className="min-h-screen bg-hub-canvas lg:flex">
      {mobileNav && (
        <button
          type="button"
          aria-label="بستن منو"
          onClick={() => setMobileNav(false)}
          className="fixed inset-0 z-40 bg-slate-950/35 lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 right-0 z-50 flex w-[268px] flex-col border-l border-slate-200 bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${mobileNav ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <div className="flex h-[82px] items-center gap-3 border-b border-slate-100 px-5">
          <img src="/brand/menuvex-hub-icon.svg" alt="" className="h-10 w-10 rounded-xl" />
          <div className="min-w-0">
            <div className="text-[17px] font-semibold tracking-tight text-[#17293d]">
              MenuVex Hub
            </div>
            <div className="truncate text-[10px] text-hub-muted">
              مرکز اتصال هوشمند تجهیزات منووکس
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNav(false)}
            className="mr-auto rounded-lg p-2 text-hub-muted hover:bg-slate-100 lg:hidden"
            aria-label="بستن منو"
          >
            <X size={18} />
          </button>
        </div>
        <div className="px-4 pb-2 pt-5">
          <p className="px-3 text-[10px] font-semibold tracking-wide text-slate-400">فضای کاری</p>
        </div>
        <nav
          className="hub-scrollbar flex-1 space-y-1 overflow-y-auto px-3"
          aria-label="ناوبری اصلی"
        >
          {tabs.map(({ id, label, Icon }) => (
            <button
              type="button"
              key={id}
              onClick={() => {
                setTab(id);
                setMobileNav(false);
              }}
              className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-right text-[13px] transition ${tab === id ? 'bg-hub-blue-soft font-semibold text-hub-blue' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
              aria-current={tab === id ? 'page' : undefined}
            >
              <Icon
                size={17}
                className={
                  tab === id ? 'text-hub-blue' : 'text-slate-400 group-hover:text-slate-600'
                }
              />
              <span className="flex-1">{label}</span>
              {id === 'events' && pending > 0 && (
                <span className="min-w-5 rounded-full bg-hub-blue px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">
                  {pending.toLocaleString('fa-IR')}
                </span>
              )}
              {tab === id && <span className="h-1.5 w-1.5 rounded-full bg-hub-blue" />}
            </button>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-4">
          <div className="rounded-xl bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <ShieldCheck size={15} className="text-hub-teal" />
              کنترل در اختیار شماست
            </div>
            <p className="mt-1.5 text-[10px] leading-5 text-hub-muted">
              کشف دستگاه به‌تنهایی اتصال، اعتماد یا سازگاری را فعال نمی‌کند.
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between px-1 text-[10px] text-hub-muted">
            <span>MenuVex Hub</span>
            <span dir="ltr">v1.0.0</span>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-[66px] items-center justify-between border-b border-hub-line bg-white/95 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNav(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="باز کردن منو"
            >
              <Menu size={19} />
            </button>
            <div>
              <p className="text-[10px] text-hub-muted">
                MenuVex Hub <span className="px-1 text-slate-300">/</span> {pageTitle}
              </p>
              <p className="hidden text-xs font-semibold text-slate-800 sm:block">{pageTitle}</p>
            </div>
          </div>
          <HeaderStatus status={status} isDesktop={desktop} />
        </header>
        <main className="mx-auto w-full max-w-[1540px] px-4 py-6 sm:px-7 sm:py-8">
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-hub-red/20 bg-hub-red-soft px-4 py-3 text-sm text-hub-red"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                aria-label="بستن"
                className="rounded p-1 hover:bg-white/70"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {content}
          <footer className="mt-9 flex flex-col gap-1 border-t border-hub-line pt-4 text-[10px] text-hub-muted sm:flex-row sm:items-center sm:justify-between">
            <span>ارتباط سخت‌افزاری در همین رایانه انجام می‌شود.</span>
            <span className="flex items-center gap-1.5" dir="ltr">
              <CheckCircle2 size={12} className="text-hub-teal" /> Network · USB · Serial · BLE
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
