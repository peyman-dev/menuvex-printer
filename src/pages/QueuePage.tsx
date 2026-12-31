import { useMemo, useState } from 'react';
import type { Printer, PrintJob } from '../../sdk/src/types';
import { api, errorText } from '../lib/agent';
import { isUncertainJob } from '../lib/devices';
import { describeAgentError } from '../i18n/errors';
import { useI18n } from '../i18n';
import { Alert, EmptyState, Icon, PageHead } from '../components/ds';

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
  const { t, locale, formatNumber, formatDateTime } = useI18n();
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
    ['all', t('queue.all')],
    ['pending', t('queue.pending')],
    ['completed', t('queue.completedFilter')],
    ['failed', t('queue.failedFilter')],
    ['cancelled', t('queue.cancelledFilter')],
  ];

  return (
    <div className="page-enter">
      <PageHead
        eyebrow={t('nav.queue')}
        title={t('queue.title')}
        sub={t('queue.sub')}
        actions={
          <>
            <button
              className="btn btn-secondary btn-sm"
              disabled={!desktop || busy}
              onClick={() => run(refresh)}
            >
              <Icon name="refresh" size={15} /> {t('queue.refresh')}
            </button>
            <button
              className="btn btn-danger btn-sm"
              disabled={!desktop || busy || jobs.length === 0}
              onClick={() => {
                if (confirm(t('queue.clearConfirm')))
                  run(async () => {
                    await api.clearQueue();
                    await refresh();
                  });
              }}
            >
              {t('queue.clear')}
            </button>
          </>
        }
      />

      {notice && (
        <Alert tone="info" onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      <div className="filter-row" role="tablist" aria-label={t('queue.filterLabel')}>
        {chips.map(([key, label]) => (
          <button
            key={key}
            className={`filter-chip${filter === key ? ' active' : ''}`}
            onClick={() => setFilter(key)}
          >
            {label} ({formatNumber(counts[key])})
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon="queue"
          title={jobs.length === 0 ? t('queue.emptyTitle') : t('queue.emptyFiltered')}
        >
          {t('queue.emptyBody')}
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('queue.tableId')}</th>
                <th>{t('queue.tablePrinter')}</th>
                <th>{t('queue.tableStatus')}</th>
                <th>{t('queue.tableAttempts')}</th>
                <th>{t('queue.tableActions')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((j) => {
                const uncertain = isUncertainJob(j);
                const canRetry = j.status === 'failed' && !uncertain;
                const described = j.error ? describeAgentError(j.error, t, locale) : null;
                const printerName =
                  printers.find((p) => p.id === j.printerId)?.name ?? j.printerId;
                return (
                  <tr key={j.jobId}>
                    <td>
                      <span className="mono">{j.jobId}</span>
                      <small>{formatDateTime(j.createdAt * 1000)}</small>
                      {described && (
                        <small className="error-text">
                          {described.title}
                          {j.error?.actionRequired ? ` · ${j.error.actionRequired}` : ''}
                          {described.technical && (
                            <details>
                              <summary>{t('app.technicalDetails')}</summary>
                              <span className="mono-ltr" dir="ltr">
                                {described.technical}
                              </span>
                            </details>
                          )}
                        </small>
                      )}
                      {uncertain && <small>{t('queue.uncertainNote')}</small>}
                    </td>
                    <td>
                      {printers.some((p) => p.id === j.printerId) ? (
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => onOpenPrinter(j.printerId)}
                        >
                          {printerName}
                        </button>
                      ) : (
                        j.printerId
                      )}
                    </td>
                    <td>
                      <span
                        className={`tag ${j.status === 'completed' ? 'online' : j.status === 'failed' ? 'offline' : ''}`}
                      >
                        {t(`job.${j.status}`)}
                      </span>
                    </td>
                    <td>{formatNumber(j.attempts)}</td>
                    <td>
                      <div className="row-actions">
                        {j.status === 'queued' && (
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => run(async () => void (await api.cancel(j.jobId)))}
                          >
                            {t('queue.cancel')}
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
                                  setNotice(t('queue.retried', { jobId: j.jobId }));
                                } catch (e) {
                                  setNotice(errorText(e));
                                }
                              })
                            }
                          >
                            <Icon name="refresh" size={14} /> {t('queue.retry')}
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
