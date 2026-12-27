import { useMemo, useState } from 'react';
import type { Printer, PrintJob } from '../../sdk/src/types';
import { api, errorText } from '../lib/agent';
import { isUncertainJob } from '../lib/devices';
import { Alert, EmptyState, Icon, PageHead } from '../components/ds';

const JOB_LABEL: Record<PrintJob['status'], string> = {
  queued: 'در صف',
  printing: 'در حال ارسال',
  completed: 'ارسال شد',
  failed: 'ناموفق',
  cancelled: 'لغوشده',
};

type Filter = 'all' | 'pending' | 'completed' | 'failed' | 'cancelled';

export function QueuePage({
  jobs,
  printers,
  busy,
  desktop,
  run,
  refresh,
  onOpenPrinter,
}: {
  jobs: PrintJob[];
  printers: Printer[];
  busy: boolean;
  desktop: boolean;
  run: (action: () => Promise<void>) => void;
  refresh: () => Promise<void>;
  onOpenPrinter: (printerId: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [notice, setNotice] = useState('');

  const counts = useMemo(
    () => ({
      all: jobs.length,
      pending: jobs.filter((j) => j.status === 'queued' || j.status === 'printing').length,
      completed: jobs.filter((j) => j.status === 'completed').length,
      failed: jobs.filter((j) => j.status === 'failed').length,
      cancelled: jobs.filter((j) => j.status === 'cancelled').length,
    }),
    [jobs],
  );

  const visible = jobs.filter((j) => {
    switch (filter) {
      case 'pending':
        return j.status === 'queued' || j.status === 'printing';
      default:
        return filter === 'all' || j.status === filter;
    }
  });

  const chips: [Filter, string][] = [
    ['all', 'همه'],
    ['pending', 'در انتظار'],
    ['completed', 'ارسال‌شده'],
    ['failed', 'ناموفق'],
    ['cancelled', 'لغوشده'],
  ];

  return (
    <div className="page-enter">
      <PageHead
        eyebrow="PRINT QUEUE"
        title="صف چاپ"
        sub="۵۰۰ چاپ اخیر. «ارسال شد» یعنی داده به مسیر چاپ تحویل داده شده، نه تأیید چاپ فیزیکی. چاپ‌های ناموفقِ بدون نتیجهٔ نامشخص را می‌توانید دوباره در صف بگذارید."
        actions={
          <>
            <button className="btn btn-secondary btn-sm" disabled={!desktop || busy} onClick={() => run(refresh)}>
              <Icon name="refresh" size={15} /> به‌روزرسانی
            </button>
            <button
              className="btn btn-danger btn-sm"
              disabled={!desktop || busy || jobs.length === 0}
              onClick={() => {
                if (
                  confirm(
                    'صف چاپ خالی شود؟ jobهای در انتظار لغو و تاریخچه حذف می‌شود. job در حال چاپ دست نمی‌خورد و شناسه‌های حذف‌شده در صورت ارسال دوباره، دوباره چاپ می‌شوند.',
                  )
                )
                  run(async () => {
                    await api.clearQueue();
                    await refresh();
                  });
              }}
            >
              پاک‌سازی صف
            </button>
          </>
        }
      />

      {notice && (
        <Alert tone="info" onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      <div className="filter-row" role="tablist" aria-label="فیلتر وضعیت چاپ">
        {chips.map(([key, label]) => (
          <button
            key={key}
            className={`filter-chip${filter === key ? ' active' : ''}`}
            onClick={() => setFilter(key)}
          >
            {label} ({counts[key].toLocaleString('fa-IR')})
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <EmptyState icon="queue" title={jobs.length === 0 ? 'هنوز چاپی ثبت نشده است' : 'چاپی با این وضعیت وجود ندارد'}>
          درخواست‌های چاپ و نتیجهٔ ارسال آن‌ها اینجا نمایش داده می‌شود.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>شناسه</th>
                <th>پرینتر</th>
                <th>وضعیت</th>
                <th>تلاش</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((j) => {
                const uncertain = isUncertainJob(j);
                const canRetry = j.status === 'failed' && !uncertain;
                return (
                  <tr key={j.jobId}>
                    <td>
                      <span className="mono">{j.jobId}</span>
                      <small>{new Date(j.createdAt * 1000).toLocaleString('fa-IR')}</small>
                      {j.error && (
                        <small className="error-text">
                          {j.error.code} — {j.error.message}
                          {j.error.actionRequired ? ` · ${j.error.actionRequired}` : ''}
                        </small>
                      )}
                      {uncertain && (
                        <small>نتیجه نامشخص است: قبل از چاپ مجدد رسیدن برگه را بررسی کنید و با شناسهٔ جدید ارسال کنید.</small>
                      )}
                    </td>
                    <td>
                      {printers.some((p) => p.id === j.printerId) ? (
                        <button className="btn btn-ghost btn-sm" onClick={() => onOpenPrinter(j.printerId)}>
                          {printers.find((p) => p.id === j.printerId)?.name ?? j.printerId}
                        </button>
                      ) : (
                        j.printerId
                      )}
                    </td>
                    <td>
                      <span
                        className={`tag ${j.status === 'completed' ? 'online' : j.status === 'failed' ? 'offline' : ''}`}
                      >
                        {JOB_LABEL[j.status]}
                      </span>
                    </td>
                    <td>{j.attempts.toLocaleString('fa-IR')}</td>
                    <td>
                      <div className="row-actions">
                        {j.status === 'queued' && (
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => run(async () => void (await api.cancel(j.jobId)))}
                          >
                            لغو
                          </button>
                        )}
                        {canRetry && (
                          <button
                            className="btn btn-secondary btn-sm"
                            disabled={busy || !desktop}
                            onClick={() =>
                              run(async () => {
                                try {
                                  await api.retryJob(j.jobId);
                                  setNotice(`چاپ ${j.jobId} دوباره در صف قرار گرفت.`);
                                } catch (e) {
                                  setNotice(errorText(e));
                                }
                              })
                            }
                          >
                            <Icon name="refresh" size={14} /> تلاش دوباره
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
