import { useCallback, useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { AgentStatus, Printer, PrintJob } from '../sdk/src/types';
import { api, APP_VERSION, desktop, type Config } from './lib/agent';
import { PAGE_TITLE_KEYS, type PageKey } from './lib/nav';
import { describeAgentError, toErrorLike, type DescribedError } from './i18n/errors';
import { useI18n } from './i18n';
import { ConnectionStatus } from './components/ConnectionStatus';
import { Icon, type IconName } from './components/ds';
import { DashboardPage } from './pages/DashboardPage';
import { PrintersPage } from './pages/PrintersPage';
import { AddPrinterPage } from './pages/AddPrinterPage';
import { PrinterDetailsPage } from './pages/PrinterDetailsPage';
import { QueuePage } from './pages/QueuePage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { SettingsPage, type Theme } from './pages/SettingsPage';

const emptyConfig: Config = {
  port: 8765,
  maxAttempts: 3,
  autostart: true,
  raw_passthrough: { enabled: false, max_bytes: 1_048_576, printers: {} },
  printers: [],
  routes: [],
};

/** The simplified v2.0.5 information architecture: Home is the control center where
 * discovery + connection happen inline; manual adding stays one click away from Home. */
const NAV: { key: Exclude<PageKey, 'details' | 'add'>; icon: IconName; labelKey: string }[] = [
  { key: 'dashboard', icon: 'dashboard', labelKey: 'nav.home' },
  { key: 'printers', icon: 'printer', labelKey: 'nav.printers' },
  { key: 'queue', icon: 'queue', labelKey: 'nav.queue' },
  { key: 'diagnostics', icon: 'diagnostics', labelKey: 'nav.diagnostics' },
  { key: 'settings', icon: 'settings', labelKey: 'nav.settings' },
];

const PAGE_KEYS: PageKey[] = [
  'dashboard',
  'printers',
  'add',
  'details',
  'queue',
  'diagnostics',
  'settings',
];

function initialTheme(): Theme {
  try {
    return localStorage.getItem('menuvex-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const { t, locale, setLocale, formatNumber } = useI18n();
  const [page, setPage] = useState<PageKey>('dashboard');
  const [selectedPrinterId, setSelectedPrinterId] = useState('');
  const [config, setConfig] = useState<Config>(emptyConfig);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [error, setError] = useState<DescribedError | null>(null);
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('menuvex-theme', theme);
    } catch {
      /* storage unavailable (preview) — theme still applies to this session */
    }
  }, [theme]);

  const refresh = useCallback(async () => {
    if (!desktop) return;
    const [c, p, j, s] = await Promise.all([
      api.config(),
      api.printers(),
      api.queue(),
      api.status(),
    ]);
    setConfig(c);
    setPrinters(p);
    setJobs(j);
    setStatus(s);
  }, []);

  const showError = useCallback(
    (e: unknown) => {
      setError(describeAgentError(toErrorLike(e), t, locale));
    },
    [t, locale],
  );

  useEffect(() => {
    void refresh().catch(showError);
    if (!desktop) return;
    let disposed = false;
    let cleanup: (() => void)[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    void Promise.all([
      listen<string>('navigate', (e) => {
        // Tray/single-instance payloads: 'open' lands on Home; legacy tab names map onto
        // the simplified pages.
        const target = e.payload === 'open' ? 'dashboard' : e.payload;
        if ((PAGE_KEYS as string[]).includes(target)) setPage(target as PageKey);
      }),
      listen('agent-event', () => {
        clearTimeout(timer);
        timer = setTimeout(() => void refresh().catch(showError), 150);
      }),
    ]).then((f) => {
      if (disposed) f.forEach((fn) => fn());
      else cleanup = f;
    });
    const initial = setTimeout(() => void refresh().catch(showError), 1200);
    return () => {
      disposed = true;
      cleanup.forEach((f) => f());
      clearTimeout(timer);
      clearTimeout(initial);
    };
  }, [refresh, showError]);

  function run(f: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    void f()
      .then(refresh)
      .catch(showError)
      .finally(() => setBusy(false));
  }

  const save = async (c: Config) => {
    await api.save(c);
    setConfig(c);
  };

  const openDetails = (printerId: string) => {
    setSelectedPrinterId(printerId);
    setPage('details');
  };

  const pending = jobs.filter((j) => j.status === 'queued' || j.status === 'printing').length;
  const failed = jobs.filter((j) => j.status === 'failed').length;
  const serverError = status?.serverError
    ? describeAgentError({ code: status.serverError.split(':')[0] }, t, locale)
    : null;

  return (
    <div className="app">
      <aside>
        <div className="brand">
          <img className="brand-mark" src="/favicon.png" alt="MenuVex" />
          <div>
            MenuVex<small>PRINTER PLATFORM</small>
          </div>
        </div>
        <div className="workspace-label">{t('app.workspace')}</div>
        <nav aria-label={t('app.workspace')}>
          {NAV.map((item) => (
            <button
              className={page === item.key ? 'active' : ''}
              key={item.key}
              aria-current={page === item.key ? 'page' : undefined}
              onClick={() => setPage(item.key)}
            >
              <span className="nav-icon">
                <Icon name={item.icon} />
              </span>
              {t(item.labelKey)}
              {item.key === 'queue' && pending > 0 && <b>{formatNumber(pending)}</b>}
              {item.key === 'diagnostics' && failed > 0 && <b>{formatNumber(failed)}</b>}
              {item.key === 'printers' && printers.length > 0 && (
                <b>{formatNumber(printers.length)}</b>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-icon">⌁</div>
          <strong>{t('app.localNote')}</strong>
          <p>{t('app.localNoteSub')}</p>
          <span className="mono">v{APP_VERSION}</span>
        </div>
      </aside>
      <main>
        <header>
          <span className="breadcrumb">
            MenuVex <span>/</span> {t(PAGE_TITLE_KEYS[page])}
          </span>
          <div className="header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm theme-toggle"
              aria-label={theme === 'dark' ? t('header.themeLight') : t('header.themeDark')}
              title={theme === 'dark' ? t('header.themeLight') : t('header.themeDark')}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
            <ConnectionStatus status={status} desktop={desktop} />
          </div>
        </header>
        <div className="content">
          {!desktop && (
            <div className="notice">
              <strong>{t('app.previewTitle')}</strong> {t('app.previewBody')}
            </div>
          )}
          {error && (
            <div role="alert" className="notice error">
              <strong>{error.title}</strong>
              {error.solution && <span> {error.solution}</span>}
              {error.technical && (
                <details>
                  <summary>{t('app.technicalDetails')}</summary>
                  <span className="mono-ltr" dir="ltr">
                    {error.technical}
                  </span>
                </details>
              )}
              <button className="subtle" onClick={() => setError(null)}>
                ×
              </button>
            </div>
          )}
          {serverError && status?.serverError && (
            <div role="alert" className="notice error">
              <strong>{serverError.title}</strong>
              <details>
                <summary>{t('app.technicalDetails')}</summary>
                <span className="mono-ltr" dir="ltr">
                  {status.serverError}
                </span>
              </details>
            </div>
          )}

          {page === 'dashboard' && (
            <DashboardPage
              printers={printers}
              jobs={jobs}
              status={status}
              busy={busy}
              desktop={desktop}
              config={config}
              onNavigate={(p) => setPage(p)}
              onRefresh={() => run(refresh)}
            />
          )}
          {page === 'printers' && (
            <PrintersPage
              printers={printers}
              config={config}
              save={save}
              disabled={!desktop || busy}
              run={run}
              onOpenDetails={openDetails}
            />
          )}
          {page === 'add' && (
            <AddPrinterPage
              config={config}
              save={save}
              onOpenDetails={openDetails}
              onGoPrinters={() => setPage('printers')}
            />
          )}
          {page === 'details' && (
            <PrinterDetailsPage
              printerId={selectedPrinterId}
              config={config}
              printers={printers}
              jobs={jobs}
              busy={busy}
              desktop={desktop}
              save={save}
              run={run}
              onBack={() => setPage('printers')}
              onRemoved={() => setPage('printers')}
            />
          )}
          {page === 'queue' && (
            <QueuePage
              jobs={jobs}
              printers={printers}
              busy={busy}
              desktop={desktop}
              run={run}
              refresh={refresh}
              onOpenPrinter={openDetails}
            />
          )}
          {page === 'diagnostics' && (
            <DiagnosticsPage
              printers={printers}
              jobs={jobs}
              desktop={desktop}
              busy={busy}
              onOpenPrinter={openDetails}
            />
          )}
          {page === 'settings' && (
            <SettingsPage
              config={config}
              save={save}
              run={run}
              disabled={!desktop || busy}
              theme={theme}
              onThemeChange={setTheme}
              locale={locale}
              onLocaleChange={setLocale}
            />
          )}

          <footer>
            <span>{t('app.footer')}</span>
            <span className="mono">ESC/POS · USB · LAN · Bluetooth</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
