import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentStatus, Printer, PrintJob } from '../../sdk/src/types';
import {
  api,
  type Config,
  type UnifiedDiscovery,
} from '../lib/agent';
import {
  buildConnectableDevices,
  connectionStateOf,
  isUncertainJob,
  kindLabelOf,
  type ConnectableDevice,
} from '../lib/devices';
import { describeAgentError, toErrorLike, type DescribedError } from '../i18n/errors';
import { useI18n } from '../i18n';
import { Alert, Badge, EmptyState, Icon, PageHead, Spinner, StatusBadge } from '../components/ds';
import { PairingPanel } from '../components/PairingPanel';
import { ConnectWizard } from '../components/ConnectWizard';
import type { IconName } from '../components/ds';

const KIND_ICON: Record<string, IconName> = {
  usb: 'usb',
  network: 'network',
  spooler: 'spooler',
  bluetoothClassic: 'bluetooth',
  bluetoothLe: 'bluetooth',
};

/**
 * Home — the single control center. Agent status, automatic discovery across USB / LAN /
 * OS queues / Bluetooth, the pairing key and the configured printers all live here; the
 * inline wizard connects a discovered device without leaving the page. “Connected” is only
 * ever shown when the agent's live probe answered.
 */
export function DashboardPage({
  printers,
  jobs,
  status,
  busy,
  desktop,
  config,
  onNavigate,
  onRefresh,
}: {
  printers: Printer[];
  jobs: PrintJob[];
  status: AgentStatus | null;
  busy: boolean;
  desktop: boolean;
  config: Config;
  onNavigate: (page: 'printers' | 'add' | 'queue' | 'diagnostics' | 'settings') => void;
  onRefresh: () => void;
}) {
  const { t, locale, formatNumber, formatDateTime } = useI18n();
  const [discovery, setDiscovery] = useState<UnifiedDiscovery | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<DescribedError | null>(null);
  const [testError, setTestError] = useState<DescribedError | null>(null);
  const [wizardDevice, setWizardDevice] = useState<ConnectableDevice | null>(null);
  const scanStarted = useRef(false);

  const devices = useMemo(
    () => (discovery ? buildConnectableDevices(discovery, config.printers) : []),
    [discovery, config.printers],
  );

  const scan = useCallback(async () => {
    if (!desktop) return;
    setScanning(true);
    setScanError(null);
    try {
      setDiscovery(await api.discoverAll());
    } catch (e) {
      setScanError(describeAgentError(toErrorLike(e), t, locale));
    } finally {
      setScanning(false);
    }
  }, [desktop, t, locale]);

  // Automatic discovery on first open — the operator should never have to hunt for a scan
  // button to find a counter printer that is already plugged in.
  useEffect(() => {
    if (desktop && !scanStarted.current) {
      scanStarted.current = true;
      void scan();
    }
  }, [desktop, scan]);

  const connected = printers.filter((p) => connectionStateOf(p) === 'connected').length;
  const uncertainJobs = jobs.filter((j) => j.status === 'failed' && isUncertainJob(j)).length;
  const recent = [...jobs].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
  const lastJob = recent[0];
  const lastPrintText = !lastJob
    ? t('home.lastPrintNone')
    : lastJob.status === 'completed'
      ? t('home.lastPrintSuccess')
      : lastJob.status === 'failed'
        ? t('home.lastPrintFailed')
        : t('home.lastPrintPending');

  const testPrint = async (printerId: string) => {
    setTestError(null);
    try {
      await api.test(printerId);
      onRefresh();
    } catch (e) {
      setTestError(describeAgentError(toErrorLike(e), t, locale));
    }
  };

  return (
    <div className="page-enter">
      <PageHead
        eyebrow={t('home.eyebrow')}
        title={t('home.title')}
        sub={t('home.sub')}
        actions={
          <>
            <button
              className="btn btn-secondary btn-sm"
              disabled={!desktop || busy || scanning}
              onClick={() => void scan()}
            >
              <Icon name="search" size={15} /> {t('home.scan')}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              disabled={!desktop || busy}
              onClick={onRefresh}
            >
              <Icon name="refresh" size={15} /> {t('home.refresh')}
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!desktop}
              onClick={() => onNavigate('add')}
            >
              <Icon name="plus" size={15} /> {t('nav.addPrinter')}
            </button>
          </>
        }
      />

      {/* A · Agent status */}
      <section className="card" aria-label={t('home.agentStatus')}>
        <div className="card-head">
          <h3 className="card-title">{t('home.agentStatus')}</h3>
          <Badge tone={status?.ready ? 'ok' : 'warn'}>
            {desktop ? (status?.ready ? t('home.agentRunning') : t('home.agentStopped')) : t('header.preview')}
          </Badge>
        </div>
        <div className="kv-grid">
          <div className="kv">
            <span className="k">{t('home.menuvexConnection')}</span>
            <span className="v">
              {desktop && status?.ready ? t('home.menuvexReady') : t('home.menuvexNotReady')}
            </span>
          </div>
          <div className="kv">
            <span className="k">{t('home.printService')}</span>
            <span className="v">
              {t('home.printServiceValue', { port: status?.port ?? config.port })}
            </span>
          </div>
          <div className="kv">
            <span className="k">{t('home.discoveredCount')}</span>
            <span className="v">
              {formatNumber(discovery ? devices.length : printers.length)}
            </span>
          </div>
          <div className="kv">
            <span className="k">{t('home.connectedCount')}</span>
            <span className="v">{formatNumber(connected)}</span>
          </div>
          <div className="kv">
            <span className="k">{t('home.registeredCount')}</span>
            <span className="v">{formatNumber(printers.length)}</span>
          </div>
          <div className="kv">
            <span className="k">{t('home.lastPrint')}</span>
            <span className="v">
              {lastPrintText}
              {lastJob && (
                <small className="muted-text" style={{ display: 'block' }}>
                  {formatDateTime(lastJob.createdAt * 1000)}
                </small>
              )}
            </span>
          </div>
        </div>
        {status?.serverError && (
          <Alert tone="error">
            {describeAgentError({ code: status.serverError.split(':')[0] }, t, locale).title}
            <details>
              <summary>{t('app.technicalDetails')}</summary>
              <span className="mono-ltr" dir="ltr">
                {status.serverError}
              </span>
            </details>
          </Alert>
        )}
        {uncertainJobs > 0 && (
          <Alert tone="warn">{t('home.uncertainWarning', { count: formatNumber(uncertainJobs) })}</Alert>
        )}
        {testError && (
          <Alert tone="error" title={testError.title} onClose={() => setTestError(null)}>
            {testError.solution}
          </Alert>
        )}
      </section>

      {/* B · Automatic discovery + inline connect */}
      <section className="card" aria-label={t('home.discoveryTitle')}>
        <div className="card-head">
          <h3 className="card-title">{t('home.discoveryTitle')}</h3>
          <button
            className="btn btn-secondary btn-sm"
            disabled={!desktop || scanning}
            onClick={() => void scan()}
          >
            {scanning ? <Spinner label={t('home.scanning')} /> : <><Icon name="search" size={15} /> {t('home.scan')}</>}
          </button>
        </div>
        <p className="muted-text">{t('home.discoverySub')}</p>

        {!desktop ? (
          <p className="muted-text">{t('diag.desktopRequiredBody')}</p>
        ) : scanning && devices.length === 0 ? (
          <p>
            <Spinner label={t('home.scanning')} />
          </p>
        ) : scanError ? (
          <Alert tone="error" title={scanError.title}>
            {scanError.solution}
            {scanError.technical && (
              <details>
                <summary>{t('app.technicalDetails')}</summary>
                <span className="mono-ltr" dir="ltr">
                  {scanError.technical}
                </span>
              </details>
            )}
          </Alert>
        ) : devices.length === 0 ? (
          <EmptyState icon="printer" title={t('home.noDevicesTitle')}>
            {t('home.noDevicesBody')}
          </EmptyState>
        ) : (
          <>
            <div className="candidate-list">
              {devices.map((device) => (
                <div className="candidate" key={device.key}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                    <span className="cand-title">
                      <Icon name={KIND_ICON[device.kind] ?? 'printer'} size={16} />
                      {device.title}
                      {device.likelyPrinter && <Badge tone="info">{t('home.likelyPrinter')}</Badge>}
                      {device.configured && <Badge tone="ok">{t('home.configured')}</Badge>}
                      {device.kind === 'usb' && !device.accessible && (
                        <Badge tone="warn">{t('home.notAccessible')}</Badge>
                      )}
                    </span>
                    <span className="cand-sub">
                      {kindLabelOf(device.kind, t)} ·{' '}
                      <span className="mono-ltr" dir="ltr">
                        {device.subtitle}
                      </span>
                      {device.kind === 'usb' && device.accessible ? ` · ${t('home.accessible')}` : ''}
                    </span>
                  </div>
                  <span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={device.configured}
                      onClick={() => setWizardDevice(device)}
                    >
                      {t('home.connect')}
                    </button>
                  </span>
                </div>
              ))}
            </div>
            <p className="muted-text">{t('home.scanHint')}</p>
            {discovery?.usbError && (
              <Alert tone="warn">
                {describeAgentError(discovery.usbError, t, locale).title}
                <details>
                  <summary>{t('app.technicalDetails')}</summary>
                  <span className="mono-ltr" dir="ltr">
                    {discovery.usbError.code}: {discovery.usbError.message}
                  </span>
                </details>
              </Alert>
            )}
          </>
        )}
      </section>

      {/* D · Pairing (automatic, on Home) */}
      <PairingPanel desktop={desktop} />

      {/* My printers (quick actions, no page change needed for a test print) */}
      <section className="card" aria-label={t('home.myPrinters')}>
        <div className="card-head">
          <h3 className="card-title">{t('home.myPrinters')}</h3>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('printers')}>
            {t('nav.printers')}
          </button>
        </div>
        {printers.length === 0 ? (
          <EmptyState icon="printer" title={t('home.noPrintersTitle')}>
            {t('home.noPrintersBody')}
          </EmptyState>
        ) : (
          printers.map((p) => (
            <div className="source-row" key={p.id}>
              <span>
                <strong>{p.name}</strong>{' '}
                <StatusBadge state={connectionStateOf(p)} />
                <span className="muted-text" style={{ display: 'block' }}>
                  {kindLabelOf(
                    p.device?.connectionType ?? p.connection.type,
                    t,
                  )}
                </span>
              </span>
              <span className="row-actions">
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={!desktop || busy}
                  onClick={() => void testPrint(p.id)}
                >
                  {t('home.testPrint')}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('printers')}>
                  {t('home.openDetails')}
                </button>
              </span>
            </div>
          ))
        )}
      </section>

      {/* Recent activity */}
      <section className="card" aria-label={t('home.recentActivity')}>
        <div className="card-head">
          <h3 className="card-title">{t('home.recentActivity')}</h3>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('queue')}>
            {t('home.viewQueue')}
          </button>
        </div>
        {recent.length === 0 ? (
          <p className="muted-text">{t('home.noJobs')}</p>
        ) : (
          <div className="table-wrap" style={{ border: 0 }}>
            <table>
              <thead>
                <tr>
                  <th>{t('home.tableId')}</th>
                  <th>{t('home.tablePrinter')}</th>
                  <th>{t('home.tableStatus')}</th>
                  <th>{t('home.tableTime')}</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((j) => {
                  const described = j.error ? describeAgentError(j.error, t, locale) : null;
                  return (
                    <tr key={j.jobId}>
                      <td>
                        <span className="mono">{j.jobId}</span>
                        {described && (
                          <small className={isUncertainJob(j) ? 'error-text' : undefined}>
                            {described.title}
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
                      </td>
                      <td>{printers.find((p) => p.id === j.printerId)?.name ?? j.printerId}</td>
                      <td>
                        <span
                          className={`tag ${j.status === 'completed' ? 'online' : j.status === 'failed' ? 'offline' : ''}`}
                        >
                          {t(`job.${j.status}`)}
                        </span>
                      </td>
                      <td>
                        <small>{formatDateTime(j.createdAt * 1000)}</small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {wizardDevice && (
        <ConnectWizard
          device={wizardDevice}
          config={config}
          onClose={() => setWizardDevice(null)}
          onSaved={() => {
            onRefresh();
            void scan();
          }}
          onViewQueue={() => {
            setWizardDevice(null);
            onNavigate('queue');
          }}
        />
      )}
    </div>
  );
}
