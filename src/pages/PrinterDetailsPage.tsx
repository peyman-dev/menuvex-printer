import { useEffect, useState } from 'react';
import type { Printer, PrintJob } from '../../sdk/src/types';
import { api, errorText, type Config, type PrinterConfig } from '../lib/agent';
import {
  connectionStateOf,
  describeConnection,
  hardwareKey,
  isUncertainJob,
  KIND_LABELS,
} from '../lib/devices';
import { Alert, Badge, EmptyState, Field, Icon, PageHead, StatusBadge } from '../components/ds';

const JOB_LABEL: Record<PrintJob['status'], string> = {
  queued: 'در صف',
  printing: 'در حال ارسال',
  completed: 'ارسال شد',
  failed: 'ناموفق',
  cancelled: 'لغوشده',
};

export function PrinterDetailsPage({
  printerId,
  config,
  printers,
  jobs,
  busy,
  desktop,
  save,
  run,
  onBack,
  onRemoved,
}: {
  printerId: string;
  config: Config;
  printers: Printer[];
  jobs: PrintJob[];
  busy: boolean;
  desktop: boolean;
  save: (c: Config) => Promise<void>;
  run: (action: () => Promise<void>) => void;
  onBack: () => void;
  onRemoved: () => void;
}) {
  const profile = config.printers.find((p) => p.id === printerId);
  const view = printers.find((p) => p.id === printerId);
  const [draft, setDraft] = useState<PrinterConfig | null>(null);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'ok' | 'error' | 'info'>('info');

  useEffect(() => {
    setDraft(profile ? { ...profile } : null);
    setMessage('');
    // profile object identity changes on every config refresh; reset only on target change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printerId]);

  if (!profile || !draft) {
    return (
      <div className="page-enter">
        <PageHead eyebrow="PRINTER DETAILS" title="جزئیات پرینتر" />
        <EmptyState icon="printer" title="این پرینتر پیدا نشد" action={<button className="btn btn-primary" onClick={onBack}>بازگشت به پرینترها</button>}>
          ممکن است حذف شده باشد یا Agent هنوز آن را بارگذاری نکرده باشد.
        </EmptyState>
      </div>
    );
  }

  const state = view ? connectionStateOf(view) : 'unavailable';
  const recentJobs = jobs.filter((j) => j.printerId === printerId).slice(0, 6);
  const lastError = recentJobs.find((j) => j.status === 'failed')?.error;
  const update = <K extends keyof PrinterConfig>(key: K, value: PrinterConfig[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  const probe = async () => {
    setMessage('');
    try {
      const status = await api.probe(printerId);
      setMessageTone(status === 'online' ? 'ok' : 'info');
      setMessage(status === 'online' ? 'بررسی اتصال: پرینتر پاسخ داد (آنلاین).' : `بررسی اتصال: وضعیت «${status}» — پرینتر پاسخ کامل نداد.`);
    } catch (e) {
      setMessageTone('error');
      setMessage(errorText(e));
    }
  };

  return (
    <div className="page-enter">
      <PageHead
        eyebrow="PRINTER DETAILS"
        title={profile.name}
        sub={KIND_LABELS[profile.connection.type] ?? profile.connection.type}
        actions={
          <>
            <button className="btn btn-ghost btn-sm" onClick={onBack}>
              <Icon name="back" size={15} /> بازگشت
            </button>
            <button className="btn btn-secondary btn-sm" disabled={!desktop || busy} onClick={() => void probe()}>
              <Icon name="refresh" size={15} /> بررسی اتصال
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!desktop || busy}
              onClick={() =>
                run(async () => {
                  await api.test(printerId);
                  setMessageTone('ok');
                  setMessage('چاپ آزمایشی در صف قرار گرفت؛ نتیجه را در صف چاپ ببینید.');
                })
              }
            >
              چاپ آزمایشی
            </button>
          </>
        }
      />

      <div className="row-actions" style={{ marginBottom: 4 }}>
        <StatusBadge state={state} />
        <Badge tone="muted">
          <span className="mono-ltr">{hardwareKey(profile.connection)}</span>
        </Badge>
        {view?.device?.supportedProtocols.map((proto) => (
          <Badge key={proto} tone="info">
            <span className="mono-ltr">{proto}</span>
          </Badge>
        ))}
      </div>

      {message && (
        <Alert tone={messageTone} onClose={() => setMessage('')}>
          {message}
        </Alert>
      )}
      {lastError && (
        <Alert tone="error" title="آخرین خطای این پرینتر">
          <span dir="auto">
            {lastError.code} — {lastError.message}
            {isUncertainJob({ error: lastError }) ? ' این نتیجه نامشخص است؛ قبل از چاپ مجدد رسیدن برگه را بررسی کنید.' : ''}
          </span>
        </Alert>
      )}

      <div className="card">
        <div className="card-head">
          <h3 className="card-title">اطلاعات اتصال و دستگاه</h3>
        </div>
        <div className="kv-grid">
          <div className="kv">
            <span className="k">نوع اتصال</span>
            <span className="v">{KIND_LABELS[profile.connection.type] ?? profile.connection.type}</span>
          </div>
          <div className="kv">
            <span className="k">شناسهٔ سیستم‌عامل / آدرس</span>
            <span className="v mono-ltr" dir="ltr">{view?.device?.platformId ?? describeConnection(profile.connection)}</span>
          </div>
          <div className="kv">
            <span className="k">سازنده</span>
            <span className="v">{view?.device?.manufacturer ?? '—'}</span>
          </div>
          <div className="kv">
            <span className="k">مدل</span>
            <span className="v">{view?.device?.model ?? '—'}</span>
          </div>
          <div className="kv">
            <span className="k">کاغذ</span>
            <span className="v">{profile.paperMm} میلی‌متر · {profile.widthDots} dots</span>
          </div>
          <div className="kv">
            <span className="k">نسخه / برش / فونت</span>
            <span className="v">
              {profile.copies} نسخه · {profile.cut ? 'برش خودکار' : 'بدون برش'} · <span className="mono-ltr">{profile.fontFamily}</span> {profile.fontSize}
            </span>
          </div>
        </div>
        {profile.connection.type === 'bluetoothClassic' && (
          <p className="muted-text">
            این پروفایل روی پورت سریال ساخته‌شده توسط سیستم‌عامل پس از Pair شدن کار می‌کند
            (<span className="mono-ltr" dir="ltr">{profile.connection.devicePath}</span>). اگر پورت
            تغییر کرد، در تنظیمات بلوتوث سیستم‌عامل دوباره Pair کنید و این پرینتر را ویرایش کنید.
          </p>
        )}
        {profile.connection.type === 'bluetoothLe' && (
          <p className="muted-text">
            اتصال BLE با شناسهٔ <span className="mono-ltr" dir="ltr">{profile.connection.peripheralId}</span>{' '}
            برقرار می‌شود؛ اگر پرینتر در جستجو پیدا نشد، آن را نزدیک و روشن نگه دارید.
          </p>
        )}
      </div>

      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await save({
              ...config,
              printers: config.printers.map((p) => (p.id === draft.id ? draft : p)),
            });
            setMessageTone('ok');
            setMessage('تنظیمات ذخیره شد.');
          });
        }}
      >
        <div className="card-head">
          <h3 className="card-title">تنظیمات چاپ</h3>
        </div>
        <Field label="نام پرینتر">
          <input className="input" required maxLength={128} value={draft.name} onChange={(e) => update('name', e.target.value)} />
        </Field>
        <div className="form-row">
          <Field label="عرض کاغذ">
            <select
              className="select"
              value={draft.paperMm}
              onChange={(e) => {
                const paperMm = Number(e.target.value) as 58 | 80;
                setDraft({ ...draft, paperMm, widthDots: paperMm === 58 ? 384 : 576 });
              }}
            >
              <option value={58}>58 میلی‌متر</option>
              <option value={80}>80 میلی‌متر</option>
            </select>
          </Field>
          <Field label="عرض واقعی — dots">
            <input className="input" type="number" required min={128} max={832} step={8} value={draft.widthDots} onChange={(e) => update('widthDots', Number(e.target.value))} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="تعداد نسخه">
            <input className="input" type="number" required min={1} max={3} value={draft.copies} onChange={(e) => update('copies', Number(e.target.value))} />
          </Field>
          <Field label="اندازه فونت">
            <input className="input" type="number" required min={12} max={48} value={draft.fontSize} onChange={(e) => update('fontSize', Number(e.target.value))} />
          </Field>
        </div>
        <Field label="فونت">
          <input className="input mono-ltr" dir="ltr" value={draft.fontFamily} onChange={(e) => update('fontFamily', e.target.value)} />
        </Field>
        <label className="field check-line">
          <input type="checkbox" checked={draft.cut} onChange={(e) => update('cut', e.target.checked)} />
          برش خودکار — فقط پرینترهای دارای کاتر
        </label>
        <div className="row-actions">
          <button className="btn btn-primary" disabled={!desktop || busy}>
            ذخیره تنظیمات
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={!desktop || busy}
            onClick={() => {
              if (confirm('پرینتر حذف شود؟ jobهای قبلی با پروفایل ذخیره‌شده خود باقی می‌مانند.')) {
                run(async () => {
                  await save({
                    ...config,
                    printers: config.printers.filter((p) => p.id !== draft.id),
                    raw_passthrough: {
                      ...config.raw_passthrough,
                      printers: Object.fromEntries(
                        Object.entries(config.raw_passthrough.printers).filter(([id]) => id !== draft.id),
                      ),
                    },
                    routes: config.routes.filter((r) => r.printerId !== draft.id),
                  });
                  onRemoved();
                });
              }
            }}
          >
            <Icon name="trash" size={15} /> حذف پرینتر
          </button>
        </div>
        <p className="muted-text">
          کنترل‌های ESC/POS خام و صف RAW در تنظیمات محلی (صفحه تنظیمات) قرار دارند و از اینجا تغییر
          نمی‌کنند.
        </p>
      </form>

      <div className="card">
        <div className="card-head">
          <h3 className="card-title">فعالیت اخیر چاپ این پرینتر</h3>
        </div>
        {recentJobs.length === 0 ? (
          <p className="muted-text">برای این پرینتر هنوز چاپی ثبت نشده است.</p>
        ) : (
          <div className="table-wrap" style={{ border: 0 }}>
            <table>
              <thead>
                <tr>
                  <th>شناسه</th>
                  <th>وضعیت</th>
                  <th>تلاش</th>
                  <th>زمان</th>
                </tr>
              </thead>
              <tbody>
                {recentJobs.map((j) => (
                  <tr key={j.jobId}>
                    <td>
                      <span className="mono">{j.jobId}</span>
                      {j.error && <small className="error-text">{j.error.code} — {j.error.message}</small>}
                    </td>
                    <td>
                      <span className={`tag ${j.status === 'completed' ? 'online' : j.status === 'failed' ? 'offline' : ''}`}>
                        {JOB_LABEL[j.status]}
                      </span>
                    </td>
                    <td>{j.attempts}</td>
                    <td><small>{new Date(j.createdAt * 1000).toLocaleString('fa-IR')}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
