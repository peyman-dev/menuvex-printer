import { useCallback, useEffect, useState } from 'react';
import type { Printer, PrintJob } from '../../sdk/src/types';
import { api, errorText, type BluetoothSupport, type DiagnosticIssue } from '../lib/agent';
import { connectionStateOf } from '../lib/devices';
import { Alert, Badge, EmptyState, Icon, PageHead, Spinner } from '../components/ds';

export function DiagnosticsPage({
  printers,
  jobs,
  desktop,
  busy,
  onOpenPrinter,
}: {
  printers: Printer[];
  jobs: PrintJob[];
  desktop: boolean;
  busy: boolean;
  onOpenPrinter: (printerId: string) => void;
}) {
  const [issues, setIssues] = useState<DiagnosticIssue[] | null>(null);
  const [bluetooth, setBluetooth] = useState<BluetoothSupport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [found, bt] = await Promise.all([
        api.diagnostics(),
        api.bluetoothStatus().catch(() => null),
      ]);
      setIssues(found);
      setBluetooth(bt);
      setCheckedAt(new Date().toLocaleString('fa-IR'));
    } catch (e) {
      setIssues(null);
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (desktop) void load();
  }, [desktop, load]);

  const failedJobs = jobs.filter((j) => j.status === 'failed').length;

  return (
    <div className="page-enter">
      <PageHead
        eyebrow="DIAGNOSTICS"
        title="مرکز عیب‌یابی"
        sub="تشخیص بر اساس آخرین بررسی واقعی Agent و تاریخچهٔ چاپ‌ها ساخته می‌شود. هر مورد، علت محتمل و قدم بعدی مشخص دارد."
        actions={
          <button className="btn btn-secondary btn-sm" disabled={!desktop || loading || busy} onClick={() => void load()}>
            {loading ? <Spinner label="در حال بررسی…" /> : <><Icon name="refresh" size={15} /> بررسی دوباره</>}
          </button>
        }
      />

      {!desktop ? (
        <>
          <EmptyState icon="diagnostics" title="عیب‌یابی سخت‌افزار نیازمند برنامه دسکتاپ است">
            در پیش‌نمایش مرورگر هیچ پرینتر یا job واقعی وجود ندارد و چیزی جعل نمی‌شود. برنامه
            MenuVex Printer را اجرا کنید تا بررسی بلوتوث، USB، شبکه و صف چاپ انجام شود.
          </EmptyState>
          <div className="card">
            <h3 className="card-title">خلاصهٔ دادهٔ بارگذاری‌شده</h3>
            <p className="muted-text">
              پرینتر ثبت‌شده: {printers.length.toLocaleString('fa-IR')} · چاپ ناموفق در تاریخچه:{' '}
              {failedJobs.toLocaleString('fa-IR')}
            </p>
          </div>
        </>
      ) : (
        <>
          {error && (
            <Alert tone="error" title="بررسی عیب‌یابی ناموفق بود">
              <span dir="ltr">{error}</span>
            </Alert>
          )}

          {loading && !issues && (
            <div className="card">
              <Spinner label="در حال خواندن وضعیت پرینترها و تاریخچهٔ چاپ…" />
            </div>
          )}

          {issues && issues.length === 0 && (
            <Alert tone="ok" title="مشکلی پیدا نشد">
              همهٔ پرینترهای ثبت‌شده در آخرین بررسی پاسخ داده‌اند و چاپ ناموفقی در تاریخچه نیست.
              {checkedAt && <span> آخرین بررسی: {checkedAt}</span>}
            </Alert>
          )}

          {issues?.map((issue, i) => (
            <article
              key={`${issue.code}:${issue.printerId ?? ''}:${i}`}
              className={`card issue-card${issue.severity === 'error' ? ' sev-error' : issue.severity === 'info' ? ' sev-info' : ''}`}
            >
              <div className="card-head">
                <h3 className="card-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Icon name={issue.severity === 'error' ? 'alert' : 'info'} size={18} />
                  {issue.title}
                </h3>
                <Badge tone={issue.severity === 'error' ? 'error' : issue.severity === 'info' ? 'info' : 'warn'}>
                  <span className="mono-ltr">{issue.code}</span>
                </Badge>
              </div>
              <p className="muted-text">{issue.detail}</p>
              <p style={{ fontSize: 13, lineHeight: 1.9, margin: '6px 0 0' }}>
                <strong>قدم بعدی:</strong> {issue.action}
              </p>
              {issue.printerId && printers.some((p) => p.id === issue.printerId) && (
                <div className="row-actions" style={{ marginTop: 10 }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => onOpenPrinter(issue.printerId!)}>
                    مشاهده جزئیات پرینتر
                  </button>
                </div>
              )}
            </article>
          ))}

          {bluetooth && (
            <div className="card">
              <div className="card-head">
                <h3 className="card-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Icon name="bluetooth" size={18} /> بلوتوث در این سیستم
                </h3>
                <Badge tone="info">
                  <span className="mono-ltr">{bluetooth.os}</span>
                </Badge>
              </div>
              <div className="kv-grid">
                <div className="kv">
                  <span className="k">بلوتوث کلاسیک (SPP/RFCOMM)</span>
                  <span className="v">{bluetooth.classicSupported ? 'پشتیبانی می‌شود' : 'در این build/OS در دسترس نیست'}</span>
                  <span className="muted-text" style={{ display: 'block' }}>{bluetooth.classicDetail}</span>
                </div>
                <div className="kv">
                  <span className="k">بلوتوث کم‌مصرف (BLE/GATT)</span>
                  <span className="v">{bluetooth.bleSupported ? 'پشتیبانی می‌شود' : 'در این build/OS در دسترس نیست'}</span>
                  <span className="muted-text" style={{ display: 'block' }}>{bluetooth.bleDetail}</span>
                </div>
              </div>
              <p className="muted-text">
                جفت‌سازی (Pairing) همیشه توسط سیستم‌عامل انجام می‌شود؛ Agent آن را دور نمی‌زند و
                «متصل» را فقط پس از پاسخ واقعی دستگاه نشان می‌دهد.
              </p>
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">وضعیت لحظه‌ای پرینترها</h3>
            </div>
            {printers.length === 0 ? (
              <p className="muted-text">پرینتری ثبت نشده است.</p>
            ) : (
              <p className="muted-text">
                {printers
                  .map((p) => `${p.name}: ${connectionStateOf(p)}`)
                  .join(' · ')}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
