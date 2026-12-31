import { useCallback, useEffect, useState } from 'react';
import type { Printer, PrintJob } from '../../sdk/src/types';
import {
  api,
  errorText,
  type BluetoothSupport,
  type DiagnosticIssue,
  type HostInfo,
  type UsbSupport,
} from '../lib/agent';
import { connectionStateOf, stateLabel } from '../lib/devices';
import { describeDiagnostic, describeAgentError, toErrorLike } from '../i18n/errors';
import { useI18n } from '../i18n';
import { Alert, Badge, EmptyState, Icon, PageHead, Spinner } from '../components/ds';

/**
 * Diagnostics: localized, actionable issues first (title / likely cause / next step from the
 * error catalog), technical codes collapsed into details. Subsystem cards report honestly
 * what *this build on this OS* can do (USB compiled in? Bluetooth transport? host/distro?),
 * plus last success/failure and an exportable, secret-free report for support.
 */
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
  const { t, locale, formatNumber, formatDateTime } = useI18n();
  const [issues, setIssues] = useState<DiagnosticIssue[] | null>(null);
  const [bluetooth, setBluetooth] = useState<BluetoothSupport | null>(null);
  const [usb, setUsb] = useState<UsbSupport | null>(null);
  const [host, setHost] = useState<HostInfo | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [found, bt, usbStatus, hostInfo] = await Promise.all([
        api.diagnostics(),
        api.bluetoothStatus().catch(() => null),
        api.usbStatus().catch(() => null),
        api.hostInfo().catch(() => null),
      ]);
      setIssues(found);
      setBluetooth(bt);
      setUsb(usbStatus);
      setHost(hostInfo);
      setCheckedAt(formatDateTime(Date.now()));
    } catch (e) {
      setIssues(null);
      setError(describeAgentError(toErrorLike(e), t, locale).title);
    } finally {
      setLoading(false);
    }
  }, [t, locale, formatDateTime]);

  useEffect(() => {
    if (desktop) void load();
  }, [desktop, load]);

  const failedJobs = jobs.filter((j) => j.status === 'failed').length;
  const sortedJobs = [...jobs].sort((a, b) => b.createdAt - a.createdAt);
  const lastSuccess = sortedJobs.find((j) => j.status === 'completed');
  const lastFailure = sortedJobs.find((j) => j.status === 'failed');

  const exportReport = () => {
    // Secret-free by construction: no pairing key, no receipt/document content.
    const report = {
      generatedAt: new Date().toISOString(),
      host,
      usb,
      bluetooth,
      issues: (issues ?? []).map((issue) => ({
        code: issue.code,
        severity: issue.severity,
        printerId: issue.printerId ?? null,
        technicalDetail: issue.technicalDetail ?? issue.detail,
      })),
      printers: printers.map((p) => ({
        name: p.name,
        kind: p.device?.connectionType ?? p.connection.type,
        status: p.status,
        connectionState: connectionStateOf(p),
      })),
      lastJobs: sortedJobs.slice(0, 20).map((j) => ({
        jobId: j.jobId,
        printerId: j.printerId,
        status: j.status,
        attempts: j.attempts,
        createdAt: j.createdAt,
        errorCode: j.error?.code ?? null,
      })),
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'menuvex-diagnostics.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-enter">
      <PageHead
        eyebrow={t('diag.title')}
        title={t('diag.title')}
        sub={t('diag.sub')}
        actions={
          <>
            <button
              className="btn btn-secondary btn-sm"
              disabled={!desktop || loading || busy}
              onClick={() => void load()}
            >
              {loading ? (
                <Spinner label={t('diag.checking')} />
              ) : (
                <>
                  <Icon name="refresh" size={15} /> {t('diag.recheck')}
                </>
              )}
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!desktop || !issues}
              onClick={exportReport}
            >
              {t('diag.exportReport')}
            </button>
          </>
        }
      />

      {!desktop ? (
        <>
          <EmptyState icon="diagnostics" title={t('diag.desktopRequiredTitle')}>
            {t('diag.desktopRequiredBody')}
          </EmptyState>
          <div className="card">
            <h3 className="card-title">{t('diag.summaryTitle')}</h3>
            <p className="muted-text">
              {t('diag.summaryValue', {
                printers: formatNumber(printers.length),
                failed: formatNumber(failedJobs),
              })}
            </p>
          </div>
        </>
      ) : (
        <>
          {error && (
            <Alert tone="error" title={t('diag.failedTitle')}>
              {error}
            </Alert>
          )}

          {loading && !issues && (
            <div className="card">
              <Spinner label={t('diag.loading')} />
            </div>
          )}

          {issues && issues.length === 0 && (
            <Alert tone="ok" title={t('diag.allOk')}>
              {t('diag.allOkBody')}
              {checkedAt && <span> {t('diag.lastChecked', { time: checkedAt })}</span>}
            </Alert>
          )}

          {issues?.map((issue, i) => {
            const described = describeDiagnostic(issue, t, locale);
            return (
              <article
                key={`${issue.code}:${issue.printerId ?? ''}:${i}`}
                className={`card issue-card${issue.severity === 'error' ? ' sev-error' : issue.severity === 'info' ? ' sev-info' : ''}`}
              >
                <div className="card-head">
                  <h3
                    className="card-title"
                    style={{ display: 'flex', gap: 8, alignItems: 'center' }}
                  >
                    <Icon name={issue.severity === 'error' ? 'alert' : 'info'} size={18} />
                    {described.title}
                  </h3>
                  <Badge tone={issue.severity === 'error' ? 'error' : issue.severity === 'info' ? 'info' : 'warn'}>
                    <span className="mono-ltr">{issue.code}</span>
                  </Badge>
                </div>
                <p className="muted-text">{described.detail}</p>
                <p style={{ fontSize: 13, lineHeight: 1.9, margin: '6px 0 0' }}>
                  <strong>{t('diag.nextStep')}</strong> {described.action}
                </p>
                <details>
                  <summary>{t('app.technicalDetails')}</summary>
                  <span className="mono-ltr" dir="ltr">
                    {described.technical}
                  </span>
                </details>
                {issue.printerId && printers.some((p) => p.id === issue.printerId) && (
                  <div className="row-actions" style={{ marginTop: 10 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => onOpenPrinter(issue.printerId!)}
                    >
                      {t('diag.openPrinter')}
                    </button>
                  </div>
                )}
              </article>
            );
          })}

          <div className="card">
            <div className="card-head">
              <h3 className="card-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Icon name="usb" size={18} /> {t('diag.usbTitle')}
              </h3>
              {usb && (
                <Badge tone={usb.compiledIn ? 'ok' : 'error'}>
                  {usb.compiledIn ? t('diag.usbCompiled') : t('diag.usbNotCompiled')}
                </Badge>
              )}
            </div>
            {usb ? (
              <p className="muted-text" dir="auto">
                {usb.detail}
              </p>
            ) : (
              <p className="muted-text">{t('common.loading')}</p>
            )}
            <div className="kv-grid" style={{ marginTop: 10 }}>
              <div className="kv">
                <span className="k">{t('diag.lastSuccess')}</span>
                <span className="v">
                  {lastSuccess
                    ? `${lastSuccess.jobId} · ${formatDateTime(lastSuccess.createdAt * 1000)}`
                    : t('diag.none')}
                </span>
              </div>
              <div className="kv">
                <span className="k">{t('diag.lastFailure')}</span>
                <span className="v">
                  {lastFailure
                    ? `${lastFailure.jobId} · ${formatDateTime(lastFailure.createdAt * 1000)}${lastFailure.error ? ` · ${lastFailure.error.code}` : ''}`
                    : t('diag.none')}
                </span>
              </div>
            </div>
          </div>

          {bluetooth && (
            <div className="card">
              <div className="card-head">
                <h3 className="card-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Icon name="bluetooth" size={18} /> {t('diag.bluetoothTitle')}
                </h3>
                <Badge tone="info">
                  <span className="mono-ltr">{bluetooth.os}</span>
                </Badge>
              </div>
              <div className="kv-grid">
                <div className="kv">
                  <span className="k">{t('diag.classic')}</span>
                  <span className="v">
                    {bluetooth.classicSupported ? t('diag.supported') : t('diag.notSupported')}
                  </span>
                  <span className="muted-text" style={{ display: 'block' }}>
                    {bluetooth.classicDetail}
                  </span>
                </div>
                <div className="kv">
                  <span className="k">{t('diag.ble')}</span>
                  <span className="v">
                    {bluetooth.bleSupported ? t('diag.supported') : t('diag.notSupported')}
                  </span>
                  <span className="muted-text" style={{ display: 'block' }}>
                    {bluetooth.bleDetail}
                  </span>
                </div>
              </div>
              <p className="muted-text">{t('diag.btNote')}</p>
            </div>
          )}

          {host && (
            <div className="card">
              <h3 className="card-title">{t('diag.hostTitle')}</h3>
              <p className="muted-text">
                <span dir="ltr">
                  {host.prettyName} · {host.archDisplay}
                </span>
                {host.distroVersion && (
                  <>
                    {' · '}
                    <span className="mono-ltr">
                      {host.distroId}/{host.distroVersion}
                    </span>
                  </>
                )}
              </p>
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">{t('diag.liveStatus')}</h3>
            </div>
            {printers.length === 0 ? (
              <p className="muted-text">{t('diag.noPrinters')}</p>
            ) : (
              <div className="candidate-list">
                {printers.map((p) => (
                  <div className="source-row" key={p.id}>
                    <span>{p.name}</span>
                    <span className="muted-text">{stateLabel(connectionStateOf(p), t)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
