import type { AgentStatus, Printer, PrintJob } from '../../sdk/src/types';
import { connectionStateOf, isUncertainJob } from '../lib/devices';
import type { PageKey } from '../lib/nav';
import { Badge, EmptyState, Icon, PageHead, StatCard } from '../components/ds';

const JOB_LABEL: Record<PrintJob['status'], string> = {
  queued: 'در صف',
  printing: 'در حال ارسال',
  completed: 'ارسال شد',
  failed: 'ناموفق',
  cancelled: 'لغوشده',
};

export function DashboardPage({
  printers,
  jobs,
  status,
  busy,
  desktop,
  onNavigate,
  onRefresh,
}: {
  printers: Printer[];
  jobs: PrintJob[];
  status: AgentStatus | null;
  busy: boolean;
  desktop: boolean;
  onNavigate: (page: PageKey) => void;
  onRefresh: () => void;
}) {
  const connected = printers.filter((p) => connectionStateOf(p) === 'connected').length;
  const disconnected = printers.filter((p) =>
    ['disconnected', 'unavailable'].includes(connectionStateOf(p)),
  ).length;
  const errors = printers.filter((p) => p.status === 'error').length;
  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'printing').length;
  const failedJobs = jobs.filter((j) => j.status === 'failed');
  const uncertainJobs = failedJobs.filter(isUncertainJob).length;
  const recent = [...jobs].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
  const fa = (n: number) => n.toLocaleString('fa-IR');

  return (
    <div className="page-enter">
      <div className="hero">
        <div>
          <p className="eyebrow">YOUR LOCAL PRINTING COMPANION</p>
          <h1>
            سفارش ثبت شود.
            <br />
            <span>فاکتور چاپ شود.</span>
          </h1>
          <p>ارتباط پایدار بین صندوق شما و پرینترهای کافه — روی همین دستگاه، بدون واسطه ابری.</p>
        </div>
        <div className="connection-diagram" aria-hidden="true">
          <span>MenuVex PWA</span>
          <i>↓</i>
          <strong>
            Print Agent <span className="dot" />
          </strong>
          <i>↓</i>
          <span>USB · LAN · Bluetooth</span>
        </div>
      </div>

      <PageHead
        eyebrow="DASHBOARD"
        title="داشبورد"
        sub="وضعیت واقعی پرینترها و چاپ‌ها بر اساس آخرین بررسی Agent؛ «متصل» فقط وقتی نمایش داده می‌شود که دستگاه پاسخ داده باشد."
        actions={
          <>
            <button className="btn btn-secondary btn-sm" disabled={!desktop || busy} onClick={onRefresh}>
              <Icon name="refresh" size={15} /> به‌روزرسانی
            </button>
            <button className="btn btn-primary btn-sm" disabled={!desktop} onClick={() => onNavigate('add')}>
              <Icon name="plus" size={15} /> افزودن پرینتر
            </button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard icon="printer" label="پرینترهای ثبت‌شده" value={fa(printers.length)} hint="در این دستگاه ذخیره شده‌اند" />
        <StatCard icon="check" label="متصل" value={fa(connected)} tone="ok" hint="آخرین بررسی پاسخ داده است" />
        <StatCard icon="x" label="قطع / در دسترس نیست" value={fa(disconnected)} hint="نیازمند بررسی در جزئیات یا عیب‌یابی" />
        <StatCard icon="alert" label="خطای پرینتر" value={fa(errors)} tone={errors > 0 ? 'error' : undefined} hint="وضعیت خطا در آخرین بررسی" />
        <StatCard
          icon="queue"
          label="چاپ‌های فعال"
          value={fa(activeJobs)}
          hint={failedJobs.length ? `${fa(failedJobs.length)} ناموفق در تاریخچه` : 'بدون خطای اخیر'}
          tone={uncertainJobs > 0 ? 'warn' : undefined}
        />
        <StatCard
          icon="diagnostics"
          label="سرویس محلی"
          value={desktop ? (status?.ready ? 'آماده' : 'آماده نیست') : 'پیش‌نمایش'}
          tone={desktop && status?.ready ? 'ok' : undefined}
          hint={desktop ? `127.0.0.1:${status?.port ?? '—'}` : 'نیازمند برنامه دسکتاپ'}
        />
      </div>

      {printers.length === 0 ? (
        <EmptyState
          icon="printer"
          title="هنوز پرینتری اضافه نشده است"
          action={
            <button className="btn btn-primary" disabled={!desktop} onClick={() => onNavigate('add')}>
              <Icon name="plus" size={16} /> افزودن اولین پرینتر
            </button>
          }
        >
          پرینتر را با جستجوی خودکار پیدا کنید؛ USB، شبکه، صف نصب‌شده یا بلوتوث. اگر پیدا نشد، اتصال
          دستی با IP هم available است.
        </EmptyState>
      ) : (
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">فعالیت اخیر چاپ</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('queue')}>
              مشاهده صف چاپ
            </button>
          </div>
          {recent.length === 0 ? (
            <p className="muted-text">هنوز چاپی ثبت نشده است. اولین چاپ آزمایشی را از صفحه پرینترها اجرا کنید.</p>
          ) : (
            <div className="table-wrap" style={{ border: 0 }}>
              <table>
                <thead>
                  <tr>
                    <th>شناسه</th>
                    <th>پرینتر</th>
                    <th>وضعیت</th>
                    <th>زمان</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((j) => (
                    <tr key={j.jobId}>
                      <td>
                        <span className="mono">{j.jobId}</span>
                        {j.error && (
                          <small className={isUncertainJob(j) ? 'error-text' : undefined}>
                            {j.error.code} — {j.error.message}
                          </small>
                        )}
                      </td>
                      <td>{printers.find((p) => p.id === j.printerId)?.name ?? j.printerId}</td>
                      <td>
                        <span
                          className={`tag ${j.status === 'completed' ? 'online' : j.status === 'failed' ? 'offline' : ''}`}
                        >
                          {JOB_LABEL[j.status]}
                        </span>
                      </td>
                      <td>
                        <small>{new Date(j.createdAt * 1000).toLocaleString('fa-IR')}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3 className="card-title">اقدام سریع</h3>
        </div>
        <div className="row-actions">
          <button className="btn btn-secondary" onClick={() => onNavigate('printers')}>
            <Icon name="printer" size={16} /> پرینترهای من
          </button>
          <button className="btn btn-secondary" onClick={() => onNavigate('queue')}>
            <Icon name="queue" size={16} /> صف چاپ
            {activeJobs > 0 && <Badge tone="info">{fa(activeJobs)}</Badge>}
          </button>
          <button className="btn btn-secondary" onClick={() => onNavigate('diagnostics')}>
            <Icon name="diagnostics" size={16} /> مرکز عیب‌یابی
          </button>
          <button className="btn btn-secondary" onClick={() => onNavigate('settings')}>
            <Icon name="settings" size={16} /> تنظیمات
          </button>
        </div>
        {uncertainJobs > 0 && (
          <p className="muted-text" style={{ marginTop: 10 }}>
            هشدار: {fa(uncertainJobs)} چاپ با نتیجهٔ نامشخص وجود دارد — قبل از چاپ مجدد، رسیدن برگه را
            بررسی کنید. این چاپ‌ها خودکار تکرار نمی‌شوند.
          </p>
        )}
      </div>
    </div>
  );
}
